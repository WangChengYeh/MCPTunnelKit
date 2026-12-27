// A made-up phone that stays on the line, so that a real Claude or ChatGPT can sign in and ask it. It answers with made-up words only and knows nothing of
// anybody. It shows the sign-in code (a new one every four minutes, and after each use) and every question it is asked; it takes its device away at the end.
//   INVITE=… node scripts/made-up-phone.mjs https://the-relay [minutes, 60 if left out]      (INVITE: only while the relay is closed)
import { WebSocket } from 'ws';

const at = (process.argv[2] ?? '').replace(/\/$/, ''), minutes = Number(process.argv[3] ?? 60), local = /^http:\/\/127\.0\.0\.1:\d+$/.test(at);
if (!local && !/^https:\/\/[a-z0-9.-]+$/i.test(at) || !(minutes > 0)) { console.error('node scripts/made-up-phone.mjs https://the-relay [minutes]'); process.exit(2); }
const say = (words) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${words}`), invite = process.env.INVITE;
const TOOLS = [
  { name: 'get_state', description: 'What the made-up test phone is doing now. Read only.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'repeat', description: 'The made-up test phone says a word back. It changes nothing.', inputSchema: { type: 'object', properties: { word: { type: 'string', maxLength: 100 } }, required: ['word'] }, annotations: { readOnlyHint: true, openWorldHint: false } }];
let calls = 0;
function answer({ method, params = {} }) {
  if (method === 'initialize') { say(`an AI opens: ${params.clientInfo?.name ?? '?'} ${params.clientInfo?.version ?? ''}, ${params.protocolVersion}`); return { result: { protocolVersion: params.protocolVersion ?? '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'Made-up phone', version: '1' } } }; }
  if (method === 'ping') return { result: {} };
  if (method === 'tools/list') { say('asks what there is'); return { result: { tools: TOOLS } }; }
  if (method !== 'tools/call') return { error: { code: -32601, message: 'Method not found' } };
  say(`call ${++calls}: ${params.name}`);
  const text = params.name === 'get_state' ? `Made-up phone: Luna stands in a made-up park. Question number ${calls}.` : params.name === 'repeat' ? String(params.arguments?.word ?? '').slice(0, 100) : null;
  return text === null ? { error: { code: -32602, message: 'Unknown tool' } } : { result: { content: [{ type: 'text', text }] } };
}
const r = await fetch(`${at}/api/remote/enrol`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Made-up phone', ...(invite ? { invite } : {}) }) });
if (r.status !== 200) { console.error(`No key: status ${r.status}${r.status === 403 ? ' (closed: INVITE is missing or wrong)' : ''}`); process.exit(1); }
const { key, url } = await r.json(); say(`the address for the AI: ${url}`);
let line, over = false, tries = 0, known = null, fresh;
const code = () => { clearTimeout(fresh); fresh = setTimeout(code, 4 * 60000); if (line?.readyState === 1) line.send('{"do":"code"}'); };
function call() {
  line = new WebSocket(`${at.replace(/^http/, 'ws')}/api/remote/phone`, { headers: { authorization: `Bearer ${key}` } });
  line.on('open', () => { say('on the line'); tries = 0; code(); }); line.on('error', () => {});
  line.on('close', () => { if (over) return; const later = Math.min(30, 2 ** tries++); say(`off the line, again in ${later} s`); setTimeout(call, later * 1000); });
  line.on('message', (data) => {
    const said = JSON.parse(String(data));
    if (said.code) return say(`SIGN-IN CODE: ${said.code}`);
    if (said.state) { const now = JSON.stringify(said.state); if (known !== null && now !== known) { say(`changed: ${now}`); code(); } known = now; return; }
    if (!said.id) return;
    const rpc = JSON.parse(said.body);
    if (rpc.id === undefined) return line.send(JSON.stringify({ id: said.id, status: 202, type: 'application/json', body: '' }));
    line.send(JSON.stringify({ id: said.id, status: 200, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, ...answer(rpc) }) }));
  });
}
function end() { if (over) return; over = true; if (line?.readyState === 1) line.send('{"do":"forget"}'); say(`taken away; ${calls} calls`); setTimeout(() => process.exit(0), 1500); }
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, end);
setTimeout(end, minutes * 60000); call();
