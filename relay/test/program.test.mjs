// The relay as somebody runs it: the program itself (RELAY_PROGRAM: the packed one), from its first start to its end. Nothing leaves this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, ai, asker, device, madeUpApp, sockets, until } from './relays.mjs';
import about from '../package.json' with { type: 'json' };
import { createRelayClient } from '../client/mcp-relay.mjs';

const PROGRAM = process.env.RELAY_PROGRAM ? [process.env.RELAY_PROGRAM] : [process.execPath, fileURLToPath(new URL('../self/main.mjs', import.meta.url))], PORT = 40000 + process.pid % 10000, PAGE = PORT + 1;
async function run(folder, ...more) {
  const child = spawn(PROGRAM[0], [...PROGRAM.slice(1), 'run', '--port', String(PORT), '--page-port', String(PAGE), ...more], { env: { ...process.env, MCP_RELAY_FOLDER: folder, MCP_RELAY_WEB_ORIGINS: 'https://app.made-up.app' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let said = ''; child.stdout.on('data', (d) => { said += d; }); await until(() => /^ready/m.test(said) || child.exitCode !== null, 10000); assert.equal(child.exitCode, null, said);
  return { said, relay: { port: () => PORT }, async stop() { child.kill(); await once(child, 'exit'); }, child };
}
const page = (path, { pass, ...o } = {}) => new Promise((done, fail) => { const r = http.request({ host: '127.0.0.1', port: PAGE, path, method: o.body ? 'POST' : 'GET', headers: { ...(pass ? { 'x-pass': pass } : {}), ...o.headers } }, async (res) => { let t = ''; for await (const p of res) t += p; done({ status: res.statusCode, text: t, headers: res.headers }); }); r.on('error', fail); r.end(o.body); });

test('with an address of its own: paired, used, started again, still paired', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'program-')); let it = await run(folder, '--at', ORIGIN, '--pair');
  const code = /([A-Z2-9]{4}-){2}[A-Z2-9]{4}/.exec(it.said)[0]; let key;
  await createRelayClient({ at: ORIGIN, name: 'phone', keep: (k) => { key = k; }, authorized: () => true, authorizeRequest: () => true, dispatcher: madeUpApp().dispatcher, fetchImpl: asker(it.relay), WebSocketImpl: sockets(it.relay), documentImpl: null, windowImpl: null }).pair(code);
  let one = await device(it.relay, { key }); const claude = await ai(it.relay).login((await one.client.code()).code); assert.equal((await claude.tool()).wrong, false);
  one.client.off(); await it.stop(); it = await run(folder, '--at', ORIGIN); one = await device(it.relay, { key }); assert.equal((await claude.tool()).wrong, false); assert.deepEqual(one.client.state().ais, ['Claude']);
  one.client.off(); await it.stop(); await rm(folder, { recursive: true });
});

test('its port is taken: it says so, and goes on once it is free', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'program-')), taken = http.createServer(); await new Promise((r) => taken.listen(PORT, '127.0.0.1', r));
  const other = http.createServer(); await new Promise((r) => other.listen(PAGE, '127.0.0.1', r)); const it = await run(folder); // the page's too: it takes another
  const { url } = JSON.parse(readFileSync(join(folder, 'page.json'))), say = async (wish) => (await fetch(new URL('/do', url), { method: 'POST', headers: { 'x-pass': url.split('#')[1] }, body: JSON.stringify(wish) })).json(); assert.notEqual(new URL(url).port, String(PAGE));
  const busy = await say({ do: 'own', at: ORIGIN }); assert.match(busy.wrong, /被別的程式用掉了/); assert.equal(busy.on, false);
  await new Promise((r) => { taken.close(r); taken.closeAllConnections(); }); assert.equal((await say({ do: 'own', at: ORIGIN })).on, true); other.close(); await it.stop(); await rm(folder, { recursive: true });
});

test('its page: only for who opened it, and never through the tunnel', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'program-')), it = await run(folder), { url } = JSON.parse(readFileSync(join(folder, 'page.json'))), pass = url.split('#')[1], say = async (wish) => JSON.parse((await page('/do', { pass, body: JSON.stringify(wish) })).text);
  if (process.platform !== 'win32') assert.equal(statSync(join(folder, 'page.json')).mode & 0o777, 0o600);
  const first = await page('/'); assert.equal(first.status, 200); assert.ok(!first.text.includes(pass)); assert.match(first.headers['content-security-policy'], /default-src 'none'/);
  for (const more of [{}, { pass: 'x' }, { pass, headers: { host: 'evil.app' } }, { pass, headers: { host: `localhost:${PAGE}` } }, { pass, headers: { origin: 'https://evil.app' } }]) assert.equal((await page('/state', more)).status, 403);
  const used = (await page('/licenses')).text; for (const name of Object.keys(about.dependencies)) assert.ok(used.includes(name), name);
  assert.match((await say({ do: 'own', at: 'http://made-up.app' })).wrong, /https/); assert.match((await say({ do: 'ngrok', token: 'x' })).wrong, /authtoken/);
  for (const [accept, lang] of [['en-GB,en;q=0.9', 'en'], ['zh-TW,en;q=0.5', 'zh-Hant']]) for (const at of ['/', '/page.js', '/state']) { // the whole page in one language
    const { text } = await page(at, { pass, headers: { 'accept-language': accept } }); if (at === '/') assert.ok(text.includes(`lang="${lang}"`)); if (lang === 'en') assert.doesNotMatch(text, /[\u3400-\u9fff]/, at); assert.doesNotMatch(text, /undefined/, at);
  }
  const on = await say({ do: 'own', at: ORIGIN }); assert.equal(on.mcp, `${ORIGIN}/mcp`); assert.equal(on.wrong, null);
  const made = await say({ do: 'pair' }); assert.match(made.code.whole, new RegExp(`^${ORIGIN} [A-Z2-9-]{14}$`)); assert.match(made.code.qr, /^data:image\/svg/);
  const ask = asker(it.relay); for (const path of ['/state', '/do', '/page.js']) assert.equal((await ask(path, { headers: { 'x-pass': pass } })).status, 404); // the tunnel's port knows nothing of it
  assert.equal((await say({ do: 'unpair' })).code, null); assert.ok(existsSync(join(folder, 'settings.json')));
  await page('/do', { pass, body: '{"do":"remove"}' }); await once(it.child, 'exit'); assert.equal(existsSync(folder), false);
});
