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

import { addToClaude, hmac, typed } from './client/words.mjs';
export { addToClaude, hmac, typed };

export const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // none that look alike
const S = 1000, MINUTE = 60 * S, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const RULES = {
  codeLasts: 5 * MINUTE, codeLetters: 8,          // the login code: 40 bits, one use
  pairLasts: 10 * MINUTE, pairLetters: 12,        // the pairing code of a relay of one's own: 60 bits (its proof can be tried offline)
  grantLasts: MINUTE, accessLasts: HOUR, refreshLasts: 90 * DAY, grace: MINUTE,
  keyLasts: 90 * DAY,                             // a device's key that nobody used for so long
  askLasts: 5 * MINUTE, askFetch: 2 * MINUTE,     // a login that waits for a tap; once allowed, its page has at least so long to come for it
  askAgain: MINUTE, askRest: 10 * MINUTE, askHold: 15 * S, asks: 3, // its page may come again; nobody is asked after "not me"; one look of the page; at once
  answer: 25 * S, quiet: 75 * S, hello: 10 * S, again: 3 * S, setupTries: 12,
  together: 8, strangers: 4, logins: 40,          // questions at once; lines that have not said their key; AIs of one device
  asked: 1200, polled: 4800,                      // an hour, one login
  body: 64 << 10, frame: 4 << 20,
};
// How often from one place, and from everywhere, in an hour. A wrong code costs its own place, so a stranger cannot shut the owner out.
// Many people share one address of a phone company, and one person may have many of IPv6's: a wider place has five times as much.
export const LIMITS = { login: [20, 20000], ask: [20, 60], pair: [20, 5000], enrol: [60, 5000], register: [60, 20000] }, WIDER = 5;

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
 *  null), save(kept), publish(digest, until) → false when that code is taken; forgotten() once all is to go; asks: the relay's Asks, where it has them. */
export class Device {
  constructor({ id, kept, save, publish, forgotten = () => {}, asks = null, url, rules = RULES, now = Date.now }) {
    Object.assign(this, { id, save, publish, forgotten, asks, url, rules, now });
    this.kept = kept ?? { key: null, name: '', used: 0, login: null, grants: [], logins: [], setup: {} };
    this.line = null; this.waiting = new Map(); this.counted = new Map(); this.learning = 0; this.askable = false; // the app on the line said that it can ask its person
  }

  // ---- the device ----
  /** A new key. Whoever was let in by the old one is out. */
  async start(name = '') {
    const made = secret(), key = await digest(made);
    Object.assign(this.kept, { ...(this.kept.key ? { next: key } : { key }), name: String(name).slice(0, 60) || this.kept.name, used: this.now(), login: null, grants: [], logins: [], setup: {} });
    this.left('away'); this.asks?.undo(this.id);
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

  state() { return { now: this.now(), url: this.url, ais: this.ais(), ping: true, drop: true, ...(this.asks ? { asks: true } : {}) }; }

  ais() { return [...new Set(this.kept.logins.filter((g) => g.until > this.now()).map((g) => g.name))].sort(); }

  /** line: { send(object), close() }. again: it was here before its home fell asleep, so nothing is said to it. */
  async join(line, again = false) {
    const before = this.line;
    this.line = line; this.askable = false;
    if (before && before !== line) { this.left('lost'); tell(before, { refused: 'moved' }); hangUp(before); }
    if (again) return;
    tell(line, { state: this.state() });
    if (this.now() - this.kept.used > HOUR) { this.kept.used = this.now(); await this.save(this.kept); }
    this.learn(line, ++this.learning).catch(() => {});
  }

  gone(line) { if (this.line === line) { this.line = null; this.askable = false; this.left('lost'); } }

  left(why) { for (const answer of this.waiting.values()) answer({ why }); this.waiting.clear(); }

  /** What the device says: an answer { id, status, type, body }, or a wish of its owner { do }. */
  async said(line, value) {
    if (!line || line !== this.line || !value || typeof value !== 'object') return;
    if (typeof value.do !== 'string' && 'id' in value) { const answer = this.waiting.get(value.id); this.waiting.delete(value.id); return answer?.(value); }
    if (value.do === 'state') return tell(line, { state: this.state() });
    if (value.do === 'has-key') return this.has();
    if (value.do === 'asks' && this.asks) {
      this.askable = true;
      for (const ask of this.asks.open()) tell(line, { ask });
      if (!this.kept.asks) { this.kept.asks = true; await this.save(this.kept); } // from now on a login page may wait for it, even while the app is away
      return;
    }
    if ((value.do === 'allow' || value.do === 'refuse') && this.asks) return tell(line, { asked: { id: String(value.id).slice(0, 22), said: this.asks.answered(this, value.id, value.do === 'allow' ? Number(value.number) : null) } });
    if (value.do === 'code') {
      if (this.often('owner', 'code', 60)) return tell(line, { error: 'too many' });
      if (!this.askable) this.kept.asks = false; // an older app is there now: a login page is not to wait for it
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

  async drop(ai) { this.asks?.undo(this.id, ai); for (const which of ['logins', 'grants']) this.kept[which] = this.kept[which].filter((g) => g.name !== ai); await this.save(this.kept); tell(this.line, { state: this.state() }); }

  /** The owner wants nothing of this device kept. */
  async forget() {
    const line = this.line;
    this.kept = { key: null, name: '', used: 0, login: null, grants: [], logins: [], setup: {} };
    this.left('away'); this.line = null; this.asks?.undo(this.id);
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
    const login = this.kept.login;
    if (!login || !same(code, login.code) || login.until < this.now()) return null;
    this.kept.login = null;
    return this.letIn(q, name);
  }

  /** A code for the way back, once: the person agreed, by the login code or by a tap (Asks). */
  async letIn(q, name) {
    const made = secret(), digested = await digest(made), now = this.now(); // from here to save() nothing is waited for
    if (!this.kept.key) return null; // forgotten meanwhile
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

/** Logins that wait for a tap. The login page shows a number; each paired device whose app can ask its person shows three and does not know which is
 *  right, so nobody can agree without having looked at the page. A relay of one's own only: one for everybody cannot tell whose device to ask.
 *  In memory: a relay that starts again asks again. devices() → the Devices whose app can ask. */
export class Asks {
  constructor({ devices, rules = RULES, now = Date.now }) { Object.assign(this, { devices, rules, now, all: new Map(), rest: 0 }); }

  live() { for (const [id, it] of this.all) if (it.until <= this.now()) { this.all.delete(id); if (!it.said) this.close(it, 'over'); } return [...this.all.values()]; }
  waiting() { return this.live().filter((it) => !it.said); }
  /** Whether a login page need offer this at all. */
  able() { return this.devices().length > 0; }
  /** Why nobody can be asked now, or null. */
  not(q, place) { return !this.able() ? 'none' : this.rest > this.now() ? 'rest' : this.waiting().filter((it) => !this.again(it, q, place)).length >= this.rules.asks ? 'busy' : null; }
  /** The same page loaded once more, or the same login begun anew. */
  again(it, q, place) { return it.q.client_id === q.client_id && ((it.q.code_challenge === q.code_challenge && it.q.state === q.state) || Boolean(place && it.place === place)); }
  shown(it) { return { id: it.id, ai: it.who.name, local: it.who.local, back: new URL(it.q.redirect_uri).host, numbers: it.numbers, lasts: Math.max(1, Math.round((it.until - this.now()) / S)) }; }
  /** For an app that has just come to the line. */
  open() { return this.waiting().map((it) => this.shown(it)); }

  /** → { wait: the page's own secret, number, lasts } or { error } */
  async start(q, who, place) {
    const wait = secret(), page = await digest(wait), numbers = new Set(), error = this.not(q, place); // from here on nothing is waited for
    if (error) return { error };
    for (const it of this.waiting()) if (this.again(it, q, place)) { this.all.delete(it.id); this.close(it, 'over'); }
    while (numbers.size < 3) for (const byte of crypto.getRandomValues(new Uint8Array(8))) if (byte < 180 && numbers.size < 3) numbers.add(10 + byte % 90);
    const [number] = numbers, it = { id: secret(16), page, q, who, place, number, numbers: [...numbers].sort((a, b) => a - b), until: this.now() + this.rules.askLasts, said: null, device: null, wake: null };
    this.all.set(it.id, it);
    for (const device of this.devices()) if (device.askable) tell(device.line, { ask: this.shown(it) });
    return { wait, number, lasts: this.rules.askLasts / S };
  }

  /** Its page got in by the login code instead. */
  done(q) { for (const it of this.waiting()) if (it.q.code_challenge === q.code_challenge && it.q.state === q.state) { this.all.delete(it.id); this.close(it, 'over'); } }

  /** What the person did on a device: → yes, no, wrong or over. number null: "not me". One try. */
  answered(device, id, number) {
    const it = this.waiting().find((x) => x.id === id);
    if (!it) return 'over';
    it.said = number === null ? 'no' : number === it.number ? 'yes' : 'wrong';
    if (it.said === 'no') this.rest = this.now() + this.rules.askRest; // somebody else is trying: a phone is not to be rung again and again
    if (it.said === 'yes') { it.device = device.id; it.until = Math.max(it.until, this.now() + this.rules.askFetch); }
    this.close(it, 'over', device);
    return it.said;
  }

  /** The other devices need not ask any more, and the page hears of it. */
  close(it, said, but = null) { for (const device of this.devices()) if (device !== but && device.askable) tell(device.line, { asked: { id: it.id, said } }); it.wake?.(); }

  /** The page looks, and is held for a while when there is nothing new: → { left } | { no: why } | { yes: { device, q, name } } */
  async look(wait) {
    const page = await digest(wait), find = () => this.live().find((it) => same(page, it.page));
    let it = find();
    if (it && !it.said) {
      it.wake?.(); // one look at a time
      await new Promise((done) => { const timer = setTimeout(done, this.rules.askHold); it.wake = () => { clearTimeout(timer); it.wake = null; done(); }; });
      it = find();
    }
    if (!it) return { no: 'over' };
    if (!it.said) return { left: Math.round((it.until - this.now()) / S) };
    if (it.said !== 'yes') { this.all.delete(it.id); return { no: it.said }; }
    if (!it.fetched) { it.fetched = true; it.until = Math.min(it.until, this.now() + this.rules.askAgain); } // the answer may be lost as a phone goes from one app to the other
    return { yes: { device: it.device, q: it.q, name: it.who.name } };
  }

  /** The owner put this device's AIs out: what was allowed and not fetched yet goes too. */
  undo(id, ai) { for (const it of this.all.values()) if (it.said === 'yes' && it.device === id && (!ai || it.who.name === ai)) it.said = 'no'; }
}

// ---- what is asked over https ----
/** home: { origin: 'https://…', host: where a Request cannot carry it (a browser's drops Host), app: { name, consent: words or { zh, en } }, enrol: 'open' | 'closed' | 'pair', invite, webOrigins: [], place: who asks ('' when it cannot be told),
 *          device(id) → a Device (or a stub of one), take(digest) → the id that code was given to, once; often(kind, place) → true when it is too often;
 *          line(id, hello) → the Response that takes the device's WebSocket; pairing: Pairing (enrol 'pair');
 *          asks: Asks, where the paired devices are known } */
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

  const posts = { '/mcp': RULES.body, '/oauth/authorize': 16 << 10, '/oauth/ask': 16 << 10, '/oauth/token': 16 << 10, '/oauth/register': 16 << 10, '/api/remote/enrol': 1 << 10, '/api/remote/pair': 1 << 10, '/api/remote/pair/hello': 1 << 10 };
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
    const grant = id && await home.device(id).grant(code, { ...q, scope: scopeOf(q) }, who.name);
    if (grant) home.asks?.done(q);
    return grant ? lead(q, { code: grant }, origin, answer) : login(q, home, resource, answer, en, 'code');
  }

  if (path === '/oauth/ask') { // the login page itself: { q } asks the person's devices, { wait } looks what they said
    if (!home.asks) return answer(404, { error: 'not found' });
    if (from !== origin && request.headers.get('sec-fetch-site') !== 'same-origin') return answer(403, { error: 'not from here' }); // no other page may ring a phone; a browser says one or both, and no page can change either
    const said = json(body) ?? {};
    if (said.wait !== undefined) {
      const { yes, ...rest } = await home.asks.look(said.wait), code = yes && await home.device(yes.device).letIn({ ...yes.q, scope: scopeOf(yes.q) }, yes.name);
      return answer(200, code ? { to: way(yes.q, { code }, origin) } : yes ? { no: 'over' } : rest);
    }
    const q = Object.fromEntries(Object.entries(said.q ?? {}).filter(([k, v]) => ASKED.includes(k) && typeof v === 'string')), { who, error } = wrong(q, resource);
    if (!who || error) return answer(400, { error: 'login' });
    const not = home.asks.not(q, home.place);
    if (not) return answer(409, { error: not });
    if (await home.often('ask', home.place)) return answer(429, { error: 'often' });
    const asking = await home.asks.start(q, who, home.place);
    return answer(asking.error ? 409 : 200, asking);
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

const SCOPES = ['mcp:tools', 'offline_access'], ASKED = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope']; // of a login
const scopeOf = (q) => SCOPES.filter((s) => (q.scope ?? '').split(' ').includes(s)).join(' ') || SCOPES[0];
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
const way = (q, more, iss) => `${q.redirect_uri}${q.redirect_uri.includes('?') ? '&' : '?'}${new URLSearchParams({ ...more, ...(q.state ? { state: q.state } : {}), iss })}`; // who this is: RFC 9207
const lead = (q, more, iss, answer) => answer(302, '', 'text/plain', { location: way(q, more, iss) });
const STYLE = 'body{font:17px/1.7 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;max-width:26rem;margin:8vh auto;padding:0 1.2rem;color:#24302c;background:#f6f8f4}h1{font-size:1.4rem}input,button{font:inherit;box-sizing:border-box;width:100%;padding:.8rem;border-radius:12px;border:1px solid #b9c8bd}input[name=code]{font-size:1.5rem;letter-spacing:.2em;text-align:center;text-transform:uppercase}button{margin-top:1rem;background:#1f5c47;color:#fff;border:0}.wrong{color:#a12c2c}.number{font-size:4rem;font-weight:700;line-height:1.2;margin:.2rem 0;color:#1f5c47}.card{background:#fff;border:1px solid #d5dfd7;border-radius:14px;padding:.6rem 1.2rem}.soft{color:#5d6b65;font-size:.95rem}details{margin-top:1rem}summary{cursor:pointer}a.go{display:block;margin-top:1rem;padding:.8rem;border-radius:12px;background:#1f5c47;color:#fff;text-align:center;text-decoration:none}code{overflow-wrap:anywhere}[hidden]{display:none!important}';
/** A page's language by the browser's own list: Chinese or English, whichever stands first there. */
export function english(accept) {
  const said = String(accept ?? '').split(',').map((x, i) => { const [tag, q] = x.trim().toLowerCase().split(/;\s*q=/); return { tag, at: i, q: q === undefined ? 1 : Number(q) || 0 }; }).filter((x) => x.tag && x.tag !== '*' && x.q > 0).sort((a, b) => b.q - a.q || a.at - b.at);
  return said.length > 0 && !(said.find((x) => /^(zh|en)\b/.test(x.tag))?.tag.startsWith('zh'));
}
const PAGE = {
  zh: { pick: '在手機的 App 按這個數字', care2: '不是你開始的登入，關掉這一頁。', where: '手機沒跳出來？打開 App，留在畫面上，它就會問。如果你正用同一支手機登入：記住數字，打開 App 按它，再回到這一頁。', other: '改用登入碼', again: '再問一次手機', done: (ai) => `好了，回到 ${ai}`,
    said: { no: '手機上按了「不是我」，沒有登入。', wrong: '手機上按的數字不一樣，沒有登入。再問一次會換新的數字。', over: '等太久了，沒有登入。', often: '問太多次了，一小時後再問，或用登入碼。', rest: '剛才有人在手機上按了「不是我」，10 分鐘內不再問。可以用登入碼。', busy: '手機上有別的登入在等。先回答它，或用登入碼。', none: '沒有手機可以問，用登入碼。', net: '現在連不到中轉站。' },
    moved: ['連接器的網址不對', (ai) => `你在 ${ai} 加的網址，跟這個中轉站現在的網址不一樣，所以不能登入。到 ${ai} 刪掉這個連接器，再用下面的網址加一次：`, '加到 Claude', (ai) => `回到 ${ai}`],
    not: ['不能登入', '這個 AI 程式，或它要回去的網址，不在可以登入的名單上。'], title: (ai, app) => `讓 ${ai} 操作你的 ${app}？`,
    own: (ai) => `<b>請確認你剛在這台電腦啟動 ${ai} 登入。</b>名字是那個程式自己說的，這裡沒辦法驗證。別人傳來的連結，請關掉這一頁。`,
    may: (ai, told) => `同意後，${ai} 可以操作這個 App。${told}資料由那家 AI 公司照它自己的規定處理，隨時可以在 App 關掉。`, back: '登入後會回到：',
    how: '在 App 裡按「登入碼」，把看到的字輸入這裡。看不到「登入碼」，就是 App 還沒連上這個網址。', code: '登入碼', yes: (ai) => `同意，讓 ${ai} 操作`,
    care: '<b>登入碼只給你自己開始的登入。</b>不是你要登入的，或有人叫你把登入碼給他，關掉這一頁就好。',
    wrong: { often: '試太多次了，一小時後再試。', code: '登入碼不對，或過期了。在 App 裡再按一次「登入碼」，用新的。' } },
  en: { pick: 'Tap this number in the app on your phone', care2: 'If you did not start this sign-in, close this page.', where: 'Nothing on your phone? Open the app and keep it on the screen, and it will ask. If you are signing in on that same phone: remember the number, open the app, tap it, then come back to this page.', other: 'Use a sign-in code instead', again: 'Ask the phone again', done: (ai) => `Done. Go back to ${ai}`,
    said: { no: 'Somebody tapped “This wasn’t me” on the phone. You are not signed in.', wrong: 'A different number was tapped on the phone. You are not signed in. Asking again gives a new number.', over: 'This waited too long. You are not signed in.', often: 'Asked too many times. Ask again in an hour, or use a sign-in code.', rest: 'Somebody has just tapped “This wasn’t me” on the phone, so it is not asked again for 10 minutes. You can use a sign-in code.', busy: 'Another sign-in is waiting on the phone. Answer it first, or use a sign-in code.', none: 'There is no phone to ask. Use a sign-in code.', net: 'The relay cannot be reached now.' },
    moved: ['The connector’s address is wrong', (ai) => `The address you added in ${ai} is not this relay’s address, so you cannot sign in. Remove this connector in ${ai}, then add it again with this address:`, 'Add to Claude', (ai) => `Back to ${ai}`],
    not: ['Cannot sign in', 'This AI program, or the address it wants to go back to, is not on the list of those that may sign in.'], title: (ai, app) => `Let ${ai} operate your ${app}?`,
    own: (ai) => `<b>Make sure that you have just started a sign-in from ${ai} on this computer.</b> The name is what the program says of itself and cannot be checked here. If somebody sent you this link, close this page.`,
    may: (ai, told) => `If you agree, ${ai} can operate this app. ${told} The company behind the AI handles the data by its own rules. You can turn this off in the app at any time.`, back: 'After signing in you go back to: ',
    how: 'In the app, tap “Sign-in code” and type what you see here. If there is no “Sign-in code”, the app is not connected to this address yet.', code: 'Sign-in code', yes: (ai) => `Agree and let ${ai} operate it`,
    care: '<b>The code is only for a sign-in that you started yourself.</b> If you did not start this, or somebody asks you for the code, just close this page.',
    wrong: { often: 'Too many tries. Try again in an hour.', code: 'The code is wrong or has expired. Tap “Sign-in code” in the app again and use the new one.' } },
};
/** On the login page: asks the phone, waits for what it says, and goes back by itself. It comes back to the same question when a phone has thrown the page away meanwhile. */
const ASKING = `const $=(id)=>document.getElementById(id),show=(id,on)=>{$(id).hidden=!on},form=document.forms[0],q=Object.fromEntries([...new FormData(form)].filter(([k])=>k!=='code')),name='ask '+q.code_challenge+(q.state||'');
let mine=null,looking=null;try{mine=JSON.parse(sessionStorage.getItem(name))}catch{}
const keep=(v)=>{mine=v;try{if(v)sessionStorage.setItem(name,JSON.stringify(v));else sessionStorage.removeItem(name)}catch{}};
async function post(value){looking=new AbortController();const late=setTimeout(()=>looking.abort(),30000);try{const r=await fetch('/oauth/ask',{method:'POST',headers:{'content-type':'application/json','ngrok-skip-browser-warning':'1'},body:JSON.stringify(value),signal:looking.signal});return await r.json()}finally{clearTimeout(late)}}
function draw(){show('ask',mine);$('number').textContent=mine?mine.number:'';$('code').open=!mine}
function end(why){keep(null);draw();$('said').textContent=t[why]||t.over;show('said',true);show('again',!['often','rest','none'].includes(why))}
async function start(){show('said',false);show('again',false);let got;try{got=await post({q})}catch{return end('net')}if(!got.wait)return end(got.error);keep({wait:got.wait,number:got.number});draw();watch()}
async function watch(old){for(const at=mine;mine===at;){let got;try{got=await post({wait:at.wait})}catch{await new Promise((r)=>setTimeout(r,document.hidden?2000:700));continue}
if(got.to){keep(null);show('ask',false);$('code').hidden=true;$('done').href=got.to;show('done',true);return location.assign(got.to)}if(got.no){if(old&&got.no==='over'){keep(null);return start()}return end(got.no)}old=false}}
$('again').onclick=start;document.addEventListener('visibilitychange',()=>{if(!document.hidden&&mine)looking?.abort()});
const begin=()=>{if(mine){draw();watch(true)}else start()};if(document.hidden)document.addEventListener('visibilitychange',begin,{once:true});else begin();`;

function login(q, home, resource, answer, en, complaint = '') {
  const { who, error } = wrong(q, resource), app = safe(home.app.name), say = en ? PAGE.en : PAGE.zh, told = typeof home.app.consent === 'string' ? home.app.consent : home.app.consent[en ? 'en' : 'zh'], nonce = secret(16);
  const page = (status, title, body, to = '') => answer(status, `<!doctype html><html lang="${en ? 'en' : 'zh-Hant'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style><h1>${title}</h1>${body}</html>`, 'text/html; charset=utf-8',
    { 'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; ${asks ? `script-src 'nonce-${nonce}'; connect-src 'self'; ` : ''}form-action 'self' ${to}; frame-ancestors 'none'; base-uri 'none'`, 'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin' }); // under no-referrer a browser may say "Origin: null", and /oauth/ask could not tell this page from another's
  const asks = Boolean(who && !error && !complaint && home.asks?.able()), ai = safe(who?.name);
  if (!who) return page(400, say.not[0], `<p>${say.not[1]}</p>`);
  if (error === 'invalid_target') { // an address of before, most often. What was asked for is not shown: whoever made the link chose it
    const [title, what, add, home_] = say.moved;
    return page(400, title, `<p>${what(ai)}</p><p><code>${safe(resource)}</code></p>${who.name === 'Claude' ? `<a class="go" href="${safe(addToClaude(home.app.name, resource))}">${add}</a>` : ''}<p><a href="${safe(way(q, { error }, home.origin))}">${home_(ai)}</a></p>`);
  }
  if (error) return lead(q, { error }, home.origin, answer);
  const back = new URL(q.redirect_uri), to = /^https?:$/.test(back.protocol) ? back.origin : back.protocol;
  const keep = ASKED.filter((k) => k in q).map((k) => `<input type="hidden" name="${k}" value="${safe(q[k])}">`).join('');
  const own = who.local ? `<p>${say.own(ai)}</p>` : '';
  const code = `<p>${say.how}</p>${complaint ? `<p class="wrong" role="alert">${say.wrong[complaint]}</p>` : ''}
<form method="post" action="${safe(home.origin)}/oauth/authorize">${keep}<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="12" required${asks ? '' : ' autofocus'} aria-label="${say.code}"><button>${say.yes(ai)}</button></form><p>${say.care}</p>`;
  const tap = !asks ? code : `<div id="ask" class="card" hidden><p>${say.pick}</p><p class="number" id="number"></p><p class="soft">${say.where}</p><p class="soft">${say.care2}</p></div><p id="said" class="wrong" role="alert" hidden></p><button id="again" type="button" hidden>${say.again}</button><a id="done" class="go" hidden>${say.done(ai)}</a>
<details id="code" open><summary>${say.other}</summary>${code}</details><script nonce="${nonce}">const t=${JSON.stringify(say.said)};${ASKING}</script>`;
  return page(complaint ? 403 : 200, say.title(ai, app), `${own}<p>${say.may(ai, safe(told))}</p><p>${say.back}<b>${safe(back.host)}</b></p>${tap}`, to);
}
