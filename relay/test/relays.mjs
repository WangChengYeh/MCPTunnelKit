// Both relays, started here with made-up data, and one way to ask either of them.
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createRelay, openFile } from '../self/home.mjs';
import { LIMITS, RULES } from '../core.mjs';
import { createRelayClient } from '../client/mcp-relay.mjs';

export const ORIGIN = 'https://relay.made-up.app', PAGE = 'https://app.made-up.app';
const app = { name: 'Made-up <App>', consent: { zh: '也拿得到假資料。', en: 'It can also get made-up data.' } };
const RULES_HERE = { asked: 100000, answer: 1500, again: 50, hello: 400 }, LIMITS_HERE = { login: [6, 200], ask: [100, 1000], pair: [20, 200], enrol: [100, 1000], register: [100, 1000] };

export const own = { name: 'self', async start({ enrol = 'open', invite, rules = {}, limits = {} } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'relay-')), path = join(folder, 'devices.json');
  const made = async () => { const relay = createRelay({ origin: ORIGIN, app, file: await openFile(path), webOrigins: [PAGE], enrol, invite, rules: { ...RULES, ...RULES_HERE, ...rules }, limits: { ...LIMITS, ...LIMITS_HERE, ...limits } }); return { relay, port: await relay.listen() }; };
  let now = await made();
  return { port: () => now.port, get relay() { return now.relay; }, path, async again() { await now.relay.close(); now = await made(); }, stop: async () => { await now.relay.close(); await rm(folder, { recursive: true }); } };
} };

let script;
export const cloud = { name: 'cloudflare', async start({ enrol = 'open', invite, rules = {}, limits = {} } = {}) {
  script ??= (await build({ entryPoints: [new URL('../cloudflare/worker.mjs', import.meta.url).pathname], bundle: true, format: 'esm', write: false, external: ['cloudflare:workers'] })).outputFiles[0].text;
  const folder = await mkdtemp(join(tmpdir(), 'relay-'));
  const made = async () => { const mf = new Miniflare({ ...convertV4MiniflareOptions({ name: 'relay', modules: true, script, compatibilityDate: '2026-12-01', port: 0, host: '127.0.0.1',
    durableObjects: { DEVICE: { className: 'DeviceHome', useSQLite: true }, CODE: { className: 'CodeHome', useSQLite: true }, COUNT: { className: 'CountHome', useSQLite: true } },
    bindings: { ORIGIN, APP_NAME: app.name, APP_CONSENT: app.consent.zh, APP_CONSENT_EN: app.consent.en, ENROL: enrol, WEB_ORIGINS: PAGE, ...(invite ? { INVITE: invite } : {}), TEST_RULES: JSON.stringify({ ...RULES_HERE, ...rules }), TEST_LIMITS: JSON.stringify({ ...LIMITS_HERE, ...limits }) } }), resourcePersistencePath: folder });
    return { mf, port: Number((await mf.ready).port) }; };
  let now = await made();
  return { port: () => now.port, get mf() { return now.mf; }, async again() { await now.mf.dispose(); now = await made(); }, stop: async () => { await now.mf.dispose(); await rm(folder, { recursive: true, force: true }); } };
} };

/** Asks as one from outside would: the public name in Host, the visitor's address where the way in puts it. */
export function asker(relay, { place = '203.0.113.7' } = {}) {
  return (url, { method = 'GET', headers = {}, body } = {}) => new Promise((done, fail) => {
    const at = new URL(url, ORIGIN), all = headers instanceof Headers ? Object.fromEntries(headers) : headers;
    if (at.origin !== ORIGIN) return fail(new Error(`asked elsewhere: ${at.origin}`));
    const req = http.request({ port: relay.port(), host: '127.0.0.1', path: at.pathname + at.search, method, headers: { host: at.host, 'x-forwarded-for': place, 'cf-connecting-ip': place, ...all, ...(body ? { 'content-length': Buffer.byteLength(String(body)) } : {}) } }, async (res) => {
      const parts = []; for await (const p of res) parts.push(p);
      const kept = new Headers(); for (const [k, v] of Object.entries(res.headers)) kept.set(k, String(v));
      done(new Response([204, 304].includes(res.statusCode) ? null : Buffer.concat(parts), { status: res.statusCode, headers: kept }));
    });
    req.on('error', fail); req.end(body ? String(body) : undefined);
  });
}

export function sockets(relay) {
  const lines = [];
  return Object.assign(class {
    constructor(url) {
      const at = new URL(url); if (at.origin.replace('wss', 'https') !== ORIGIN) throw new Error('called elsewhere');
      const ws = this.ws = new WebSocket(`ws://127.0.0.1:${relay.port()}${at.pathname}${at.search}`, { headers: { host: at.host, origin: PAGE, 'x-forwarded-for': '203.0.113.7', 'cf-connecting-ip': '203.0.113.7' } });
      lines.push(this);
      ws.on('open', () => this.onopen?.()); ws.on('error', () => this.onerror?.()); ws.on('close', () => this.onclose?.()); ws.on('message', (d) => this.onmessage?.({ data: String(d) }));
    }
    send(x) { this.ws.send(x); } close() { this.ws.close(); }
  }, { lines });
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, most = 5000) { const end = Date.now() + most; for (;;) { const got = await what(); if (got) return got; if (Date.now() > end) throw new Error(`never came: ${what}`); await wait(15); } }

/** A made-up app with two tools. */
export function madeUpApp({ name = 'one', tool } = {}) {
  const asked = [];
  return { asked, async dispatcher({ headers, body }) {
    const rpc = JSON.parse(body); asked.push({ rpc, headers });
    const ok = (result) => ({ status: 200, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }) });
    if (rpc.method === 'initialize') return ok({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name, version: '1' } });
    if (rpc.method === 'tools/list') return ok({ tools: [{ name: 'get_state', inputSchema: { type: 'object' } }] });
    if (rpc.method === 'tools/call') return tool ? tool(rpc, ok) : ok({ content: [{ type: 'text', text: `here is ${name}` }] });
    if (rpc.id === undefined) return { status: 202, type: 'application/json', body: '' };
    return { status: 200, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'no such method' } }) };
  } };
}

export async function device(relay, { name = 'one', tool, key = null, allow = () => true, ...more } = {}) {
  const made = madeUpApp({ name, tool }), Socket = sockets(relay), kept = { key }, states = [];
  const client = createRelayClient({ at: ORIGIN, key, name, keep: (k) => { kept.key = k; }, authorized: () => kept.agreed !== false, authorizeRequest: allow, dispatcher: made.dispatcher, WebSocketImpl: Socket, fetchImpl: asker(relay), documentImpl: null, windowImpl: null, onState: (s) => states.push(s), ...more });
  if (!key) await client.enrol();
  await client.on();
  await until(() => made.asked.some((a) => a.rpc.method === 'tools/list'));
  return { client, kept, app: made, Socket, states };
}

const b64 = (buffer) => Buffer.from(buffer).toString('base64url');
export const verifier = b64(Buffer.alloc(32, 7)), challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
export const CLAUDE = { client_id: 'claude', redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }, CHATGPT = { client_id: 'chatgpt', redirect_uri: 'https://chatgpt.com/connector_platform_oauth_redirect' };
export const query = (who, more = {}) => new URLSearchParams({ ...who, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'st&1', scope: 'mcp:tools offline_access', resource: `${ORIGIN}/mcp`, ...more });
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** One AI, from outside. */
export function ai(relay, who = CLAUDE, more) {
  const ask = asker(relay, more); let access, refresh, n = 0;
  const it = { ask, get access() { return access; }, get refresh() { return refresh; }, set access(v) { access = v; },
    type: (code, q = {}) => ask('/oauth/authorize', { method: 'POST', headers: FORM, body: query(who, { ...q, code }) }),
    token: (form) => ask('/oauth/token', { method: 'POST', headers: FORM, body: new URLSearchParams({ client_id: who.client_id, resource: `${ORIGIN}/mcp`, ...form }) }),
    /** What the login page does by itself: asks the phone, and looks what it said. */
    page: async (value, headers = {}) => { const got = await ask('/oauth/ask', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers }, body: JSON.stringify(value) }); return { status: got.status, ...(await got.json()) }; },
    ring: (q = {}) => it.page({ q: Object.fromEntries(query(who, q)) }),
    async login(code) {
      const led = await it.type(code); if (led.status !== 302) throw new Error(`login: ${led.status}`);
      return it.came(led.headers.get('location'));
    },
    async came(to) {
      const back = new URL(to), got = await it.token({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: who.redirect_uri, code_verifier: verifier });
      const said = await got.json(); if (got.status !== 200) throw new Error(`token: ${JSON.stringify(said)}`);
      access = said.access_token; refresh = said.refresh_token; it.said = said; it.back = back; return it;
    },
    async again(token = refresh) { const got = await it.token({ grant_type: 'refresh_token', refresh_token: token }), said = await got.json(); if (got.status === 200) { access = said.access_token; refresh = said.refresh_token; } return { status: got.status, said }; },
    async rpc(method, params = {}, headers = {}, id = ++n) { const got = await ask('/mcp', { method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }) }); const words = await got.text(); return { status: got.status, headers: got.headers, said: words ? JSON.parse(words) : null }; },
    async tool(name = 'get_state') { const { said } = await it.rpc('tools/call', { name, arguments: {} }); return { words: said.result?.content[0].text ?? said.error?.message, wrong: Boolean(said.result?.isError ?? said.error) }; } };
  return it;
}
export { readFile };
