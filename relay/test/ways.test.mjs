// The person picks one of three ways. OpenAI's native part is made up here; the real runtime is asked in mobile/tunnel_test.go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WAYS, createOpenAIWay, createWays } from '../client/ways.mjs';
import { createMCPTunnelKit } from '../../javascript/mcp-tunnel.mjs';
import { ORIGIN, ai, asker, device, madeUpApp, own, sockets, until, wait } from './relays.mjs';
import { createRelayClient } from '../client/mcp-relay.mjs';

/** As native/MKTunnelBridge.m and mobile/client.go behave. */
function madeUpNative({ readyAfter = 20, stopAfter = 20 } = {}) {
  const it = { phase: 'stopped', asked: [], errorCode: undefined, readyAfter, most: 0 };
  it.kit = createMCPTunnelKit(() => ({ async postMessage({ action, credentialProfile }) {
    it.asked.push(action);
    if (action === 'start') { if (!['stopped', 'failed'].includes(it.phase)) throw new Error('mcp_tunnel_start_rejected'); assert.equal(credentialProfile, 'mine'); it.phase = 'starting'; it.errorCode = undefined; it.most++; setTimeout(() => { if (it.phase === 'starting') { it.phase = it.fail ? 'failed' : 'ready'; it.errorCode = it.fail; } }, it.readyAfter); }
    if (action === 'stop' && ['starting', 'ready'].includes(it.phase)) { it.phase = 'stopping'; setTimeout(() => { it.phase = 'stopped'; }, stopAfter); }
    return { phase: it.phase, errorCode: it.errorCode };
  } }));
  return it;
}
const quick = { every: 5, documentImpl: null };

test("OpenAI's tunnel: up, down by itself, up again, and off", async () => {
  const native = madeUpNative(); let agreed = true; const way = createOpenAIWay({ kit: native.kit, profile: 'mine', authorized: () => agreed, ...quick });
  assert.ok((await way.on()).up); native.phase = 'failed'; native.errorCode = 'tunnel_ended'; await until(() => way.state().problem === 'offline'); await until(() => way.state().up); assert.equal(native.most, 2);
  await way.off(); assert.equal(native.phase, 'stopped'); assert.deepEqual([way.state().on, way.state().up, way.state().problem], [false, false, null]);
  await way.on(); agreed = false; await until(() => !way.state().on); await until(() => native.phase === 'stopped'); await assert.rejects(way.on(), /off/);
  await assert.rejects(createOpenAIWay({ kit: native.kit, profile: '', authorized: () => true, ...quick }).on(), /not-paired/);
});

test("OpenAI's tunnel: why it does not come up", async () => {
  const native = madeUpNative(), way = createOpenAIWay({ kit: native.kit, profile: 'mine', authorized: () => true, ...quick });
  for (const [code, why] of [['tunnel_first_poll_timeout', 'refused-or-offline'], ['local_mcp_connect_failed', 'app'], ['tunnel_configuration_failed', 'settings'], ['something_new', 'refused-or-offline']]) { native.fail = code; await assert.rejects(way.on(), new RegExp(why)); assert.equal(way.state().problem, why); await way.off(); }
});

test("OpenAI's tunnel: only while the app is in front", async () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }), native = madeUpNative(), way = createOpenAIWay({ kit: native.kit, profile: 'mine', authorized: () => true, every: 5, documentImpl: doc }), turn = (to) => { doc.visibilityState = to; doc.dispatchEvent(new Event('visibilitychange')); };
  await way.on(); turn('hidden'); await until(() => native.phase === 'stopped' && !way.state().up); turn('visible'); await until(() => way.state().up); turn('hidden'); turn('visible'); turn('hidden'); await wait(80); assert.equal(native.phase, 'stopped'); assert.equal(way.state().up, false); await way.off();
});

test('one of three, and never two at once', async () => {
  const relay = await own.start(), native = madeUpNative(), kept = { key: null }; let picked = null, app = madeUpApp();
  const openai = createOpenAIWay({ kit: native.kit, profile: 'mine', authorized: () => true, ...quick });
  const hosted = createRelayClient({ at: ORIGIN, keep: (k) => { kept.key = k; }, authorized: () => true, authorizeRequest: () => true, dispatcher: app.dispatcher, WebSocketImpl: sockets(relay), fetchImpl: asker(relay), documentImpl: null, windowImpl: null });
  const ways = createWays({ make: { cloudflare: () => hosted, own: () => hosted, openai: () => openai }, keep: (name) => { picked = name; } });
  assert.deepEqual(ways.state(), { way: null, can: null, on: false, up: false }); await assert.rejects(ways.on(), /none-picked/); await assert.rejects(ways.pick('elsewhere'), /no-such-way/);
  await ways.pick('cloudflare'); await ways.way.enrol(); await ways.on(); assert.ok(hosted.state().up); assert.equal(ways.state().can.code, true);
  const claude = await ai(relay).login((await ways.way.code()).code);
  const [, up] = await Promise.all([ways.pick('openai'), ways.on()]); assert.ok(up.up); assert.equal(hosted.state().on, false); assert.equal(picked, 'openai'); assert.equal(ways.state().can.code, false); assert.match((await claude.tool()).words, /現在連不到/);
  await ways.pick('cloudflare'); assert.equal(native.phase, 'stopped'); assert.equal(ways.state().on, false); await ways.on(); assert.equal((await claude.tool()).wrong, false); // back: nobody has to log in again
  await ways.off(); await relay.stop(); assert.deepEqual(Object.keys(WAYS), ['cloudflare', 'own', 'openai']);
});
