// MCP's own client, with its own OAuth: it finds the way in by itself from nothing but the address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ORIGIN, asker, cloud, device, own } from './relays.mjs';

for (const kind of [own, cloud]) for (const redirect of ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:51234/callback']) test(`${kind.name}: led back to ${new URL(redirect).host}`, async () => {
  const relay = await kind.start(), one = await device(relay), { code } = await one.client.code(), kept = {}, ask = asker(relay); let sent;
  const authProvider = { redirectUrl: redirect, clientMetadata: { client_name: 'Claude Code', redirect_uris: [redirect], token_endpoint_auth_method: 'none' }, state: () => 'made-up',
    clientInformation: () => kept.client, saveClientInformation: (c) => { kept.client = c; }, tokens: () => kept.tokens, saveTokens: (t) => { kept.tokens = t; }, saveCodeVerifier: (v) => { kept.verifier = v; }, codeVerifier: () => kept.verifier, redirectToAuthorization: (u) => { sent = u; } };
  const way = () => new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { authProvider, fetch: ask }), client = () => new Client({ name: 'made-up', version: '1' });
  const first = way(); await assert.rejects(client().connect(first)); assert.equal(sent.origin, ORIGIN);
  assert.equal((await ask(sent)).status, 200);
  const led = await ask('/oauth/authorize', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams([...sent.searchParams, ['code', code]]) }); assert.equal(led.status, 302);
  await first.finishAuth(new URL(led.headers.get('location')).searchParams.get('code'));
  const it = client(); await it.connect(way()); assert.deepEqual((await it.listTools()).tools.map((t) => t.name), ['get_state']);
  assert.equal((await it.callTool({ name: 'get_state', arguments: {} })).content[0].text, 'here is one');
  kept.tokens = { ...kept.tokens, access_token: `${kept.tokens.access_token.split('.')[0]}.${'x'.repeat(43)}` }; assert.equal((await it.callTool({ name: 'get_state', arguments: {} })).content[0].text, 'here is one'); // over: it gets another by itself
  one.client.off(); const away = await it.callTool({ name: 'get_state', arguments: {} }); assert.equal(away.isError, true); await it.close(); await relay.stop();
});
