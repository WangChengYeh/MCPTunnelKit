// The relay's one core. An AI in the cloud (Claude, ChatGPT, Codex…) works an app on somebody's own device: the device calls in and stays on the line
// (a WebSocket), the AI asks over https (/mcp), and this passes the one to the other. It knows nothing of what is asked.
//
// Everybody has the same address. The login code that a device shows says which device an AI may work.
//
// Two homes use this file and nothing else decides anything: cloudflare/worker.mjs (one Durable Object a device) and self/ (a program on
// somebody's own computer). Only Web standards here: Request, Response, crypto.subtle.
//
// Kept: digests of what was given out, never the thing itself. No code, key or token is logged. What an AI asks and an app answers is never kept,
// but for the app's own list of what it can do (SETUP).

import { hmac, typed } from './client/words.mjs';
export { hmac, typed };

export const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
const S = 1000, MINUTE = 60 * S, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const RULES = {
  codeLasts: 5 * MINUTE, codeLetters: 8,          // the login code: 40 bits, one use
  pairLasts: 10 * MINUTE, pairLetters: 12,        // the pairing code of a relay of one's own: 60 bits (its proof can be tried offline)
  grantLasts: MINUTE, accessLasts: HOUR, refreshLasts: 90 * DAY, grace: MINUTE,
  keyLasts: 90 * DAY,                             // a device's key that nobody used for so long
  answer: 25 * S, quiet: 75 * S, hello: 10 * S, again: 3 * S, setupTries: 12,
  together: 8, strangers: 4, logins: 40,          // questions at once; lines that have not said their key; AIs of one device
  asked: 1200, polled: 4800,                      // an hour, one login
  body: 64 << 10, frame: 4 << 20,
};
// How often from one place, and from everywhere, in an hour. A wrong code costs its own place, so a stranger cannot shut the owner out.
// Many people share one address of a phone company, and one person may have many of IPv6's: a wider place has five times as much.
export const LIMITS = { login: [20, 20000], pair: [20, 5000], enrol: [60, 5000], register: [60, 20000] }, WIDER = 5;

const text = new TextEncoder(), b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const secret = (bytes = 32) => b64(crypto.getRandomValues(new Uint8Array(bytes)));
export const digest = async (value) => b64(await crypto.subtle.digest('SHA-256', text.encode(String(value))));
export function newCode(letters) {
  let code = '';
  while (code.length < letters) for (const byte of crypto.getRandomValues(new Uint8Array(32))) if (byte < 248 && code.length < letters) code += LETTERS[byte % 31];
  return code;
}
/** The line may have gone a moment ago: nobody waits for this. */
const tell = (line, value) => { try { line?.send(value); } catch { /* it is gone */ } };
const hangUp = (line) => { try { line?.close(); } catch { /* it is gone */ } };
/** Both are digests, so how long this takes tells nothing of the secret. */
const same = (made, kept) => typeof made === 'string' && typeof kept === 'string' && made.length === kept.length && made === kept;
export const ID = /^[\w-]{22}$/;
/** '<device>.<secret>': whatever is given out says itself whose it is. */
export function split(value) {
  const [id, rest, more] = String(value ?? '').split('.');
  return more === undefined && ID.test(id) && /^[\w-]{43}$/.test(rest ?? '') ? { id, secret: rest } : null;
}

// ---- which AI ----
// Who may be led back to after the login. Nothing here is ever fetched.
const WEB = [
  { name: 'Claude', id: 'claude', ids: /^https:\/\/claude\.(ai|com)\/[\w./-]+$/, back: /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/ },
  { name: 'ChatGPT', id: 'chatgpt', ids: /^https:\/\/chatgpt\.com\/oauth\/[\w./-]+$/, back: /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]{1,128})$/ },
  { name: 'Cursor', id: 'cursor', ids: /^(?!)$/, back: /^cursor:\/\/anysphere\.cursor-mcp\/oauth\/callback$/ },
];
// A program on the person's own computer (RFC 8252): it says itself what it is called, and the page says so.
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:[1-9]\d{0,4})?(\/(?!.*\.\.)[\w./-]{0,200})?$/;
const local = (uri) => LOCAL.test(uri) && Number(uri.match(/:(\d+)(\/|$)/)?.[1] ?? 80) <= 65535;
const LOCALS = [['codex', 'Codex', /codex/i], ['claude-code', 'Claude Code', /claude[ -]code/i], ['gemini', 'Gemini CLI', /gemini/i], ['vscode', 'VS Code', /visual studio code|vs ?code|vscode\.dev/i], ['cursor', 'Cursor', /cursor/i], ['program', '這台電腦上的程式', /(?:)/]];
export function whoIs(client, uri) {
  const web = WEB.find((w) => w.back.test(uri) && (client === w.id || w.ids.test(client)));
  if (web) return { name: web.name, local: false };
  // What a program says it is: a name this gave it, or the address of its own description (CIMD), which is not fetched. Neither is proof.
  const own = local(uri) && (/^https:\/\/[\w.-]+\/[\w./-]{1,200}$/.test(client) ? LOCALS.find(([, , says]) => says.test(client)) : LOCALS.find(([id]) => client === `local-${id}`));
  return own ? { name: own[1], local: true } : null;
}
function registered(asked) {
  const uris = asked?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 20 || !uris.every((u) => typeof u === 'string')) return null;
  const web = WEB.find((w) => uris.every((u) => w.back.test(u)));
  if (web) return { client_id: web.id, client_name: web.name, redirect_uris: uris };
  const own = uris.filter(local);
  if (!own.length) return null;
  const [id, name] = LOCALS.find(([, , says]) => says.test(String(asked.client_name ?? '')));
  return { client_id: `local-${id}`, client_name: name, redirect_uris: own };
}

// ---- what an AI asks as it is set up, in MCP's older way and its newer one ----
const NEWER = '2026-07-28', OLDER = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SETUP = {
  initialize: [{}, { protocolVersion: OLDER[0], capabilities: {}, clientInfo: { name: 'relay', version: '1' } }],
  'tools/list': [{ 'mcp-protocol-version': OLDER[0] }, {}],
  'server/discover': [{ 'mcp-protocol-version': NEWER, 'mcp-method': 'server/discover' }, { _meta: { 'io.modelcontextprotocol/protocolVersion': NEWER, 'io.modelcontextprotocol/clientCapabilities': {} } }],
};
/** What an AI hears, in both languages: it tells the person in theirs. */
export const WORDS = {
  away: 'App 現在連不到。請使用者打開 App，留在畫面上，再試一次。 The app cannot be reached now. Ask the person to open it and keep it on the screen, then try again.',
  late: 'App 收到了，但 25 秒內沒有回答。事情可能已經做了，先看現在的狀態，不要馬上重做。 The app got this but did not answer within 25 seconds. It may be done already: look at the state first, do not do it again at once.',
  lost: 'App 收到後斷線了。事情可能已經做了，等它連回來，先看現在的狀態。 The app got this and then went off the line. It may be done already: wait till it is back and look at the state first.',
  busy: 'App 還在做前面幾件事。等幾秒再試一次。 The app is still busy with what was asked before. Try again in a few seconds.',
  loading: 'App 正在載入。等 5 到 20 秒，再試一次。 The app is loading. Try again in 5 to 20 seconds.',
  often: '一小時內問太多次了，等一下再試。 Too many questions within the hour. Try again later.',
};

/** One device: its key, the AIs that may work it, and its line. Its home keeps one a device and gives it: kept (what save() was last given, or
 *  null), save(kept), publish(digest, until) → false when that code is taken; forgotten() once all is to go. */
export class Device {
  constructor({ id, kept, save, publish, forgotten = () => {}, url, rules = RULES, now = Date.now }) {
    Object.assign(this, { id, save, publish, forgotten, url, rules, now });
    this.kept = kept ?? { key: null, name: '', used: 0, login: null, grants: [], logins: [], setup: {} };
    this.line = null; this.waiting = new Map(); this.counted = new Map(); this.learning = 0;
  }

  // ---- the device ----
  /** A new key. Whoever was let in by the old one is out. */
  async start(name = '') {
    const made = secret(), key = await digest(made);
    Object.assign(this.kept, { ...(this.kept.key ? { next: key } : { key }), name: String(name).slice(0, 60) || this.kept.name, used: this.now(), login: null, grants: [], logins: [], setup: {} });
    this.left('away');
    await this.save(this.kept);
    return `${this.id}.${made}`;
  }

  /** A key that was just made is good beside the one before, till the device says it has it or uses it: its line may have broken on the way. */
  async knows(made) {
    const key = await digest(made);
    if (!this.kept.key || this.kept.used + this.rules.keyLasts <= this.now()) return false;
    if (same(key, this.kept.next)) { await this.has(); return true; }
    return same(key, this.kept.key);
  }

  async has() { if (this.kept.next) { this.kept.key = this.kept.next; this.kept.next = null; await this.save(this.kept); } }

  state() { return { now: this.now(), url: this.url, ais: this.ais(), ping: true, drop: true }; }

  ais() { return [...new Set(this.kept.logins.filter((g) => g.until > this.now()).map((g) => g.name))].sort(); }

  /** line: { send(object), close() }. again: it was here before its home fell asleep, so nothing is said to it. */
  async join(line, again = false) {
    const before = this.line;
    this.line = line;
    if (before && before !== line) { this.left('lost'); tell(before, { refused: 'moved' }); hangUp(before); }
    if (again) return;
    tell(line, { state: this.state() });
    if (this.now() - this.kept.used > HOUR) { this.kept.used = this.now(); await this.save(this.kept); }
    this.learn(line, ++this.learning).catch(() => {});
  }

  gone(line) { if (this.line === line) { this.line = null; this.left('lost'); } }

  left(why) { for (const answer of this.waiting.values()) answer({ why }); this.waiting.clear(); }

  /** What the device says: an answer { id, status, type, body }, or a wish of its owner { do }. */
  async said(line, value) {
    if (!line || line !== this.line || !value || typeof value !== 'object') return;
    if ('id' in value) { const answer = this.waiting.get(value.id); this.waiting.delete(value.id); return answer?.(value); }
    if (value.do === 'state') return tell(line, { state: this.state() });
    if (value.do === 'has-key') return this.has();
    if (value.do === 'code') {
      if (this.often('owner', 'code', 60)) return tell(line, { error: 'too many' });
      let code, made; const until = this.now() + this.rules.codeLasts;
      do { code = newCode(this.rules.codeLetters); made = await digest(code); } while (!await this.publish(made, until));
      this.kept.login = { code: made, until };
      await this.save(this.kept);
      return tell(line, { code, lasts: this.rules.codeLasts / S });
    }
    if (value.do === 'new-key') {
      const key = await this.start();
      tell(line, { key, state: this.state() });
      this.learn(line, ++this.learning).catch(() => {}); // not waited for: its answers come on this same line
      return;
    }
    if (value.do === 'drop') {
      await this.drop(value.ai);
      return tell(line, { state: this.state(), done: 'drop' });
    }
    if (value.do === 'forget') { await this.forget(); }
  }

  async drop(ai) { for (const which of ['logins', 'grants']) this.kept[which] = this.kept[which].filter((g) => g.name !== ai); await this.save(this.kept); tell(this.line, { state: this.state() }); }

  /** The owner wants nothing of this device kept. */
  async forget() {
    const line = this.line;
    this.kept = { key: null, name: '', used: 0, login: null, grants: [], logins: [], setup: {} };
    this.left('away'); this.line = null;
    await this.forgotten();
    tell(line, { refused: 'key', forgotten: true }); hangUp(line);
  }

  /** What an AI asks as it is set up is asked of the app each time it is here: an AI may log in while the app is away, and the app may be a newer one. */
  async learn(line, turn) {
    const left = Object.keys(SETUP);
    for (let i = 0; left.length && i < this.rules.setupTries; i++) {
      if (i) await new Promise((r) => setTimeout(r, this.rules.again));
      for (const what of [...left]) {
        if (this.line !== line || turn !== this.learning) return;
        const [headers, params] = SETUP[what];
        const got = await this.ask({ method: 'POST', path: '/mcp', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: what, params }) });
        if (this.line !== line || turn !== this.learning) return;
        if (got.status !== 200 || !await this.remember(what, got.body)) break;
        left.splice(left.indexOf(what), 1);
      }
    }
  }

  /** The app's own word on what it can do, and only that: never a refusal. */
  async remember(what, body) {
    if (typeof body !== 'string' || body.length > 1 << 20) return false;
    let said; try { said = JSON.parse(body); } catch { return false; }
    if (said?.error?.code === -32601) return true; // it has no such thing, and need not be asked again
    if (!(said?.result instanceof Object)) return false;
    if (this.kept.setup[what] !== body) { this.kept.setup[what] = body; await this.save(this.kept); }
    return true;
  }

  /** The device's answer, or { why }. */
  ask(request) {
    const line = this.line;
    if (!line) return Promise.resolve({ why: 'away' });
    if (this.waiting.size >= this.rules.together) return Promise.resolve({ why: 'busy' });
    const id = secret(9);
    return new Promise((done) => {
      const timer = setTimeout(() => { this.waiting.delete(id); done({ why: 'late' }); }, this.rules.answer);
      this.waiting.set(id, (value) => { clearTimeout(timer); done(value); });
      try { line.send({ id, ...request, expiresAt: this.now() + this.rules.answer }); }
      catch { clearTimeout(timer); this.waiting.delete(id); done({ why: 'away' }); }
    });
  }

  // ---- the AI ----
  /** The right login code was typed: a code for the way back, once. */
  async grant(code, q, name) {
    const made = secret(), digested = await digest(made), login = this.kept.login, now = this.now(); // from here to save() nothing is waited for
    if (!login || !same(code, login.code) || login.until < now) return null;
    this.kept.login = null;
    this.kept.grants = [...this.kept.grants.filter((g) => g.until > now), { code: digested, name, client: q.client_id, uri: q.redirect_uri, challenge: q.code_challenge, scope: q.scope, until: now + this.rules.grantLasts }];
    await this.save(this.kept);
    return `${this.id}.${made}`;
  }

  /** [status, answer] of the token endpoint. made: the secret half of the code or the refresh token.
   *  An AI may renew several times at once: each answer is good for itself. A refresh token that was used is good again for a minute, as its answer may
   *  have been lost; later somebody has a copy, and that login is over. */
  async tokens(form, made) {
    const access = secret(), refresh = secret(), now = this.now(), no = (error) => [400, { error }];
    const [asked, proof, a, r] = await Promise.all([made, form.code_verifier ?? '', access, refresh].map(digest)); // from here to save() nothing is waited for
    const good = (login) => {
      login.until = now + this.rules.refreshLasts;
      login.access = [...(login.access ?? []).filter((t) => t.until > now), { t: a, until: now + this.rules.accessLasts }].slice(-12);
      login.refresh = [...(login.refresh ?? []).filter((t) => t !== spare(login)), { t: r, used: 0 }];
      return [200, { access_token: `${this.id}.${access}`, token_type: 'Bearer', expires_in: this.rules.accessLasts / S, refresh_token: `${this.id}.${refresh}`, scope: login.scope }];
    };
    const spare = (login) => (login.refresh.length < 24 ? null : login.refresh.find((t) => t.used && now - t.used > this.rules.grace) ?? login.refresh[0]);
    this.kept.logins = this.kept.logins.filter((g) => g.until > now);
    if (form.grant_type === 'authorization_code') {
      const grant = this.kept.grants.find((g) => same(asked, g.code));
      if (!grant) return no('invalid_grant'); // and nothing is written for a stranger
      this.kept.grants = this.kept.grants.filter((g) => g !== grant); // once, right or wrong
      let said = no('invalid_grant');
      if (grant.until >= now && grant.client === form.client_id && grant.uri === form.redirect_uri && same(proof, grant.challenge)) {
        const login = { name: grant.name, client: grant.client, scope: grant.scope };
        said = good(login); this.kept.logins = [...this.kept.logins, login].slice(-this.rules.logins);
      }
      await this.save(this.kept);
      if (said[0] === 200) tell(this.line, { state: this.state() }); // the device hears of it at once
      return said;
    }
    const login = this.kept.logins.find((g) => g.client === form.client_id && g.refresh.some((t) => same(asked, t.t))), token = login?.refresh.find((t) => same(asked, t.t));
    if (!login) return no('invalid_grant');
    const late = token.used && now - token.used >= this.rules.grace;
    if (late) this.kept.logins = this.kept.logins.filter((g) => g !== login); else token.used ||= now;
    const said = late ? no('invalid_grant') : good(login);
    await this.save(this.kept);
    return said;
  }

  often(who, kind, most) {
    const hour = Math.floor(this.now() / HOUR), name = `${who} ${kind}`, at = this.counted.get(name);
    if (at?.hour !== hour) { this.counted.set(name, { hour, n: 1 }); return false; }
    return ++at.n > most;
  }

  /** { status, type, body, headers } for one MCP request, or null: this token is no good. */
  async mcp(token, headers, body) {
    const made = await digest(token), login = this.kept.logins.find((g) => g.until > this.now() && g.access.some((t) => same(made, t.t) && t.until > this.now()));
    if (!login) return null;
    let asked; try { asked = JSON.parse(body); } catch { asked = null; }
    const what = asked?.method, number = asked?.id;
    const rpc = (status, value, more) => ({ status, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: number ?? null, ...value }), headers: more });
    const polls = what === 'events/poll'; // asked every few seconds, so it is counted by itself
    if (this.often(login.name, polls, polls ? this.rules.polled : this.rules.asked)) return rpc(429, { error: { code: -32000, message: WORDS.often } }, { 'retry-after': '60' });
    const got = await this.ask({ method: 'POST', path: '/mcp', headers, body });
    if (!this.kept.logins.includes(login)) return null; // let go of while the device answered; a token that ended meanwhile is no reason to have it done twice
    const loading = got.status === 503 && !/"jsonrpc"/.test(got.body ?? ''), setup = Object.hasOwn(SETUP, what ?? '') ? what : null;
    if (Number.isInteger(got.status) && got.status >= 200 && got.status < 600 && typeof got.body === 'string' && !loading) {
      if (setup && got.status === 200 && !asked.params?.cursor) await this.remember(setup, got.body);
      return { status: got.status, type: /^[\w./+-]+(; ?charset=[\w-]+)?$/.test(got.type) ? got.type : 'application/json', body: got.body };
    }
    if (number === undefined || number === null) return { status: 202, type: 'application/json', body: '' };
    if (setup && this.kept.setup[setup] && !asked.params?.cursor) { // the app's own last words, while it is away
      try {
        const kept = { ...JSON.parse(this.kept.setup[setup]), id: number }, wants = asked.params?.protocolVersion;
        if (setup === 'initialize' && OLDER.includes(wants)) kept.result.protocolVersion = wants;
        return { status: 200, type: 'application/json', body: JSON.stringify(kept) };
      } catch { /* not what was hoped for */ }
    }
    const why = WORDS[loading ? 'loading' : got.why] ?? WORDS.away;
    if (what === 'tools/call') return rpc(200, { result: { ...((headers['mcp-protocol-version'] ?? '') >= '2026' ? { resultType: 'complete' } : {}), content: [{ type: 'text', text: why }], isError: true } });
    return rpc(503, { error: { code: -32000, message: why } }, { 'retry-after': '10' });
  }
}

// ---- what is asked over https ----
/** home: { origin: 'https://…', host: where a Request cannot carry it (a browser's drops Host), app: { name, consent: words or { zh, en } }, enrol: 'open' | 'closed' | 'pair', invite, webOrigins: [], place: who asks ('' when it cannot be told),
 *          device(id) → a Device (or a stub of one), take(digest) → the id that code was given to, once; often(kind, place) → true when it is too often;
 *          line(id, hello) → the Response that takes the device's WebSocket; pairing: Pairing (enrol 'pair') } */
export async function handle(request, home) {
  const url = new URL(request.url), path = url.pathname, method = request.method, origin = home.origin, resource = `${origin}/mcp`, en = english(request.headers.get('accept-language'));
  const from = request.headers.get('origin'), page = home.webOrigins?.includes(from) ? { 'access-control-allow-origin': from, vary: 'Origin' } : {};
  const answer = (status, body = '', type = 'application/json; charset=utf-8', headers = {}) => new Response(method === 'HEAD' || status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), {
    status, headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...page, ...headers } });
  const only = (allow) => answer(405, { error: allow }, undefined, { allow });
  if ((home.host ?? request.headers.get('host'))?.toLowerCase() !== new URL(origin).host) return answer(404, { error: 'not found' });

  if (path === '/healthz') return answer(200, { ok: true });
  if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') return method !== 'GET' ? only('GET') : answer(200, { resource, authorization_servers: [origin], scopes_supported: [SCOPES[0]], bearer_methods_supported: ['header'], resource_name: home.app.name });
  if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration') return method !== 'GET' ? only('GET') : answer(200, {
    issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/oauth/token`, registration_endpoint: `${origin}/oauth/register`, response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true, scopes_supported: SCOPES });

  if (path === '/api/remote/phone' || path === '/api/remote/web') {
    if (method === 'OPTIONS' && path.endsWith('web') && page.vary) return preflight(answer);
    const web = path.endsWith('web'), wants = request.headers.get('upgrade')?.toLowerCase() === 'websocket';
    if (web && !page.vary) return answer(403, { error: 'not from here' });
    if (method !== 'GET') return only('GET');
    if (!wants) return web ? answer(200, { web: true }) : answer(400, { error: 'a device calls here' });
    if (web) return ID.test(url.searchParams.get('device') ?? '') ? home.line(url.searchParams.get('device'), true) : answer(400, { error: 'which device' }); // its key is the line's first word
    const key = from ? null : split(bearer(request));
    return key && await home.device(key.id).knows(key.secret) ? home.line(key.id, false) : answer(401, { error: 'not paired' });
  }

  const posts = { '/mcp': RULES.body, '/oauth/authorize': 16 << 10, '/oauth/token': 16 << 10, '/oauth/register': 16 << 10, '/api/remote/enrol': 1 << 10, '/api/remote/pair': 1 << 10, '/api/remote/pair/hello': 1 << 10 };
  if (!Object.hasOwn(posts, path)) return answer(404, { error: 'not found' });
  if (path === '/oauth/authorize' && method === 'GET') return login(Object.fromEntries(url.searchParams), home, resource, answer, en);
  if (method === 'OPTIONS' && path.startsWith('/api/remote/') && page.vary) return preflight(answer);
  if (method !== 'POST') return only('POST');
  const body = await read(request, posts[path]);
  if (body === null) return answer(413, { error: 'too big' });

  if (path === '/mcp') {
    const token = split(bearer(request)), headers = {};
    for (const name of ['mcp-protocol-version', 'mcp-method', 'mcp-name', 'content-type', 'accept']) if (request.headers.has(name)) headers[name] = request.headers.get(name); // never who is logged in
    const got = token && await home.device(token.id).mcp(token.secret, headers, body);
    return got ? answer(got.status, got.body, got.type, got.headers) : answer(401, { error: 'invalid_token' }, undefined, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPES[0]}"` });
  }
  if (path === '/oauth/register') {
    const made = await home.often('register', home.place) ? undefined : registered(json(body));
    return made ? answer(201, { ...made, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) : made === undefined ? answer(429, { error: 'too many' }) : answer(400, { error: 'invalid_redirect_uri' });
  }
  if (path === '/oauth/token') {
    const form = Object.fromEntries(new URLSearchParams(body)), kind = form.grant_type;
    if ((form.resource ?? resource).replace(/\/$/, '') !== resource) return answer(400, { error: 'invalid_target' });
    if (kind !== 'authorization_code' && kind !== 'refresh_token') return answer(400, { error: 'unsupported_grant_type' });
    const made = split(kind === 'refresh_token' ? form.refresh_token : form.code);
    return answer(...(made ? await home.device(made.id).tokens(form, made.secret) : [400, { error: 'invalid_grant' }]));
  }
  if (path === '/oauth/authorize') {
    const q = Object.fromEntries(new URLSearchParams(body)), { who, error } = wrong(q, resource);
    if (!who || error) return login(q, home, resource, answer, en);
    if (await home.often('login', home.place)) return login(q, home, resource, answer, en, 'often');
    const code = await digest(typed(q.code)), id = await home.take(code);
    const grant = id && await home.device(id).grant(code, { ...q, scope: SCOPES.filter((s) => (q.scope ?? '').split(' ').includes(s)).join(' ') || SCOPES[0] }, who.name);
    return grant ? lead(q, { code: grant }, origin, answer) : login(q, home, resource, answer, en, 'code');
  }

  // ---- a device that has no key yet ----
  if (from && !page.vary) return answer(403, { error: 'not from here' });
  const asked = json(body) ?? {};
  if (path === '/api/remote/enrol') { // a relay for everybody: any copy of the app gets a key of its own, and nobody's else
    if (home.enrol !== 'open' && !(home.enrol === 'closed' && home.invite && same(await digest(asked.invite ?? ''), await digest(home.invite)))) return answer(403, { error: 'closed' });
    if (await home.often('enrol', home.place)) return answer(429, { error: 'too many' });
    return answer(200, { key: await home.device(secret(16)).start(asked.name), url: resource });
  }
  if (home.enrol !== 'pair') return answer(404, { error: 'not found' });
  if (!home.pairing.open()) return answer(409, { error: 'no code' });
  if (await home.often('pair', home.place)) return answer(429, { error: 'too many' });
  if (path.endsWith('/hello')) { const said = await home.pairing.hello(asked.nonce); return said ? answer(200, said) : answer(409, { error: 'no code' }); }
  return await home.pairing.proven(asked) ? answer(200, { key: await home.device(secret(16)).start(asked.name), url: resource }) : answer(403, { error: 'wrong code' });
}

/** Somebody's own relay lets a device in by a code shown on that computer. The code itself never goes over the line: each end shows the other that it
 *  knows it, the relay first, so an address that was mistyped or made up by a stranger learns nothing and is not trusted. */
export class Pairing {
  constructor({ origin, rules = RULES, now = Date.now }) { Object.assign(this, { origin, rules, now, made: null, asked: new Map() }); }
  start() { const code = newCode(this.rules.pairLetters); this.made = { code, until: this.now() + this.rules.pairLasts }; this.asked.clear(); return code; }
  stop() { this.made = null; this.asked.clear(); }
  open() { if (this.made && this.made.until < this.now()) this.stop(); return this.made; }
  async hello(theirs) {
    const made = this.open();
    if (!made || !/^[\w-]{43}$/.test(theirs ?? '')) return null;
    const nonce = secret();
    this.asked.set(nonce, theirs);
    if (this.asked.size > 32) this.asked.delete(this.asked.keys().next().value);
    return { nonce, proof: await hmac(made.code, `relay\n${this.origin}\n${theirs}\n${nonce}`) };
  }
  async proven({ nonce, proof }) {
    const made = this.open(), theirs = this.asked.get(nonce);
    this.asked.delete(nonce);
    if (!made || !theirs || !same(await digest(proof), await digest(await hmac(made.code, `device\n${this.origin}\n${theirs}\n${nonce}`)))) return false;
    if (made !== this.made) return false; // somebody else was quicker
    this.stop();
    return true;
  }
}

/** How often in this hour, for a home that keeps it in memory. place '' (cannot be told): only the count of all holds. */
export class Counts {
  constructor(limits = LIMITS, now = Date.now) { Object.assign(this, { limits, now, hour: 0, n: new Map() }); }
  often(kind, place) {
    const hour = Math.floor(this.now() / HOUR), [each, all] = this.limits[kind];
    if (hour !== this.hour) { this.hour = hour; this.n.clear(); }
    const all_ = [...placesOf(place).map((p, i) => [`${kind} ${p}`, i ? each * WIDER : each]), [kind, all]];
    if (all_.some(([name, most]) => (this.n.get(name) ?? 0) >= most)) return true; // what is refused does not count for the others
    for (const [name] of all_) this.n.set(name, (this.n.get(name) ?? 0) + 1);
    return false;
  }
}
/** A place, and the wider one it is in: one customer of IPv6 may have a /48. */
export const placesOf = (place) => (!place ? [] : place.includes(':') ? [place, place.split(':').slice(0, 3).join(':')] : [place]);
/** One IPv6 device has a whole /64. */
export function placeOf(ip) {
  if (!ip?.includes(':')) return ip ?? '';
  const four = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (four) return four[1];
  const [head, tail] = ip.split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  return [...a, ...Array(tail === undefined ? 0 : 8 - a.length - b.length).fill('0'), ...b].slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':');
}

const SCOPES = ['mcp:tools', 'offline_access'];
const json = (body) => { try { const value = JSON.parse(body); return value && typeof value === 'object' ? value : null; } catch { return null; } };
const bearer = (request) => /^bearer +(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
const preflight = (answer) => answer(204, '', undefined, { 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, ngrok-skip-browser-warning', 'access-control-max-age': '600' });
async function read(request, most) {
  if (Number(request.headers.get('content-length') ?? 0) > most) return null;
  const parts = []; let size = 0;
  for (const reader = request.body?.getReader(); reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > most) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}

// ---- the login page ----
const safe = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** What is wrong with a login somebody was sent to. Where it leads back to is looked at first: a wrong one is never led to. */
function wrong(q, resource) {
  const who = whoIs(q.client_id ?? '', q.redirect_uri ?? '');
  if (!who) return {};
  if (q.response_type !== 'code') return { who, error: 'unsupported_response_type' };
  if (q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge ?? '')) return { who, error: 'invalid_request' };
  if ((q.resource ?? resource).replace(/\/$/, '') !== resource) return { who, error: 'invalid_target' };
  return { who };
}
function lead(q, more, iss, answer) {
  const back = new URLSearchParams({ ...more, ...(q.state ? { state: q.state } : {}), iss }); // who this is: RFC 9207
  return answer(302, '', 'text/plain', { location: `${q.redirect_uri}${q.redirect_uri.includes('?') ? '&' : '?'}${back}` });
}
const STYLE = 'body{font:17px/1.7 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;max-width:26rem;margin:8vh auto;padding:0 1.2rem;color:#24302c;background:#f6f8f4}h1{font-size:1.4rem}input,button{font:inherit;box-sizing:border-box;width:100%;padding:.8rem;border-radius:12px;border:1px solid #b9c8bd}input[name=code]{font-size:1.5rem;letter-spacing:.2em;text-align:center;text-transform:uppercase}button{margin-top:1rem;background:#1f5c47;color:#fff;border:0}.wrong{color:#a12c2c}';
/** A page's language by the browser's own list: Chinese or English, whichever stands first there. */
export function english(accept) {
  const said = String(accept ?? '').split(',').map((x, i) => { const [tag, q] = x.trim().toLowerCase().split(/;\s*q=/); return { tag, at: i, q: q === undefined ? 1 : Number(q) || 0 }; }).filter((x) => x.tag && x.tag !== '*' && x.q > 0).sort((a, b) => b.q - a.q || a.at - b.at);
  return said.length > 0 && !(said.find((x) => /^(zh|en)\b/.test(x.tag))?.tag.startsWith('zh'));
}
const PAGE = {
  zh: { not: ['不能登入', '這個 AI 程式，或它要回去的網址，不在可以登入的名單上。'], title: (ai, app) => `讓 ${ai} 操作你的 ${app}？`,
    own: (ai) => `<b>請確認你剛在這台電腦啟動 ${ai} 登入。</b>名字是那個程式自己說的，這裡沒辦法驗證。別人傳來的連結，請關掉這一頁。`,
    may: (ai, told) => `同意後，${ai} 可以操作這個 App。${told}資料由那家 AI 公司照它自己的規定處理，隨時可以在 App 關掉。`, back: '登入後會回到：',
    how: '在 App 的 MCP 連線設定按「登入碼」，把看到的字輸入這裡。看不到「登入碼」，就是 App 還沒連上這個網址。', code: '登入碼', yes: (ai) => `同意，讓 ${ai} 操作`,
    care: '<b>登入碼只給你自己開始的登入。</b>不是你要登入的，或有人叫你把登入碼給他，關掉這一頁就好。',
    wrong: { often: '試太多次了，一小時後再試。', code: '登入碼不對，或過期了。在 App 裡再按一次「登入碼」，用新的。' } },
  en: { not: ['Cannot sign in', 'This AI program, or the address it wants to go back to, is not on the list of those that may sign in.'], title: (ai, app) => `Let ${ai} operate your ${app}?`,
    own: (ai) => `<b>Make sure that you have just started a sign-in from ${ai} on this computer.</b> The name is what the program says of itself and cannot be checked here. If somebody sent you this link, close this page.`,
    may: (ai, told) => `If you agree, ${ai} can operate this app. ${told} The company behind the AI handles the data by its own rules. You can turn this off in the app at any time.`, back: 'After signing in you go back to: ',
    how: 'In the app’s MCP connection settings, tap “Sign-in code” and type what you see here. If there is no “Sign-in code”, the app is not connected to this address yet.', code: 'Sign-in code', yes: (ai) => `Agree and let ${ai} operate it`,
    care: '<b>The code is only for a sign-in that you started yourself.</b> If you did not start this, or somebody asks you for the code, just close this page.',
    wrong: { often: 'Too many tries. Try again in an hour.', code: 'The code is wrong or has expired. Tap “Sign-in code” in the app again and use the new one.' } },
};
function login(q, home, resource, answer, en, complaint = '') {
  const { who, error } = wrong(q, resource), app = safe(home.app.name), say = en ? PAGE.en : PAGE.zh, told = typeof home.app.consent === 'string' ? home.app.consent : home.app.consent[en ? 'en' : 'zh'];
  const page = (status, title, body, to = '') => answer(status, `<!doctype html><html lang="${en ? 'en' : 'zh-Hant'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style><h1>${title}</h1>${body}</html>`, 'text/html; charset=utf-8',
    { 'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${to}; frame-ancestors 'none'; base-uri 'none'`, 'x-frame-options': 'DENY' });
  if (!who) return page(400, say.not[0], `<p>${say.not[1]}</p>`);
  if (error) return lead(q, { error }, home.origin, answer);
  const back = new URL(q.redirect_uri), to = /^https?:$/.test(back.protocol) ? back.origin : back.protocol;
  const keep = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope'].filter((k) => k in q).map((k) => `<input type="hidden" name="${k}" value="${safe(q[k])}">`).join('');
  const own = who.local ? `<p>${say.own(safe(who.name))}</p>` : '';
  return page(complaint ? 403 : 200, say.title(safe(who.name), app), `${own}<p>${say.may(safe(who.name), safe(told))}</p><p>${say.back}<b>${safe(back.host)}</b></p><p>${say.how}</p>${complaint ? `<p class="wrong" role="alert">${say.wrong[complaint]}</p>` : ''}
<form method="post" action="${safe(home.origin)}/oauth/authorize">${keep}<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="12" required autofocus aria-label="${say.code}"><button>${say.yes(safe(who.name))}</button></form><p>${say.care}</p>`, to);
}
