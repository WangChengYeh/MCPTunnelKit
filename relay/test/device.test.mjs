// One device by a clock that the test sets: what ends when, and what an AI hears while an app is updated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Counts, Device, Pairing, RULES, digest, hmac, placeOf, whoIs } from '../core.mjs';
import { challenge, verifier, wait } from './relays.mjs';

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
async function made(rules = {}) {
  const at = { now: 1e12, kept: null, codes: new Map() }, id = 'd'.repeat(22);
  const device = new Device({ id, url: 'https://a.app/mcp', kept: null, save: async (k) => { at.kept = JSON.stringify(k); }, publish: async (c) => !at.codes.has(c) && Boolean(at.codes.set(c, id)), rules: { ...RULES, again: 5, ...rules }, now: () => at.now });
  const key = (await device.start()).split('.')[1], said = [], line = { said, answers: () => ({ status: 202, body: '' }), closed: false, close() { this.closed = true; }, send(v) { said.push(v); const a = v.id && this.answers(v); if (a) setImmediate(() => device.said(line, { id: v.id, status: 200, type: 'application/json', ...a })); } };
  const q = { client_id: 'claude', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, scope: 'mcp:tools' };
  const code = async () => { await device.said(line, { do: 'code' }); return digest(said.at(-1).code); };
  const swap = async (grant, more = {}) => device.tokens({ grant_type: 'authorization_code', client_id: q.client_id, redirect_uri: q.redirect_uri, code_verifier: verifier, ...more }, grant.split('.')[1]);
  const login = async () => (await swap(await device.grant(await code(), q, 'Claude')))[1];
  const again = async (refresh, more = {}) => device.tokens({ grant_type: 'refresh_token', client_id: 'claude', ...more }, refresh.split('.')[1]);
  const ask = async (tokens, what = 'tools/call', id = 1) => { const got = await device.mcp(tokens.access_token.split('.')[1], {}, JSON.stringify({ jsonrpc: '2.0', id, method: what })); return got && { status: got.status, said: got.body && JSON.parse(got.body) }; };
  await device.join(line);
  return { at, device, key, line, q, code, swap, login, again, ask };
}

test('a login code lasts five minutes, the way back one, a token an hour, a login ninety days', async () => {
  const a = await made(), code = await a.code(); a.at.now += 5 * MINUTE + 1; assert.equal(await a.device.grant(code, a.q, 'Claude'), null);
  const grant = await a.device.grant(await a.code(), a.q, 'Claude'); a.at.now += MINUTE + 1; assert.equal((await a.swap(grant))[0], 400);
  const first = await a.login(); assert.ok(await a.ask(first, 'x', null)); a.at.now += HOUR; assert.equal(await a.ask(first), null);
  const second = (await a.again(first.refresh_token))[1]; assert.ok(await a.ask(second, 'x', null)); a.at.now += 90 * DAY; assert.equal((await a.again(second.refresh_token))[0], 400);
});

test('an old refresh token: once more within a minute, later it ends the login', async () => {
  const a = await made(), first = await a.login(), second = (await a.again(first.refresh_token))[1];
  a.at.now += RULES.grace - 1; assert.equal((await a.again(first.refresh_token))[0], 200);
  const other = await a.login(), newer = (await a.again(other.refresh_token))[1]; a.at.now += RULES.grace;
  assert.equal((await a.again(other.refresh_token, { client_id: 'chatgpt' }))[0], 400); assert.ok(await a.ask(newer, 'x', null)); // another client changes nothing
  assert.equal((await a.again(second.refresh_token))[0], 200); assert.equal((await a.again(other.refresh_token))[0], 400); assert.equal(await a.ask(newer), null); assert.equal((await a.again(newer.refresh_token))[0], 400);
  for (const t of [first, second, other, newer]) for (const x of [t.access_token, t.refresh_token]) assert.ok(!a.at.kept.includes(x.split('.')[1]));
});

test('a key that nobody used for ninety days is over; each use puts that off', async () => {
  const a = await made(); a.at.now += 80 * DAY; assert.ok(await a.device.knows(a.key)); await a.device.join(a.line); a.at.now += 80 * DAY; assert.ok(await a.device.knows(a.key)); a.at.now += 11 * DAY; assert.equal(await a.device.knows(a.key), false);
});

test('after an update the AI is told of the new list, and of the old one till the new one is here', async () => {
  const a = await made(), list = (names) => (v) => ({ body: JSON.stringify({ jsonrpc: '2.0', id: 0, result: { tools: names } }) }), tokens = await a.login();
  a.line.answers = list(['walk']); await a.device.join(a.line); await wait(40); a.device.gone(a.line);
  assert.deepEqual((await a.ask(tokens, 'tools/list', 7)).said, { jsonrpc: '2.0', id: 7, result: { tools: ['walk'] } });
  let loads = 3; a.line.answers = (v) => (loads-- > 0 ? { status: 503, body: '{"error":"loading"}' } : list(['walk', 'look_at_cat'])(v));
  await a.device.join(a.line); await wait(2); assert.deepEqual((await a.ask(tokens, 'tools/list')).said.result.tools, ['walk']); await wait(80); a.device.gone(a.line);
  assert.deepEqual((await a.ask(tokens, 'tools/list')).said.result.tools, ['walk', 'look_at_cat']);
});

test('what an app does not know is not asked for again and again', async () => {
  const a = await made(), asked = []; a.line.answers = (v) => { const { method } = JSON.parse(v.body); asked.push(method); return { body: JSON.stringify(method === 'server/discover' ? { jsonrpc: '2.0', id: 0, error: { code: -32601, message: 'no' } } : { jsonrpc: '2.0', id: 0, result: {} }) }; };
  await a.device.join(a.line); await wait(60); assert.deepEqual(asked, ['initialize', 'tools/list', 'server/discover']);
});

test("an app that still loads is said in MCP's own words", async () => {
  const a = await made(), tokens = await a.login(); a.line.answers = () => ({ status: 503, body: '{"error":"loading"}' });
  const got = await a.ask(tokens); assert.equal(got.status, 200); assert.equal(got.said.result.isError, true); assert.match(got.said.result.content[0].text, /正在載入/);
  assert.equal((await a.ask(tokens, 'ping', 7)).said.id, 7);
});

test('who was let go of while the app answered hears nothing of it, and it is not kept', async () => {
  const a = await made({ setupTries: 0 }), tokens = await a.login(); a.line.answers = () => null; const asked = a.ask(tokens, 'tools/list'); await wait(5);
  const question = a.line.said.at(-1); assert.equal(typeof question.id, 'string'); a.device.kept.logins = [];
  await a.device.said(a.line, { id: question.id, status: 200, type: 'application/json', body: '{"jsonrpc":"2.0","id":1,"result":{"private":1}}' }); assert.equal(await asked, null); assert.ok(!a.at.kept.includes('private'));
  const other = { send() {}, close() {} }, more = await a.login(), mine = a.ask(more); await wait(5); const next = a.line.said.at(-1); await a.device.said(other, { id: next.id, status: 200, body: 'x' }); // another line cannot answer for it
  await a.device.said(a.line, { id: next.id, status: 200, body: '{"jsonrpc":"2.0","id":1,"result":{}}' }); assert.deepEqual((await mine).said.result, {});
});

test('asking what is new does not use up the commands', async () => {
  const a = await made({ asked: 3, polled: 5, accessLasts: 5 * HOUR }), tokens = await a.login(); a.line.answers = () => ({ body: '{"jsonrpc":"2.0","id":1,"result":{}}' });
  for (let i = 0; i < 5; i++) assert.equal((await a.ask(tokens, 'events/poll')).status, 200); assert.equal((await a.ask(tokens, 'events/poll')).status, 429);
  for (let i = 0; i < 3; i++) assert.equal((await a.ask(tokens)).status, 200); assert.equal((await a.ask(tokens)).status, 429); a.at.now += HOUR; assert.equal((await a.ask(tokens)).status, 200);
});

test('a pairing code: ten minutes, and the newest only', async () => {
  let now = 1e12; const pairing = new Pairing({ origin: 'https://a.app', now: () => now }), first = pairing.start(), nonce = 'n'.repeat(43), hello = await pairing.hello(nonce), proof = await hmac(first, `device\nhttps://a.app\n${nonce}\n${hello.nonce}`);
  assert.equal(hello.proof, await hmac(first, `relay\nhttps://a.app\n${nonce}\n${hello.nonce}`)); assert.notEqual(hello.proof, proof);
  assert.equal(await pairing.proven({ nonce: hello.nonce, proof: hello.proof }), false); assert.equal(await pairing.proven({ nonce: hello.nonce, proof }), false); // one try for one hello
  const two = await pairing.hello(nonce), right = await hmac(first, `device\nhttps://a.app\n${nonce}\n${two.nonce}`); pairing.start(); assert.equal(await pairing.proven({ nonce: two.nonce, proof: right }), false);
  now += 10 * MINUTE + 1; assert.equal(await pairing.hello(nonce), null);
});

test('counts: one place has its own, a place that cannot be told has none', () => {
  let now = 0; const counts = new Counts({ login: [2, 5] }, () => now);
  assert.deepEqual([1, 2, 3].map(() => counts.often('login', 'a')), [false, false, true]); assert.equal(counts.often('login', 'b'), false); assert.deepEqual([1, 2, 3].map(() => counts.often('login', '')), [false, false, true]);
  now += HOUR; assert.equal(counts.often('login', 'a'), false);
  const wide = new Counts({ login: [2, 1000] }); let went = 0; for (let i = 0; i < 100; i++) went += !wide.often('login', placeOf(`2001:db8:1:${i}::1`)); assert.equal(went, 10); assert.equal(wide.often('login', placeOf('2001:db8:2::1')), false); // one customer with many networks
});

test('a program on the same computer: that computer only', () => {
  assert.equal(whoIs('local-codex', 'http://127.0.0.1:65535/callback/abcdefgh1234').name, 'Codex');
  assert.equal(whoIs('https://claude.ai/oauth/claude-code-client-metadata', 'http://localhost:1/callback').name, 'Claude Code'); assert.equal(whoIs('https://evil.app/x.json', 'http://localhost:1/callback').name, '這台電腦上的程式'); assert.equal(whoIs('https://evil.app/x.json', 'https://claude.ai/api/mcp/auth_callback'), null);
  for (const uri of ['http://127.0.0.2:1/x', 'http://127.0.0.1.example.org:1/x', 'http://127.0.0.1@evil.app/', 'http://192.168.0.1/x', 'http://127.0.0.1:0/x', 'http://127.0.0.1:65536/x', 'http://127.0.0.1:1/x?a=b', 'http://127.0.0.1:1/x#y', 'http://127.0.0.1:1/x/..', 'https://localhost.evil.app/'])
    assert.equal(whoIs('local-codex', uri), null, uri);
});
