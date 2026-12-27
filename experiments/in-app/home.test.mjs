import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '../../relay/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StreamableHTTPClientTransport } from '../../relay/node_modules/@modelcontextprotocol/sdk/dist/esm/client/streamableHttp.js';
import { createInAppRelay } from './home.mjs';
import { madeUpApp } from '../../relay/test/relays.mjs';

const ORIGIN = 'https://made-up-phone.app', redirect = 'https://claude.ai/api/mcp/auth_callback';
test('MCP\'s own client logs in to an app that is its own relay, and the app was closed in between', async () => {
  const safe = { text: '' }; let on = true, camera = false, relay; const open = () => { relay = createInAppRelay({ origin: ORIGIN, app: { name: 'Made up', consent: 'x' }, store: { get: () => safe.text, set: (t) => { safe.text = t; } }, authorized: () => on, authorizeRequest: ({ rpc }) => rpc.params?.name !== 'camera' || camera || '沒有開放相機。', dispatcher: madeUpApp().dispatcher }); };
  open(); const { code } = await relay.code(), kept = {}; let sent;
  // what the native part does: one request in, one answer out
  const fetch = async (url, { method = 'GET', headers = {}, body } = {}) => { if (!relay) throw new TypeError('the app is closed'); const at = new URL(url), got = await relay.ask({ method, url: at.pathname + at.search, headers: { host: at.host, ...Object.fromEntries(new Headers(headers)) }, body: body && String(body), place: '203.0.113.7' }); return new Response([204, 304].includes(got.status) || !got.body ? null : got.body, got); };
  const authProvider = { redirectUrl: redirect, clientMetadata: { redirect_uris: [redirect] }, clientInformation: () => kept.c, saveClientInformation: (c) => { kept.c = c; }, tokens: () => kept.t, saveTokens: (t) => { kept.t = t; }, saveCodeVerifier: (v) => { kept.v = v; }, codeVerifier: () => kept.v, redirectToAuthorization: (u) => { sent = u; } };
  const way = () => new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { authProvider, fetch }), client = () => new Client({ name: 'x', version: '1' }), first = way();
  await assert.rejects(client().connect(first)); const led = await fetch(`${ORIGIN}/oauth/authorize`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams([...sent.searchParams, ['code', code]]) });
  await first.finishAuth(new URL(led.headers.get('location')).searchParams.get('code')); const it = client(); await it.connect(way());
  assert.equal((await it.callTool({ name: 'get_state', arguments: {} })).content[0].text, 'here is one'); assert.equal((await it.callTool({ name: 'camera', arguments: {} })).content[0].text, '沒有開放相機。'); assert.deepEqual(relay.ais(), ['Claude']);
  assert.ok(!safe.text.includes(kept.t.access_token.split('.')[1]));
  relay = null; await assert.rejects(it.callTool({ name: 'get_state', arguments: {} }), /closed/); // the app is gone, and nobody is there to say why
  open(); assert.equal((await it.callTool({ name: 'get_state', arguments: {} })).content[0].text, 'here is one'); // opened again: still logged in
  on = false; await assert.rejects(it.callTool({ name: 'get_state', arguments: {} })); on = true; await relay.newKey(); await assert.rejects(it.callTool({ name: 'get_state', arguments: {} }));
});
