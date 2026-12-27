// A relay of one's own: how the app comes to trust an address that somebody typed, and what it does when the address is not that relay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ORIGIN, ai, asker, device, own, sockets } from './relays.mjs';
import { checkAddress, createRelayClient, readInvitation } from '../client/mcp-relay.mjs';
import { visitor } from '../self/home.mjs';
import { placeOf } from '../core.mjs';

const why = (word) => (error) => error.why === word;
const client = (fetchImpl, more = {}) => { const kept = { key: null }; return { kept, it: createRelayClient({ at: ORIGIN, keep: (k) => { kept.key = k; }, authorized: () => true, authorizeRequest: () => true, dispatcher: async () => null, fetchImpl, documentImpl: null, windowImpl: null, name: 'made-up phone', ...more }) }; };

test('an address: https, a public name, nothing else', () => {
  assert.deepEqual(checkAddress(' https://Quick-Fox.ngrok-free.app/ '), { origin: 'https://quick-fox.ngrok-free.app', host: 'quick-fox.ngrok-free.app', odd: false });
  assert.equal(checkAddress('quick-fox.ngrok-free.app').origin, 'https://quick-fox.ngrok-free.app'); assert.equal(checkAddress('https://a.b.app:8443/mcp').origin, 'https://a.b.app:8443');
  assert.equal(checkAddress('https://clаude.app').odd, true); // that a is another alphabet's
  for (const [at, word] of [['http://a.app', 'https'], ['ws://a.app', 'https'], ['javascript:1', 'https'], ['https://me:pw@a.app', 'address'], ['https://claude.ai@a.app', 'address'], ['https://a.app/?x=1', 'address'], ['https://a.app/#x', 'address'], ['https://a.app/other', 'address'], ['', 'address'],
    ['https://127.0.0.1', 'public'], ['https://192.168.1.4:8443', 'public'], ['https://2130706433', 'public'], ['https://[::1]', 'public'], ['https://localhost', 'public'], ['https://mac.local', 'public'], ['https://relay', 'public'], ['https://a.internal', 'public']]) assert.throws(() => checkAddress(at), why(word), at);
  assert.deepEqual(readInvitation('https://a.app  abcd-efgh-jkmn '), { origin: 'https://a.app', host: 'a.app', odd: false, code: 'ABCDEFGHJKMN' });
  for (const x of ['https://a.app', 'https://a.app ABCD', 'ABCD-EFGH-JKMN https://a.app']) assert.throws(() => readInvitation(x));
});

test('paired by the code that computer shows, once; the code itself is never sent', async () => {
  const relay = await own.start({ enrol: 'pair' }), sent = [], ask = asker(relay), { it, kept } = client((url, o) => { sent.push(o.body); return ask(url, o); });
  await assert.rejects(it.pair('ABCDEFGHJKMN'), why('no-code')); // nobody asked for one there
  const code = relay.relay.pairing.start(); assert.match(code, /^[A-HJKMNP-Z2-9]{12}$/);
  await assert.rejects(it.pair('ABCDEFGHJKMN'), why('not-yours')); assert.equal(kept.key, null); await assert.rejects(it.pair('short'), why('code'));
  await it.pair(`${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`.toLowerCase()); assert.ok(kept.key); assert.ok(sent.every((b) => !b.includes(code) && !b.toUpperCase().includes(code)));
  assert.equal(relay.relay.list()[0].name, 'made-up phone');
  await assert.rejects(client(ask).it.pair(code), why('no-code')); // used
  assert.equal((await ask('/api/remote/enrol', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403);
  const one = await device(relay, { key: kept.key }), claude = await ai(relay).login((await one.client.code()).code); assert.equal((await claude.tool()).wrong, false);
  one.client.off(); await relay.stop();
});

test('a bad address: it learns nothing and gets nothing', async () => {
  const relay = await own.start({ enrol: 'pair' }), code = relay.relay.pairing.start(), ask = asker(relay), json = (x) => new Response(JSON.stringify(x), { status: 200 }), key = `${'a'.repeat(22)}.${'b'.repeat(43)}`;
  const seen = [], says = (answer) => async (url, o) => { seen.push(o.body); return answer(url, JSON.parse(o.body)); };
  await assert.rejects(client(says(() => json({ key, url: `${ORIGIN}/mcp`, nonce: 'c'.repeat(43), proof: 'd'.repeat(43) }))).it.pair(code), why('not-yours')); // says yes to everything
  await assert.rejects(client(says(() => new Response('<html>', { status: 200 }))).it.pair(code), why('not-a-relay')); await assert.rejects(client(says(() => new Response('', { status: 404 }))).it.pair(code), why('not-a-relay'));
  await assert.rejects(client(async () => { throw new TypeError('redirected'); }).it.pair(code), why('unreachable'));
  // one in between, at an address of its own, that asks the real relay: the proof names the address, so it fits no other
  const between = createRelayClient({ at: 'https://between.app', keep: () => assert.fail('trusted it'), authorized: () => true, authorizeRequest: () => true, dispatcher: async () => null, documentImpl: null, windowImpl: null, fetchImpl: (url, o) => ask(ORIGIN + new URL(url).pathname, o) });
  await assert.rejects(between.pair(code), why('not-yours'));
  assert.ok(seen.every((b) => !b.includes(code))); await relay.stop();
});

test('strangers do not use up the pairing, nor the lines, of an owner', async () => {
  const relay = await own.start({ enrol: 'pair', limits: { pair: [3, 1000] } }), post = (ask) => ask('/api/remote/pair/hello', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nonce: 'a'.repeat(43) }) });
  const stranger = asker(relay, { place: '198.51.100.1' }); for (let i = 0; i < 20; i++) assert.equal((await post(stranger)).status, 409); // no code is shown: nothing is counted
  const code = relay.relay.pairing.start(); for (let i = 0; i < 3; i++) assert.equal((await post(stranger)).status, 200); assert.equal((await post(stranger)).status, 429);
  const { it, kept } = client(asker(relay)); await it.pair(code);
  const Socket = sockets(relay), id = kept.key.split('.')[0], quiet = Array.from({ length: 40 }, () => new Socket(`wss://relay.made-up.app/api/remote/web?device=${id}`)); await new Promise((r) => setTimeout(r, 100));
  assert.ok(quiet.filter((s) => s.ws.readyState === 1).length <= 4); await relay.stop();
});

test('another address: the keys and logins of the one before are gone', async () => {
  const { createRelay } = await import('../self/home.mjs'), file = { value: {}, save: async () => {} }, at = async (origin) => { const relay = createRelay({ origin, app: { name: 'x', consent: 'x' }, file, enrol: 'open' }); await relay.listen(); await relay.close(); return relay; };
  const one = await at('https://a.app'); await one.device('d'.repeat(22)).start('phone'); assert.equal((await at('https://a.app')).list().length, 1); assert.equal((await at('https://b.app')).list().length, 0);
});

test('a key goes to its own relay only', async () => {
  const relay = await own.start(), one = await device(relay); one.client.off();
  assert.throws(() => createRelayClient({ at: 'http://relay.app', key: one.kept.key, keep() {}, authorized() {}, authorizeRequest() {}, dispatcher() {} }));
  assert.ok(one.Socket.lines.every((l) => !l.ws.url.includes(one.kept.key.split('.')[1]))); // nor is it ever in an address
  await assert.rejects(client(asker(relay), { key: one.kept.key, WebSocketImpl: sockets(relay), authorized: () => false }).it.on(), why('off')); await relay.stop();
});

test('who asks, behind a tunnel', () => {
  assert.equal(visitor({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }, '127.0.0.1'), '203.0.113.7'); assert.equal(visitor({}, '::ffff:127.0.0.1'), ''); assert.equal(visitor({ 'x-forwarded-for': 'x' }, '127.0.0.1'), '');
  assert.equal(visitor({ 'x-forwarded-for': '6.6.6.6' }, '198.51.100.2'), '198.51.100.2');
  assert.equal(placeOf('2001:db8:1:2:3:4:5:6'), placeOf('2001:db8:1:2::9')); assert.notEqual(placeOf('2001:db8:1:2::'), placeOf('2001:db8:1:3::')); assert.equal(placeOf('::ffff:1.2.3.4'), '1.2.3.4');
});

test('the fixed answers that docs/PROTOCOL.md gives to who writes this in another language', async () => {
  const { readFileSync } = await import('node:fs'), { hmac } = await import('../client/words.mjs'), doc = readFileSync(new URL('../../docs/PROTOCOL.md', import.meta.url), 'utf8');
  for (const who of ['relay', 'device']) assert.equal(new RegExp(`^${who} +(\\S+)$`, 'm').exec(doc)[1], await hmac('ABCDEFGHJKMN', `${who}\nhttps://a.app\n${'n'.repeat(43)}\n${'m'.repeat(43)}`));
});
