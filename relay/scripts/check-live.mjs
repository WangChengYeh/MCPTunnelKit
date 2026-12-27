// Is the relay that was just put up a good one? Asks it from outside as a made-up phone and a made-up AI. Everything it sends is made up, and it takes
// its device away again.   INVITE=… node scripts/check-live.mjs https://the-relay   (INVITE: only while it is closed)
import { createHash, randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';

const at = (process.argv[2] ?? '').replace(/\/$/, ''), local = /^http:\/\/127\.0\.0\.1:\d+$/.test(at);
if (!local && !/^https:\/\/[a-z0-9.-]+$/i.test(at)) { console.error('node scripts/check-live.mjs https://the-relay'); process.exit(2); }
const invite = process.env.INVITE, wait = (ms) => new Promise((r) => setTimeout(r, ms)), quick = process.argv.includes('--quick');
const ask = (path, { headers, body, method = body === undefined ? 'GET' : 'POST' } = {}) => fetch(at + path, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000) });
const json = (path, value, headers = {}) => ask(path, { headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) });
const form = (path, value) => ask(path, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: String(new URLSearchParams(value)) });
let bad = 0;
async function check(words, work) { const began = performance.now(); try { const more = await work(); console.log(`ok    ${words}${typeof more === 'string' ? `: ${more}` : ''}`); return true; } catch (error) { bad++; console.log(`WRONG ${words}: ${error.message} (${Math.round(performance.now() - began)} ms)`); return false; } }
const must = (yes, words) => { if (!yes) throw new Error(words); };

let key, line, heard = [], asked = 0;
const hear = async (what, most = 10000) => { for (const end = Date.now() + most; Date.now() < end; await wait(20)) { const i = heard.findIndex(what); if (i >= 0) return heard.splice(i, 1)[0]; } throw new Error('the phone heard nothing'); };
function call() {
  return new Promise((done, fail) => {
    line = new WebSocket(`${at.replace(/^http/, 'ws')}/api/remote/phone`, { headers: { authorization: `Bearer ${key}` } }); line.on('open', done); line.on('error', fail);
    line.on('message', (data) => {
      const said = JSON.parse(String(data)); if (!said.id) return heard.push(said);
      const rpc = JSON.parse(said.body); if (rpc.method === 'tools/call') asked++;
      const result = rpc.method === 'tools/list' ? { tools: [{ name: 'get_state', description: 'made up', inputSchema: { type: 'object' } }] } : rpc.method === 'initialize' ? { protocolVersion: rpc.params.protocolVersion ?? '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'made up', version: '1' } } : { content: [{ type: 'text', text: 'made-up answer' }] };
      line.send(JSON.stringify({ id: said.id, status: rpc.id === undefined ? 202 : 200, type: 'application/json', body: rpc.id === undefined ? '' : JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }) }));
    });
  });
}
const verifier = randomBytes(32).toString('base64url'), q = { response_type: 'code', client_id: 'claude', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'made-up', scope: 'mcp:tools offline_access', resource: `${at}/mcp` };
let tokens; const mcp = async (method, params = {}) => { const r = await json('/mcp', { jsonrpc: '2.0', id: 1, method, params }, { authorization: `Bearer ${tokens.access_token}` }); return { status: r.status, said: r.status === 200 ? await r.json() : null }; };
const tool = async () => { const got = await mcp('tools/call', { name: 'get_state', arguments: {} }); must(got.said?.result?.content?.[0]?.text === 'made-up answer', `${got.status} ${JSON.stringify(got.said)}`); };

const up = await check('it is there', async () => { const r = await ask('/healthz'); must(r.status === 200 && (await r.json()).ok, `status ${r.status}`); });
if (up) {
  await check('it says its own address', async () => { const about = await (await ask('/.well-known/oauth-authorization-server')).json(), its = await (await ask('/.well-known/oauth-protected-resource/mcp')).json(); must(about.issuer === at && its.resource === `${at}/mcp`, `${about.issuer} ${its.resource}`); });
  await check('nobody gets in without a login', async () => { const r = await json('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }); must(r.status === 401 && /resource_metadata=/.test(r.headers.get('www-authenticate') ?? ''), `status ${r.status}`); });
  await check('the login page, in both languages', async () => { for (const [lang, is] of [['en', 'lang="en"'], ['zh-TW', 'lang="zh-Hant"']]) { const r = await ask(`/oauth/authorize?${new URLSearchParams(q)}`, { headers: { 'accept-language': lang } }); must(r.status === 200 && (await r.text()).includes(is) && /form-action 'self'/.test(r.headers.get('content-security-policy') ?? ''), `${lang}: ${r.status}`); } });
  await check('it leads back to nobody unknown', async () => { const r = await ask(`/oauth/authorize?${new URLSearchParams({ ...q, redirect_uri: 'https://example.com/back' })}`); must(r.status === 400, `status ${r.status}`); });
  if (invite) await check('closed: a phone without the invitation gets no key', async () => { const r = await json('/api/remote/enrol', { name: 'made up' }); must(r.status === 403, `status ${r.status}`); });
  const in_ = await check('a phone gets its key', async () => { const r = await json('/api/remote/enrol', { name: 'made-up phone', ...(invite ? { invite } : {}) }), said = await r.json(); must(r.status === 200 && said.key, `status ${r.status} ${JSON.stringify(said)}`); ({ key } = said); must(said.url === `${at}/mcp`, said.url); });
  if (in_) try {
    await check('the phone is on the line', async () => { await call(); await hear((x) => x.state); });
    await check('a wrong login code is refused', async () => { const r = await form('/oauth/authorize', { ...q, code: 'AAAABBBB' }); must(r.status === 403, `status ${r.status}`); });
    const signed = await check('an AI signs in with the code of the phone', async () => {
      line.send('{"do":"code"}'); const { code } = await hear((x) => x.code), r = await form('/oauth/authorize', { ...q, code }); must(r.status === 302, `status ${r.status}`);
      const back = new URL(r.headers.get('location')); must(back.origin === 'https://claude.ai' && back.searchParams.get('iss') === at, 'led elsewhere');
      const got = await form('/oauth/token', { grant_type: 'authorization_code', client_id: q.client_id, code: back.searchParams.get('code'), redirect_uri: q.redirect_uri, code_verifier: verifier, resource: q.resource }); tokens = await got.json(); must(got.status === 200 && tokens.refresh_token, `token ${got.status}`);
      must((await form('/oauth/authorize', { ...q, code })).status === 403, 'the code was good twice');
    });
    if (signed) {
      await check('it asks the phone', async () => { const took = []; for (let i = 0; i < 10; i++) { const t = performance.now(); await tool(); took.push(performance.now() - t); } took.sort((a, b) => a - b); return `middle ${Math.round(took[5])} ms, slowest ${Math.round(took[9])} ms`; });
      await check('eight questions at once', async () => { const before = asked; await Promise.all(Array.from({ length: 8 }, tool)); must(asked - before === 8, `asked ${asked - before} times`); });
      if (!quick) await check('after half a minute of silence, on the same line', async () => { await wait(30000); must(line.readyState === 1, 'the line broke'); const t = performance.now(); await tool(); return `${Math.round(performance.now() - t)} ms`; });
      await check('the login is renewed', async () => { const r = await form('/oauth/token', { grant_type: 'refresh_token', client_id: q.client_id, refresh_token: tokens.refresh_token }); tokens = await r.json(); must(r.status === 200, `status ${r.status}`); await tool(); });
      await check('while the phone is away the AI is told so; it comes back and goes on', async () => { line.close(); await wait(1000); const got = await mcp('tools/call', { name: 'get_state', arguments: {} }); must(/cannot be reached/.test(JSON.stringify(got.said)), JSON.stringify(got)); await call(); await hear((x) => x.state); await tool(); });
    }
  } finally {
    await check('it is taken away again', async () => { if (line?.readyState !== 1) await call(); line.send('{"do":"forget"}'); await wait(1500); if (tokens) must((await mcp('tools/list')).status === 401, 'the AI still gets in'); must(!await call().then(() => true, () => false), 'the key is still good'); });
    line?.terminate();
  }
}
console.log(bad ? `\n${bad} wrong` : '\nall good'); process.exit(bad ? 1 : 0);
