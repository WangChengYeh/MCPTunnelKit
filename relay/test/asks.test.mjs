// A login that the phone allows with one tap: what the login page, the relay and the app say to each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { readFileSync } from 'node:fs';
import { CHATGPT, CLAUDE, ORIGIN, ai, asker, cloud, device, own, query, until, wait } from './relays.mjs';
import { addToClaude, createRelayClient, readInvitation } from '../client/mcp-relay.mjs';

const QUICK = { askHold: 100 };
/** An app that can ask its person. */
async function phone(relay, more = {}) { const seen = { now: [] }, one = await device(relay, { onAsks: (asks) => { seen.now = asks; }, ...more }); return { ...one, seen, first: () => until(() => seen.now[0]) }; }
const looks = (it, wait_) => until(async () => { const got = await it.page({ wait: wait_ }); return got.left === undefined && got; });
const page = async (relay, accept = 'zh-TW') => (await asker(relay)(`/oauth/authorize?${query(CLAUDE)}`, { headers: { 'accept-language': accept } })).text();

test('one tap on the number that the page shows, and the AI works that phone', async () => {
  const relay = await own.start({ rules: QUICK }), one = await phone(relay), claude = ai(relay);
  const html = await page(relay); assert.match(html, /在手機的 App 按這個數字/); assert.match(html, /name="code"/); // the code is there still
  assert.equal((await asker(relay)(`/oauth/authorize?${query(CLAUDE)}`)).headers.get('referrer-policy'), 'same-origin'); // or the page's own question comes with "Origin: null"
  const rung = await claude.ring(), it = await one.first(); assert.equal(rung.lasts, 300);
  assert.equal(it.ai, 'Claude'); assert.equal(it.back, 'claude.ai'); assert.equal(it.local, false); assert.equal(new Set(it.numbers).size, 3); assert.ok(it.numbers.includes(rung.number)); assert.match(it.id, /^[\w-]{22}$/);
  assert.deepEqual(Object.keys(it).sort(), ['ai', 'back', 'id', 'local', 'numbers']); // the phone is not told which is right
  assert.ok((await claude.page({ wait: rung.wait })).left > 290);
  const held = claude.page({ wait: rung.wait }); assert.equal(await one.client.allow(it.id, rung.number), 'yes'); assert.equal((await held).to?.split('?')[0], CLAUDE.redirect_uri); assert.deepEqual(one.seen.now, []);
  const { to } = await claude.page({ wait: rung.wait }); // its answer was lost on the way: once more
  const back = new URL(to).searchParams; assert.equal(back.get('state'), 'st&1'); assert.equal(back.get('iss'), ORIGIN);
  await claude.came(to); assert.equal(claude.said.scope, 'mcp:tools offline_access'); assert.deepEqual(await claude.tool(), { words: 'here is one', wrong: false }); await until(() => one.client.state().ais.includes('Claude'));
  assert.equal(await one.client.allow(it.id, rung.number), 'over'); one.client.off(); await relay.stop();
});

test('a wrong number, "not me", and a number that is none of them: nobody is in', async () => {
  const relay = await own.start({ rules: { ...QUICK, askRest: 400 } }), one = await phone(relay), claude = ai(relay);
  for (const other of [(n, all) => all.find((x) => x !== n), () => 5, () => undefined, () => 'x']) { const rung = await claude.ring(), it = await one.first(); assert.equal(await one.client.allow(it.id, other(rung.number, it.numbers)), 'wrong'); assert.deepEqual(await looks(claude, rung.wait), { status: 200, no: 'wrong' }); assert.deepEqual(await claude.page({ wait: rung.wait }), { status: 200, no: 'over' }); }
  const rung = await claude.ring(), it = await one.first(); assert.equal(await one.client.refuse(it.id), 'no'); assert.equal((await looks(claude, rung.wait)).no, 'no');
  assert.deepEqual(await claude.ring(), { status: 409, error: 'rest' }); // the phone is left alone for a while, and the code still works
  assert.equal((await (await ai(relay, CHATGPT).login((await one.client.code()).code)).tool()).wrong, false);
  await wait(450); assert.equal((await claude.ring()).status, 200); one.client.off(); await relay.stop();
});

test('the login runs on the same phone: the app was away and is asked once it is back', async () => {
  const relay = await own.start({ rules: QUICK }), one = await phone(relay), claude = ai(relay), listeners = {}, doc = { visibilityState: 'visible', addEventListener: (k, f) => { listeners[k] = f; }, removeEventListener() {} };
  one.client.off(); const same = await phone(relay, { key: one.kept.key, documentImpl: doc }), go = (how) => { doc.visibilityState = how; listeners.visibilitychange(); };
  go('hidden'); await until(() => !relay.relay.list()[0].here); assert.match(await page(relay), /id="number"/); // it is known to be able, though it is away
  const rung = await claude.ring(); assert.ok((await claude.page({ wait: rung.wait })).left); go('visible');
  let it = await same.first(); go('hidden'); assert.deepEqual(same.seen.now, []); go('visible'); it = await same.first(); // looked away once more: asked again, the same one
  const tapped = same.client.allow(it.id, rung.number); assert.equal(await tapped, 'yes'); go('hidden'); await claude.came((await looks(claude, rung.wait)).to); go('visible'); await until(() => same.client.state().up); assert.equal((await claude.tool()).wrong, false);
  same.client.off(); await relay.stop();
});

test('two phones: the AI works the one that was tapped, and the other stops asking', async () => {
  const relay = await own.start({ rules: QUICK }), a = await phone(relay, { name: 'a' }), b = await phone(relay, { name: 'b' }), claude = ai(relay), rung = await claude.ring();
  await a.first(); const it = await b.first(); assert.equal(await b.client.allow(it.id, rung.number), 'yes'); await until(() => !a.seen.now.length);
  await claude.came((await looks(claude, rung.wait)).to); assert.equal((await claude.tool()).words, 'here is b'); a.client.off(); b.client.off(); await relay.stop();
});

test('only the login page may ring a phone, and not too often', async () => {
  const relay = await own.start({ rules: QUICK, limits: { ask: [4, 100] } }), one = await phone(relay), claude = ai(relay), q = Object.fromEntries(query(CLAUDE));
  for (const headers of [{ origin: 'https://evil.app' }, { origin: 'https://app.made-up.app' }, { origin: 'null' }, { origin: 'null', 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.app', 'sec-fetch-site': 'cross-site' }]) assert.equal((await claude.page({ q }, headers)).status, 403);
  assert.equal((await claude.page({ wait: 'x' }, { origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 200);
  for (const more of [{ redirect_uri: 'https://evil.app/' }, { resource: 'https://other.app/mcp' }, { code_challenge_method: 'plain' }]) assert.equal((await claude.page({ q: { ...q, ...more } })).status, 400); assert.equal((await claude.page({ q: 1 })).status, 400);
  for (const bad of ['x', 1, null, { a: 1 }]) assert.equal((await claude.page({ wait: bad })).no, 'over'); await wait(50); assert.deepEqual(one.seen.now, []);
  const first = await claude.ring(), was = await one.first(), again = await claude.ring(); await until(() => one.seen.now[0] && one.seen.now[0].id !== was.id); assert.equal(one.seen.now.length, 1); assert.equal((await claude.page({ wait: first.wait })).no, 'over'); assert.ok(again.wait); // the page loaded again takes the place of the one before
  await claude.ring(); await claude.ring(); assert.deepEqual(await claude.ring(), { status: 429, error: 'often' }); // the fifth from one place
  const strangers = await Promise.all([1, 2, 3, 4].map((n) => ai(relay, CLAUDE, { place: `198.51.100.${n}` }).ring({ state: `s${n}` }))); assert.deepEqual(strangers.map((x) => x.status), [200, 200, 409, 409]); assert.equal(strangers[3].error, 'busy'); await until(() => one.seen.now.length === 3); // three at once
  assert.equal((await claude.login((await one.client.code()).code)).said.token_type, 'Bearer'); await until(() => one.seen.now.length === 2); // it got in by the code: no need to ask any more
  one.client.off(); await relay.stop();
});

test('allowed, and then thought better of: a new key, that AI put out, or the phone forgotten', async () => {
  const relay = await own.start({ rules: QUICK });
  for (const undo of [(c) => c.newKey(), (c) => c.drop('Claude'), (c) => c.forget()]) { const one = await phone(relay), claude = ai(relay), rung = await claude.ring(), it = await one.first(); assert.equal(await one.client.allow(it.id, rung.number), 'yes'); await undo(one.client); await until(async () => (await claude.page({ wait: rung.wait })).no); one.client.off(); await wait(30); await relay.relay.device(one.kept.key?.split('.')[0] ?? 'x'.repeat(22)).forget(); }
  assert.equal(relay.relay.list().length, 0); await relay.stop();
});

test('it waits only so long', async () => {
  const relay = await own.start({ rules: { ...QUICK, askLasts: 300, askFetch: 300, askAgain: 100 } }), one = await phone(relay), claude = ai(relay), late = await claude.ring(), it = await one.first(); await wait(350);
  assert.equal(await one.client.allow(it.id, late.number), 'over'); assert.equal((await claude.page({ wait: late.wait })).no, 'over');
  const rung = await claude.ring(), next = await until(() => one.seen.now.find((x) => x.id !== it.id)); assert.equal(await one.client.allow(next.id, rung.number), 'yes'); assert.ok((await claude.page({ wait: rung.wait })).to); await wait(150); assert.equal((await claude.page({ wait: rung.wait })).no, 'over'); one.client.off(); await relay.stop();
});

test('an older app at the new relay: never asked, and its page has the code only', async () => {
  const relay = await own.start({ rules: QUICK }), key = (await device(relay)).kept.key, heard = [], ws = new WebSocket(`ws://127.0.0.1:${relay.port()}/api/remote/phone`, { headers: { host: new URL(ORIGIN).host, authorization: `Bearer ${key}` } });
  ws.on('message', (d) => String(d) !== 'pong' && heard.push(JSON.parse(String(d)))); await until(() => heard.some((h) => h.state)); const html = await page(relay); assert.doesNotMatch(html, /<script|id="number"/); assert.match(html, /autofocus/); assert.deepEqual(await ai(relay).ring(), { status: 409, error: 'none' });
  ws.send('{"do":"code"}'); const { code } = await until(() => heard.find((h) => h.code)); await ai(relay).login(code); assert.ok(heard.every((h) => !h.ask && !h.asked));
  ws.send('{"do":"something-newer","x":1}'); ws.send('ping'); await wait(50); assert.equal(ws.readyState, 1); ws.close();
  // an app that could ask was put back to an older one: its first login code says so
  const one = await phone(relay); assert.match(await page(relay), /id="number"/); one.client.off(); const old = await device(relay, { key: one.kept.key }); await old.client.code(); assert.doesNotMatch(await page(relay), /id="number"/); old.client.off(); await relay.stop();
});

test('the new app at a relay that cannot ask (an older one, or the one for everybody): it says nothing new', async () => {
  const said = [], Socket = class { constructor() { setTimeout(() => this.onopen()); } send(x) { said.push(x); if (x.includes('"key"')) setTimeout(() => this.onmessage({ data: JSON.stringify({ state: { now: Date.now(), url: `${ORIGIN}/mcp`, ais: [], ping: true, drop: true } }) })); } close() {} };
  const it = createRelayClient({ at: ORIGIN, key: `${'a'.repeat(22)}.${'b'.repeat(43)}`, keep() {}, authorized: () => true, authorizeRequest: () => true, dispatcher: async () => null, onAsks: () => assert.fail('nothing to ask'), WebSocketImpl: Socket, documentImpl: null, windowImpl: null }); await it.on(); it.off(); assert.equal(said.length, 1);
  const relay = await cloud.start(), one = await device(relay, { onAsks: () => assert.fail('nothing to ask') }), claude = ai(relay); assert.doesNotMatch(await page(relay), /<script|id="number"/); assert.equal((await claude.ring()).status, 404);
  await claude.login((await one.client.code()).code); assert.equal((await claude.tool()).wrong, false); one.client.off(); await relay.stop();
});

test('what docs/PROTOCOL.md gives to who writes this in another language', async () => {
  const doc = readFileSync(new URL('../../docs/PROTOCOL.md', import.meta.url), 'utf8'), whole = [...doc.matchAll(/^\{ "(ask|do|asked)".*$/gm)].map(([x]) => JSON.parse(x));
  assert.deepEqual(whole.map((x) => x.do ?? Object.keys(x)[0]), ['ask', 'allow', 'refuse', 'asked']);
  const relay = await own.start({ rules: QUICK }), one = await phone(relay), heard = [], ws = new WebSocket(`ws://127.0.0.1:${relay.port()}/api/remote/phone`, { headers: { host: new URL(ORIGIN).host, authorization: `Bearer ${one.kept.key}` } });
  const kinds = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Array.isArray(v) ? v.map((n) => typeof n) : typeof v])); ws.on('message', (d) => heard.push(JSON.parse(String(d)))); await until(() => heard.some((h) => h.state?.asks)); ws.send('{"do":"asks"}');
  const rung = await ai(relay).ring(), { ask } = await until(() => heard.find((h) => h.ask)); assert.deepEqual(kinds(ask), kinds(whole[0].ask)); ws.send(JSON.stringify({ ...whole[1], id: ask.id, number: rung.number })); assert.deepEqual(await until(() => heard.find((h) => h.asked)), { asked: { ...whole[3].asked, id: ask.id } }); ws.close(); await relay.stop();
  const link = /^連結 +(\S+)$/m.exec(doc)[1]; assert.equal(addToClaude('Yoga 3D City', 'https://quick-fox.ngrok-free.app/mcp'), link); assert.equal(new URL(link).searchParams.get('connectorUrl'), 'https://quick-fox.ngrok-free.app/mcp');
  const rows = [...doc.split('## 5.')[1].split('## 6.')[0].matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)]; assert.equal(rows.length, 5);
  for (const [, words, then] of rows) { const right = /^網址 `([^`]+)`，配對碼 `([^`]+)`$/.exec(then); if (right) { const got = readInvitation(words); assert.deepEqual([got.origin, got.code], right.slice(1)); } else assert.throws(() => readInvitation(words), words); }
});

test('a newer relay over an older one: the pairing and the logins of before are good, and the phone can be asked from then on', async () => {
  const relay = await own.start({ rules: QUICK }), old = await device(relay), claude = await ai(relay).login((await old.client.code()).code); old.client.off(); await until(() => !relay.relay.list()[0].here);
  for (const kept of Object.values(JSON.parse(readFileSync(relay.path, 'utf8')).devices)) assert.ok(!kept.asks); // as 0.3.0 left it: it knew nothing of asking
  await relay.again(); const one = await phone(relay, { key: old.kept.key }); assert.equal((await claude.tool()).wrong, false);
  const gpt = ai(relay, CHATGPT), rung = await gpt.ring(), it = await one.first(); assert.equal(it.ai, 'ChatGPT'); assert.equal(await one.client.allow(it.id, rung.number), 'yes'); await gpt.came((await looks(gpt, rung.wait)).to); await until(() => one.client.state().ais.length === 2); one.client.off(); await relay.stop();
});
