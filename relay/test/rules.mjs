// The rules of a relay, asked of both homes of the one core. Everything here is made up.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { CHATGPT, CLAUDE, ORIGIN, PAGE, ai, asker, challenge, device, query, readFile, sockets, until, verifier, wait } from './relays.mjs';

const j = (body, more = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...more }, body: JSON.stringify(body) });
export const rules = (kind, more = () => {}) => describe(kind.name, { concurrency: 1 }, () => {
  let relay; const off = [];
  const dev = async (more) => { const d = await device(more?.relay ?? relay, more); off.push(d.client); return d; };
  before(async () => { relay = await kind.start({ limits: { login: [500, 5000] } }); });
  after(async () => { off.forEach((c) => c.off()); await relay.stop(); });

  test('what an AI reads first', async () => {
    const ask = asker(relay), of = async (path) => (await ask(path)).json();
    assert.deepEqual(await of('/healthz'), { ok: true });
    assert.equal((await of('/.well-known/oauth-protected-resource/mcp')).resource, `${ORIGIN}/mcp`);
    const about = await of('/.well-known/oauth-authorization-server');
    assert.equal(about.issuer, ORIGIN); assert.deepEqual(about.code_challenge_methods_supported, ['S256']);
    assert.equal((await ask('/', { headers: { host: 'elsewhere.app' } })).status, 404); assert.equal((await ask('/healthz', { headers: { host: 'elsewhere.app' } })).status, 404);
    const out = await ask('/mcp', j({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    assert.equal(out.status, 401); assert.match(out.headers.get('www-authenticate'), /resource_metadata="https:\/\/relay\.made-up\.app\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.equal((await ask('/mcp')).status, 405);
  });

  test('an AI logs in by the code the app shows, once, and works the app', async () => {
    const one = await dev(), { code, lasts } = await one.client.code();
    assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/); assert.equal(lasts, 300);
    const claude = await ai(relay).login(`${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`);
    assert.equal(claude.back.searchParams.get('iss'), ORIGIN); assert.equal(claude.back.searchParams.get('state'), 'st&1');
    assert.equal(claude.said.scope, 'mcp:tools offline_access');
    assert.deepEqual(await claude.tool(), { words: 'here is one', wrong: false });
    assert.equal(one.app.asked.at(-1).headers.authorization, undefined);
    await until(() => one.client.state().ais.includes('Claude')); // told at once
    assert.equal((await ai(relay).type(code)).status, 403); // used
    assert.equal((await claude.rpc('notifications/initialized', {}, {}, null)).status, 202);
  });

  test('everybody has the same address: the code says which device', async () => {
    const a = await dev({ name: 'a' }), b = await dev({ name: 'b' });
    const forB = await ai(relay).login((await b.client.code()).code), forA = await ai(relay, CHATGPT).login((await a.client.code()).code);
    assert.equal((await forB.tool()).words, 'here is b'); assert.equal((await forA.tool()).words, 'here is a');
    const [idA, idB] = [forA, forB].map((x) => x.access.split('.')[0]), own = forB.access;
    forB.access = `${idA}.${own.split('.')[1]}`; assert.equal((await forB.rpc('tools/list')).status, 401); // b's secret under a's name
    forB.access = own; assert.notEqual(idA, idB); assert.deepEqual(a.client.state().ais, ['ChatGPT']);
  });

  test('the way back: only right, only once, only with the proof', async () => {
    const one = await dev(), claude = ai(relay), way = async () => new URL((await claude.type((await one.client.code()).code)).headers.get('location')).searchParams.get('code');
    const form = { grant_type: 'authorization_code', redirect_uri: CLAUDE.redirect_uri, code_verifier: verifier };
    let code = await way();
    assert.equal((await claude.token({ ...form, code, code_verifier: verifier.replace('B', 'C') })).status, 400); assert.equal((await claude.token({ ...form, code })).status, 400); // a wrong try uses it up
    code = await way(); assert.equal((await claude.token({ ...form, code, redirect_uri: CHATGPT.redirect_uri })).status, 400);
    code = await way(); assert.equal((await claude.token({ ...form, code, client_id: 'chatgpt' })).status, 400);
    code = await way(); assert.equal((await claude.token({ ...form, code, resource: 'https://other.app/mcp' })).status, 400); assert.equal((await claude.token({ ...form, code })).status, 200);
  });

  test('an old refresh token ends that login', async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code), first = claude.refresh, was = claude.access;
    assert.equal((await claude.again()).status, 200); assert.notEqual(claude.access, was);
    assert.equal((await claude.again(first)).status, 200); // its answer was lost: once more within a minute
    assert.equal((await claude.tool()).wrong, false);
    const many = await Promise.all(Array.from({ length: 5 }, () => claude.token({ grant_type: 'refresh_token', refresh_token: first }))); // several at once, as an AI with several questions does
    for (const got of many) { assert.equal(got.status, 200); claude.access = (await got.json()).access_token; assert.equal((await claude.tool()).wrong, false); }
    assert.equal((await claude.again(`${first.split('.')[0]}.${'x'.repeat(43)}`)).status, 400); assert.equal((await claude.tool()).wrong, false); // a guess ends nothing
  });

  test('a token that is renewed while the app answers: done once, and the answer arrives', async () => {
    let times = 0; const one = await dev({ tool: async (rpc, ok) => { times++; await wait(200); return ok({ content: [{ type: 'text', text: 'done' }] }); } }), claude = await ai(relay).login((await one.client.code()).code);
    const asked = claude.tool(); await wait(50); assert.equal((await claude.again()).status, 200); assert.equal((await asked).words, 'done'); assert.equal(times, 1);
  });

  test('a new key that never arrived does not lose the phone', async () => {
    const one = await dev(), before = one.kept.key, claude = await ai(relay).login((await one.client.code()).code), id = before.split('.')[0]; one.client.off();
    const { WebSocket } = await import('ws'), ws = new WebSocket(`ws://127.0.0.1:${relay.port()}/api/remote/phone`, { headers: { host: new URL(ORIGIN).host, authorization: `Bearer ${before}` } }), heard = [];
    ws.on('message', (d) => heard.push(JSON.parse(String(d)))); await until(() => heard.some((h) => h.state)); ws.send('{"do":"new-key"}'); await until(() => heard.some((h) => h.key)); ws.terminate(); // and it does not say that it has it
    assert.equal((await claude.rpc('tools/list')).status, 401); const again = await dev({ key: before }); assert.ok(again.client.state().up); again.client.off();
    const newer = heard.find((h) => h.key).key; assert.equal(newer.split('.')[0], id); assert.ok((await dev({ key: newer })).client.state().up); await assert.rejects(dev({ key: before })); // used once, the new one is the only one
  });

  test('a refusal is not remembered as what the app can do', async () => {
    let allowed = true; const one = await dev({ allow: () => allowed }), claude = await ai(relay).login((await one.client.code()).code); allowed = false;
    assert.ok((await claude.rpc('tools/list')).said.error); one.client.off(); await wait(50); assert.equal((await claude.rpc('tools/list')).said.result.tools[0].name, 'get_state');
    assert.equal((await claude.rpc('tools/list', { cursor: '2' })).status, 503);
  });

  test('a stranger leaves nothing behind', async () => {
    const stranger = ai(relay), other = 'a'.repeat(22), count = async () => (kind.name === 'self' ? relay.relay.list().length : 0) /* an object that was only read counts there too, though nothing is in it */, were = await count();
    for (const form of [{ grant_type: 'authorization_code', code: `${other}.${'b'.repeat(43)}`, redirect_uri: CLAUDE.redirect_uri, code_verifier: verifier }, { grant_type: 'refresh_token', refresh_token: `${other}.${'b'.repeat(43)}` }]) assert.equal((await stranger.token(form)).status, 400);
    stranger.access = `${other}.${'b'.repeat(43)}`; assert.equal((await stranger.rpc('tools/list')).status, 401); assert.equal(await count(), were);
    const Socket = sockets(relay), s = new Socket(`${ORIGIN.replace('https', 'wss')}/api/remote/web?device=${other}`), said = []; s.onmessage = (e) => said.push(e.data); await until(() => said.length); assert.equal(said[0], '{"refused":"key"}'); assert.equal(await count(), were);
  });

  test('nobody is led to a place that is not on the list', async () => {
    const ask = asker(relay), page = async (who, more) => ask(`/oauth/authorize?${query(who, more)}`);
    for (const uri of ['https://evil.app/api/mcp/auth_callback', 'https://claude.ai.evil.app/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback?x=1', 'javascript:alert(1)', 'http://127.0.0.1.evil.app/callback', 'http://127.0.0.1@evil.app/'])
      for (const id of ['claude', 'chatgpt', 'local-codex']) { const got = await page({ client_id: id, redirect_uri: uri }); assert.equal(got.status, 400, uri); assert.equal(got.headers.get('location'), null); }
    assert.equal((await page({ ...CLAUDE, client_id: 'chatgpt' })).status, 400);
    const plain = await page(CLAUDE, { code_challenge_method: 'plain' }); assert.equal(plain.status, 302); assert.match(plain.headers.get('location'), /^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=invalid_request/);
    const good = await page(CLAUDE, { state: '"><script>x' }), html = await good.text();
    assert.equal(good.status, 200); assert.ok(!html.includes('<script>')); assert.ok(html.includes('Made-up &#60;App&#62;')); assert.ok(html.includes('登入後會回到：<b>claude.ai</b>'));
    assert.match(good.headers.get('content-security-policy'), /default-src 'none'.*form-action 'self' https:\/\/claude\.ai;.*frame-ancestors 'none'/);
  });

  test('an address of before: a page says so, shows only the right one, and leads nowhere else', async () => {
    const ask = asker(relay), page = async (who, accept = 'zh-TW') => { const got = await ask(`/oauth/authorize?${query(who, { resource: `${ORIGIN}/web/mcp?"><b>call-this-number` })}`, { headers: { 'accept-language': accept } }); return { status: got.status, html: await got.text(), to: got.headers.get('location') }; };
    const zh = await page(CLAUDE); assert.equal(zh.status, 400); assert.equal(zh.to, null); assert.match(zh.html, /連接器的網址不對/); assert.ok(zh.html.includes(`<code>${ORIGIN}/mcp</code>`)); assert.doesNotMatch(zh.html, /call-this-number|web\/mcp|<form|<script/);
    assert.ok(zh.html.includes(`connectorUrl=${encodeURIComponent(`${ORIGIN}/mcp`)}`)); assert.match(zh.html, /href="https:\/\/claude\.ai\/api\/mcp\/auth_callback\?error=invalid_target/);
    const en = await page(CHATGPT, 'en'); assert.match(en.html, /address is wrong/); assert.doesNotMatch(en.html, /Add to Claude|[\u3400-\u9fff]/);
    assert.equal((await ask(`/oauth/authorize?${query({ ...CLAUDE, redirect_uri: 'https://evil.app/' }, { resource: 'x' })}`)).status, 400);
  });

  test('AIs on the web and programs on a computer may sign up; others not', async () => {
    const ask = asker(relay), up = async (uris, name) => { const got = await ask('/oauth/register', j({ redirect_uris: uris, client_name: name })); return { status: got.status, ...(await got.json()) }; };
    assert.equal((await up([CLAUDE.redirect_uri])).client_id, 'claude'); assert.equal((await up([CHATGPT.redirect_uri])).client_id, 'chatgpt');
    assert.equal((await up(['http://localhost:51234/callback'], 'Claude Code (x)')).client_id, 'local-claude-code'); assert.equal((await up(['http://127.0.0.1:1455/callback/AbCdEfGhIjKl'], 'Codex')).client_id, 'local-codex');
    assert.deepEqual((await up(['http://127.0.0.1:33418/', 'https://vscode.dev/redirect'], 'Visual Studio Code')).redirect_uris, ['http://127.0.0.1:33418/']);
    for (const uris of [['https://evil.app/cb'], [], 'x', [CLAUDE.redirect_uri, 'https://evil.app/cb'], ['evil:cb']]) assert.equal((await up(uris)).status, 400);
    const page = await (await ask(`/oauth/authorize?${query({ client_id: 'local-codex', redirect_uri: 'http://127.0.0.1:1455/callback' })}`)).text(); assert.match(page, /名字是那個程式自己說的/);
    const one = await dev(), who = { client_id: 'local-codex', redirect_uri: 'http://127.0.0.1:1455/callback' }, codex = await ai(relay, who).login((await one.client.code()).code);
    assert.equal((await codex.tool()).wrong, false); await until(() => one.client.state().ais.includes('Codex'));
  });

  test('a new key: whoever was in is out, and so is a login code shown before', async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code), old = one.kept.key, { code } = await one.client.code();
    await one.client.newKey(); assert.notEqual(one.kept.key, old); assert.deepEqual(one.client.state().ais, []);
    assert.equal((await claude.rpc('tools/list')).status, 401); assert.equal((await claude.again()).status, 400); assert.equal((await ai(relay).type(code)).status, 403);
    await assert.rejects(dev({ key: old })); // the old key opens no line
    assert.equal((await (await ai(relay).login((await one.client.code()).code)).tool()).wrong, false);
  });

  test('one AI is let go, the others stay; and all of it is forgotten', async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code), gpt = await ai(relay, CHATGPT).login((await one.client.code()).code);
    assert.deepEqual((await one.client.drop('Claude')).ais, ['ChatGPT']);
    assert.equal((await claude.rpc('tools/list')).status, 401); assert.equal((await claude.again()).status, 400); assert.equal((await gpt.tool()).wrong, false);
    const key = one.kept.key; await one.client.forget(); assert.equal(one.kept.key, null); await until(() => !one.client.state().on); assert.equal(one.client.state().problem, null);
    await until(async () => (await gpt.rpc('tools/list')).status === 401); await assert.rejects(dev({ key }));
  });

  test('the true reason reaches the AI', async () => {
    let how = null; const one = await dev({ allow: ({ rpc }) => rpc.params?.name !== 'camera' || '使用者沒有開放相機畫面。', tool: (rpc, ok) => (how ? how(ok) : ok({ content: [{ type: 'text', text: 'done' }] })) });
    const claude = await ai(relay).login((await one.client.code()).code);
    assert.deepEqual(await claude.tool('camera'), { words: '使用者沒有開放相機畫面。', wrong: true });
    how = () => { throw new Error('made up'); }; assert.match((await claude.tool()).words, /出錯了/);
    how = () => new Promise(() => {}); const began = Date.now(); assert.match((await claude.tool()).words, /事情可能已經做了/); assert.ok(Date.now() - began >= 1400);
    how = (ok) => wait(300).then(() => ok({ content: [{ type: 'text', text: 'done' }] }));
    const many = await Promise.all(Array.from({ length: 12 }, () => claude.tool())); assert.ok(many.some((x) => /前面幾件事/.test(x.words))); assert.ok(many.some((x) => x.words === 'done'));
    one.client.off(); await wait(50); assert.match((await claude.tool()).words, /現在連不到/);
    const list = await claude.rpc('tools/list'); assert.equal(list.status, 200); assert.equal(list.said.result.tools[0].name, 'get_state'); // the app's last words, while it is away
    assert.equal((await claude.rpc('initialize', { protocolVersion: '2025-06-18' })).said.result.protocolVersion, '2025-06-18');
    const other = await claude.rpc('prompts/list'); assert.equal(other.status, 503); assert.ok(other.headers.get('retry-after'));
  });

  test('an app whose timer is a little early does not say that it went wrong', async () => {
    const one = await dev({ tool: () => new Promise(() => {}), setTimer: (f, ms) => setTimeout(f, ms > 1000 && ms < 2000 ? ms - 400 : ms) });
    assert.match((await (await ai(relay).login((await one.client.code()).code)).tool()).words, /事情可能已經做了/);
  });

  test('the login page speaks the language that stands first in the browser', async () => {
    const page = async (accept, more = {}) => { const got = await asker(relay)(`/oauth/authorize?${query(CLAUDE, more)}`, { headers: accept ? { 'accept-language': accept } : {} }); return got.text(); };
    for (const at of ['en-US,en;q=0.9,zh-TW;q=0.8', 'ja-JP,en;q=0.5', 'fr', 'zh;q=0.2,en;q=0.9']) { const html = await page(at); assert.match(html, /<html lang="en">/, at); assert.match(html, /Let Claude operate your Made-up &#60;App&#62;\?/); assert.match(html, /made-up data/); assert.doesNotMatch(html, /[\u3400-\u9fff]/); }
    for (const at of [null, 'zh-TW,zh;q=0.9,en;q=0.8', 'ja,zh-Hant;q=0.9,en;q=0.1', 'zh-CN']) { const html = await page(at); assert.match(html, /<html lang="zh-Hant">/, String(at)); assert.match(html, /也拿得到假資料/); }
    const wrong = await asker(relay)('/oauth/authorize', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN, 'accept-language': 'en' }, body: String(query(CLAUDE, { code: 'AAAABBBB' })) });
    assert.equal(wrong.status, 403); assert.match(await wrong.text(), /wrong or has expired/);
  });

  test('an app that never answers keeps no place for ever', async () => {
    let stuck = true; const one = await dev({ setTimer: (f, ms) => setTimeout(f, ms === 10000 || ms === 25000 ? ms : Math.min(ms, 300)), tool: (rpc, ok) => (stuck ? new Promise(() => {}) : ok({ content: [{ type: 'text', text: 'done' }] })) }), claude = await ai(relay).login((await one.client.code()).code);
    await Promise.all(Array.from({ length: 8 }, () => claude.tool())); stuck = false; assert.equal((await claude.tool()).words, 'done');
  });

  test('a key that could not be saved is not used', async () => {
    let full = false, saved = null; const one = await dev({ keep: async (k) => { if (full) throw new Error('storage'); saved = k; } }); full = true; const before = saved;
    await assert.rejects(one.client.newKey()); full = false; await until(() => one.client.state().up, 8000); one.client.off(); assert.equal(saved, before); const again = await dev({ key: before }); assert.ok(again.client.state().up);
  });

  test('a new key that is still being saved as the line goes', async () => {
    let slow = 0; const one = await dev({ keep: async () => { await wait(slow); } }); slow = 100; const asked = one.client.newKey().catch(() => {}); await wait(50); const were = one.Socket.lines.length; one.Socket.lines.at(-1).ws.terminate(); await asked;
    await until(() => one.Socket.lines.length > were && one.client.state().up); const claude = await ai(relay).login((await one.client.code()).code); assert.equal((await claude.tool()).wrong, false);
  });

  test('a line that breaks comes back by itself, and the AI stays logged in', async () => {
    const quick = { setTimer: (f, ms) => setTimeout(f, ms === 10000 ? ms : ms / 50) } /* the waits between two tries, not how long an answer may take: a busy computer needs that */, one = await dev(quick), claude = await ai(relay).login((await one.client.code()).code);
    one.Socket.lines.at(-1).ws.terminate(); await until(() => one.states.some((s) => s.problem === 'offline')); await until(() => one.client.state().up);
    assert.equal(one.Socket.lines.length, 2); assert.equal((await claude.tool()).wrong, false);
    await relay.again(); await until(() => !one.client.state().up); await until(() => one.client.state().up); // the relay itself was started again
    assert.equal((await claude.tool()).wrong, false);
  });

  test('two copies of one key: the later has the line, and the first does not fight for it', async () => {
    const one = await dev(), two = await dev({ key: one.kept.key, name: 'two' });
    await until(() => one.client.state().problem === 'moved'); assert.equal(one.client.state().on, false); await wait(200); assert.ok(two.client.state().up); assert.equal(one.Socket.lines.length, 1);
  });

  test("the app's own clock may be wrong", async () => {
    const real = Date.now; for (const by of [-3600000, 3600000]) {
      const one = await dev({ tool: (rpc, ok) => ok({ content: [{ type: 'text', text: 'done' }] }) }), claude = await ai(relay).login((await one.client.code()).code);
      if (kind.name === 'cloudflare') Date.now = () => real() + by; // the relay is another program: only this end is wrong
      try { assert.equal((await claude.tool()).words, 'done'); } finally { Date.now = real; }
    }
  });

  test('five thousand questions on one line', async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code);
    for (let i = 0; i < 5000; i += 8) for (const got of await Promise.all(Array.from({ length: 8 }, () => claude.rpc('tools/list')))) assert.equal(got.status, 200);
    assert.equal(one.Socket.lines.length, 1);
  });

  test('too big, not JSON, a line without a key', async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code), auth = { authorization: `Bearer ${claude.access}` };
    assert.equal((await asker(relay)('/mcp', j({ x: 'a'.repeat(70000) }, auth))).status, 413);
    assert.equal((await claude.tool()).wrong, false);
    const id = one.kept.key.split('.')[0], Socket = sockets(relay), closed = (words) => new Promise((done) => { const s = new Socket(`${ORIGIN.replace('https', 'wss')}/api/remote/web?device=${id}`), said = []; s.onmessage = (e) => said.push(e.data); s.onclose = () => done(said); if (words) s.onopen = () => s.send(words); });
    if (kind.name === 'self') assert.deepEqual(await closed(null), []); // said nothing (workerd sends that close only as its object falls asleep)
    assert.deepEqual(await closed(JSON.stringify({ key: `${id}.${'a'.repeat(43)}` })), ['{"refused":"key"}']); assert.deepEqual(await closed('x'.repeat(600)), []); assert.deepEqual(await closed('not json'), []);
    const quiet = Array.from({ length: kind.name === 'self' ? 0 : 6 }, () => closed(null)); await wait(100); assert.ok(quiet.length === 0 || (await Promise.race([Promise.any(quiet), wait(100)])) !== undefined); // four that say nothing, no more
    assert.ok(one.client.state().up);
    const ask = asker(relay), up = { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==', 'sec-websocket-version': '13' };
    assert.equal((await ask(`/api/remote/web?device=${id}`, { headers: { ...up, origin: 'https://evil.app' } })).status, 403); assert.equal((await ask('/api/remote/phone', { headers: { ...up, authorization: `Bearer ${id}.${'a'.repeat(43)}` } })).status, 401);
  });

  test('an app without a browser calls with its key in Authorization', async () => {
    const { WebSocket } = await import('ws'), one = await dev(); one.client.off();
    const ws = new WebSocket(`ws://127.0.0.1:${relay.port()}/api/remote/phone`, { headers: { host: new URL(ORIGIN).host, authorization: `Bearer ${one.kept.key}` } });
    const first = JSON.parse(await new Promise((done, fail) => { ws.on('message', (d) => done(String(d))); ws.on('error', fail); }));
    assert.equal(first.state.url, `${ORIGIN}/mcp`); assert.ok(Math.abs(first.state.now - Date.now()) < 5000); ws.close();
  });

  test('a stranger who guesses does not shut the owner out', async () => {
    const strict = await kind.start({ limits: { login: [5, 200] } }), one = await dev({ relay: strict }), { code } = await one.client.code(), stranger = ai(strict, CLAUDE, { place: '198.51.100.9' });
    for (let i = 0; i < 5; i++) assert.equal((await stranger.type('AAAAAAAA')).status, 403);
    const last = await stranger.type(code); assert.equal(last.status, 403); assert.match(await last.text(), /試太多次了/); // even the right one
    const owner = await ai(strict).login(code); assert.equal((await owner.tool()).wrong, false);
    one.client.off(); await strict.stop();
  });

  test('who may have a key at a hosted relay', async () => {
    const closed = await kind.start({ enrol: 'closed', invite: 'made-up-invite' }), ask = asker(closed);
    assert.equal((await ask('/api/remote/enrol', j({}))).status, 403); assert.equal((await ask('/api/remote/enrol', j({ invite: 'x' }))).status, 403);
    const got = await ask('/api/remote/enrol', j({ invite: 'made-up-invite' })); assert.equal(got.status, 200); assert.match((await got.json()).key, /^[\w-]{22}\.[\w-]{43}$/);
    assert.equal((await ask('/api/remote/pair/hello', j({ nonce: 'a'.repeat(43) }))).status, 404); assert.equal((await ask('/api/remote/enrol', j({ invite: 'made-up-invite' }, { origin: 'https://evil.app' }))).status, 403);
    const pre = await ask('/api/remote/enrol', { method: 'OPTIONS', headers: { origin: PAGE } }); assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), PAGE);
    await closed.stop();
  });

  test('only digests are kept', { skip: kind.name !== 'self' }, async () => {
    const one = await dev(), claude = await ai(relay).login((await one.client.code()).code), whole = await readFile(relay.path, 'utf8');
    for (const x of [one.kept.key, claude.access, claude.refresh]) assert.ok(!whole.includes(x.split('.')[1])); assert.equal((await stat(relay.path)).mode & 0o777, 0o600);
  });

  more({ dev, get relay() { return relay; } });
});
