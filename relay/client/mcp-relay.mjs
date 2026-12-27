// The app's end of a relay: it calls out, stays on the line, and answers what an AI asks. For a web page or a WebView; an app that does this natively
// follows docs/PROTOCOL.md. Two kinds of relay, one client:
//   hosted   the address is built into the app; any copy of the app gets a key of its own there (enrol)
//   own      the person installed a relay and gives its address and code (pair); it is trusted only after it showed that it knows the code
import { hmac, typed } from './words.mjs';
export { addToClaude } from './words.mjs';

const WAITS = [1, 2, 5, 10, 30], STILL = 25000, SILENT = 60000, ANSWER = 25000, TOGETHER = 8, BODY = 64 << 10, FRAME = 4 << 20;
const LATE = Symbol('late');
const HEADERS = new Set(['mcp-protocol-version', 'mcp-method', 'mcp-name', 'content-type', 'accept']);
const KEY = /^([\w-]{22})\.[\w-]{43}$/, NONCE = /^[\w-]{43}$/, PAIR = /^[A-HJKMNP-Z2-9]{12}$/;
const bytes = (value) => new TextEncoder().encode(value).length;

/** Every reason this gives, as a word: the app has its own sentences for them. */
export class RelayError extends Error { constructor(why, more) { super(why); this.why = why; Object.assign(this, more); } }

/** An address somebody typed, looked at before anything is sent to it: https and a public name, nothing else. → { origin, host, odd }
 *  odd: letters that look like others may be in it (xn--), so the app shows host as it is here, never as it was typed. */
export function checkAddress(value) {
  let url; try { url = new URL(/^[\w-]+(\.[\w-]+)+\/?$/.test(String(value).trim()) ? `https://${String(value).trim()}` : String(value).trim()); } catch { throw new RelayError('address'); }
  if (url.protocol !== 'https:') throw new RelayError('https');
  const name = url.hostname;
  if (url.username || url.password || url.search || url.hash || !/^\/(mcp)?$/.test(url.pathname)) throw new RelayError('address');
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(name) || /(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid|example)$/.test(name)) throw new RelayError('public'); // an AI in the cloud has to reach it too
  return { origin: url.origin, host: url.host, odd: name.includes('xn--') };
}

/** What the relay's page copies, and what its QR picture says: 'https://… ABCD-EFGH-JKLM'. Only an app's own scanner or a paste may bring it here, never a link. */
export function readInvitation(words) {
  const [at, ...rest] = String(words).trim().split(/\s+/), code = typed(rest.join(''));
  if (!PAIR.test(code)) throw new RelayError('code');
  return { ...checkAddress(at), code };
}

/** onAsks([{ id, ai, local, back, numbers }]): the logins that wait for the person's tap, all of them each time one comes or goes: the app shows the first, with
 *  its three numbers and "not me", and answers with allow(id, number) or refuse(id). Without onAsks nobody is asked, and login codes are the only way.
 *  at: the relay's origin. key: what keep() was last given for this very origin, or null. keep(key | null). authorized(): the person has this on, now.
 *  authorizeRequest({ method, path, headers, rpc }): true, or why not, in a sentence for the AI. dispatcher(request) → { status, type, body }.
 *  WebView or page: every address but `at` is out of reach of this. */
export function createRelayClient({ at, key = null, keep, authorized, authorizeRequest, dispatcher, onState = () => {}, onAsks = null, name = '', words = {},
  WebSocketImpl = globalThis.WebSocket, fetchImpl = (...a) => globalThis.fetch(...a), documentImpl = globalThis.document, windowImpl = globalThis.window,
  steady = () => performance.now(), setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (id) => clearTimeout(id) }) {
  const { origin } = checkAddress(at);
  for (const f of [keep, authorized, authorizeRequest, dispatcher]) if (typeof f !== 'function') throw new TypeError('keep, authorized, authorizeRequest and dispatcher are needed');
  const say = { denied: '使用者沒有開放這件事。 The person has not allowed this.', expired: '這件事等太久，沒有做。再問一次。 This waited too long and was not done. Ask again.', busy: 'App 還在做前面幾件事。等幾秒再試一次。 The app is still busy with what was asked before. Try again in a few seconds.', broken: 'App 做這件事時出錯了。 Something went wrong in the app.', big: 'App 的回答太大，傳不過去。 The answer of the app is too big to pass on.', ...words };
  let on = false, line = null, up = false, tries = 0, again = null, still = null, heardAt = 0, clock = null, problem = null, ais = [], working = 0, wish = null;
  const seen = new Map(), asks = new Map(), answers = new Map();
  const agreed = () => { try { return authorized() === true; } catch { return false; } };
  const inFront = () => !documentImpl || documentImpl.visibilityState !== 'hidden';
  const state = () => ({ on, up, paired: Boolean(key), problem, ais: [...ais], relay: origin, mcp: `${origin}/mcp` });
  const changed = () => { try { onState(state()); } catch { /* the app's own */ } };
  const askedNow = () => { try { onAsks?.([...asks.values()].map(({ gone, ...it }) => it)); } catch { /* the app's own */ } };
  const over = (id) => { const it = asks.get(id); if (!it) return; clearTimer(it.gone); asks.delete(id); askedNow(); };
  const store = async (value) => { await keep(value); key = value; }; // kept first: a key that is used ends the one before
  const settle = (error, value) => { const it = wish; wish = null; if (it) { clearTimer(it.timer); if (error) it.fail(error); else it.done(value); } };

  function drop() {
    clearTimer(still); clearTimer(again); again = null;
    const was = line; line = null; up = false; ais = [];
    for (const { fail, timer } of answers.values()) { clearTimer(timer); fail(new RelayError('offline')); } answers.clear();
    if (asks.size) { for (const it of asks.values()) clearTimer(it.gone); asks.clear(); askedNow(); } // the relay sends again what still waits
    if (was) { was.onopen = was.onmessage = was.onerror = was.onclose = null; try { was.close(); } catch { /* never opened */ } }
    if (wish?.kind !== 'up') failed(); // who waits for it to come up still may
  }
  const failed = () => settle(new RelayError(problem ?? 'offline'));
  function off(why = null) { on = false; problem = why; drop(); failed(); documentImpl?.removeEventListener('visibilitychange', front); windowImpl?.removeEventListener('pagehide', drop); windowImpl?.removeEventListener('online', now); changed(); }
  /** The line broke, or never came up: once more, each time a little later. */
  function broken() { problem = 'offline'; drop(); failed(); changed(); if (on && inFront()) again = setTimer(call, WAITS[Math.min(tries++, WAITS.length - 1)] * 1000); }
  function front() { if (!inFront()) { drop(); changed(); } else now(); }
  function now() { if (on && !up && inFront()) { tries = 0; call(); } }

  function call() {
    if (!on || !key) return;
    if (!agreed()) return off();
    drop();
    if (!inFront()) return; // front() calls once the app is
    let mine; try { mine = new WebSocketImpl(`${origin.replace(/^https/, 'wss')}/api/remote/web?device=${KEY.exec(key)[1]}`); } catch { return broken(); }
    line = mine; heardAt = steady();
    mine.onopen = () => send({ key }, mine); // its first word, never in the address: that would stand in logs
    mine.onerror = mine.onclose = () => { if (line === mine) broken(); };
    mine.onmessage = ({ data }) => { if (line === mine) heard(data, mine).catch(() => { if (line === mine) broken(); }); };
    const watch = () => {
      if (line !== mine) return;
      if (!agreed()) return off();
      if (steady() - heardAt > SILENT) return broken();
      if (up) try { mine.send('ping'); } catch { return broken(); }
      still = setTimer(watch, STILL);
    };
    still = setTimer(watch, STILL);
  }
  function send(value, to = line) { if (to && to === line) try { to.send(JSON.stringify(value)); } catch { broken(); } }

  async function heard(data, mine) {
    if (!agreed()) return off();
    heardAt = steady();
    if (data === 'pong') return;
    if (typeof data !== 'string' || bytes(data) > FRAME) return broken();
    const said = JSON.parse(data);
    if (said.refused === 'moved') return off('moved'); // another copy of the app has the line: taking it back would never end
    if (said.refused) { await store(null); return off(said.forgotten ? null : 'key'); }
    if (typeof said.id === 'string') return answer(said, mine);
    if (KEY.test(said.key ?? '') && said.key.split('.')[0] === key?.split('.')[0]) { await store(said.key); send({ do: 'has-key' }, mine); if (line !== mine) return; } // kept even if nobody waits any more: the one before ends now
    if (said.state) {
      if (said.state.url !== `${origin}/mcp`) return off('address');
      ais = Array.isArray(said.state.ais) ? said.state.ais.filter((a) => typeof a === 'string') : [];
      if (Number.isFinite(said.state.now)) clock = { relay: said.state.now, here: steady() }; // the relay's clock: this device's own may be minutes off
      const first = !up; up = true; tries = 0; problem = null; changed();
      if (first && onAsks && said.state.asks === true) send({ do: 'asks' }, mine); // each time it is back; an older relay does not know the word
      if (first && wish?.kind === 'up') settle(null, state());
      if (wish?.kind === 'new-key' && said.key) settle(null, state()); else if (wish?.kind === 'drop' && said.done === 'drop') settle(null, state());
    }
    if (onAsks && said.ask) {
      const { id, ai, local, back, numbers, lasts } = said.ask;
      if (typeof id !== 'string' || !Array.isArray(numbers) || numbers.length !== 3 || !numbers.every((n) => Number.isInteger(n) && n > 9 && n < 100)) return;
      clearTimer(asks.get(id)?.gone);
      asks.set(id, { id, ai: String(ai).slice(0, 40), local: local === true, back: String(back).slice(0, 100), numbers: [...numbers], gone: setTimer(() => over(id), Math.min(Number(lasts) || 300, 600) * 1000) });
      askedNow();
    }
    if (said.asked) {
      const it = answers.get(said.asked.id); answers.delete(said.asked.id);
      if (it) { clearTimer(it.timer); it.done(String(said.asked.said)); }
      over(said.asked.id);
    }
    if (typeof said.code === 'string' && wish?.kind === 'code') settle(null, { code: said.code, lasts: Number(said.lasts) || 300 });
    if (said.error && wish) settle(new RelayError('often'));
  }

  async function answer({ id, method, path, headers: got, body, expiresAt }, mine) {
    const came = steady(), left = clock ? Math.min(ANSWER, Number(expiresAt) - (clock.relay + came - clock.here)) : ANSWER, live = () => line === mine && steady() - came < left;
    for (const [old, until] of seen) if (until < came) seen.delete(old);
    if (seen.has(id)) return; // the same one again is never done twice
    seen.set(id, came + 2 * ANSWER);
    let rpc; try { rpc = JSON.parse(body); } catch { rpc = null; }
    const reply = (value) => { if (line === mine) mine.send(JSON.stringify({ id, ...value })); };
    /** Why not, in a shape an AI reads: as a tool's result, so it can tell the person. */
    const no = (why) => {
      if (rpc?.id === undefined || rpc.id === null) return reply({ status: 202, type: 'application/json', body: '' });
      const text = say[why] ?? String(why).slice(0, 500), modern = String(got?.['mcp-protocol-version'] ?? '') >= '2026';
      reply({ status: 200, type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, ...(rpc.method === 'tools/call' ? { result: { ...(modern ? { resultType: 'complete' } : {}), content: [{ type: 'text', text }], isError: true } } : { error: { code: -32000, message: text } }) }) });
    };
    if (method !== 'POST' || path !== '/mcp' || typeof body !== 'string' || bytes(body) > BODY || !rpc || typeof rpc !== 'object') return reply({ status: 400, type: 'application/json', body: '{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"not JSON-RPC"}}' });
    if (!(left > 0)) return no('expired');
    if (working >= TOGETHER) return no('busy');
    const headers = Object.fromEntries(Object.entries(got ?? {}).map(([k, v]) => [k.toLowerCase(), v]).filter(([k, v]) => HEADERS.has(k) && typeof v === 'string'));
    let may; try { may = authorizeRequest({ method, path, headers, rpc }); } catch { may = false; }
    if (may !== true) return no(typeof may === 'string' && may ? may : 'denied');
    working++;
    let late; const over = new Promise((done) => { late = setTimer(() => done(LATE), left); }); // an answer that never comes keeps no place
    try {
      const made = await Promise.race([dispatcher({ method, path, headers, body }), over]);
      if (made === LATE || !live()) return; // the relay says it: it may be done, and "went wrong" would have it done twice
      if (!Number.isInteger(made?.status) || made.status < 200 || made.status > 599 || typeof made.body !== 'string') return no('broken');
      const whole = { status: made.status, type: made.type || 'application/json', body: made.body };
      if (bytes(JSON.stringify(whole)) > FRAME - 100) return no('big');
      reply(whole);
    } catch { if (live()) no('broken'); } finally { clearTimer(late); working--; }
  }

  function ask(kind, value) {
    if (!up) return Promise.reject(new RelayError('offline'));
    if (wish) return Promise.reject(new RelayError('busy'));
    return new Promise((done, fail) => { wish = { kind, done, fail, timer: setTimer(() => settle(new RelayError('slow')), 10000) }; send(value); });
  }
  /** → 'yes' (in), 'no', 'wrong' (another number: that login has to begin again) or 'over' (too late, or answered elsewhere) */
  function answerAsk(id, value) {
    if (!up) return Promise.reject(new RelayError('offline'));
    if (!asks.has(id) || answers.has(id)) return Promise.resolve('over');
    return new Promise((done, fail) => { answers.set(id, { done, fail, timer: setTimer(() => { answers.delete(id); fail(new RelayError('slow')); }, 10000) }); send({ ...value, id }); });
  }
  async function post(path, value) {
    let r; try {
      r = await fetchImpl(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(/\.ngrok(-free)?\.(app|dev)$/.test(new URL(origin).hostname) ? { 'ngrok-skip-browser-warning': '1' } : {}) },
        body: JSON.stringify(value), credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: globalThis.AbortSignal?.timeout?.(12000) });
    } catch { throw new RelayError('unreachable'); }
    if (r.status === 429) throw new RelayError('often');
    if (!r.ok) throw new RelayError(r.status === 409 ? 'no-code' : r.status === 403 ? 'code' : 'not-a-relay');
    try { return await r.json(); } catch { throw new RelayError('not-a-relay'); }
  }
  async function got(said) { if (!KEY.test(said?.key ?? '') || said.url !== `${origin}/mcp`) throw new RelayError('not-a-relay'); if (!agreed()) throw new RelayError('off'); drop(); await store(said.key); problem = null; changed(); return state(); }

  return Object.freeze({
    state,
    /** A hosted relay: a key of this copy's own. */
    enrol: async (invite) => { if (!agreed()) throw new RelayError('off'); return got(await post('/api/remote/enrol', { name, ...(invite ? { invite } : {}) })); },
    /** One's own relay. The code is never sent: the relay shows first that it knows it. A page that is not that relay learns nothing and is not trusted. */
    async pair(code) {
      if (!agreed()) throw new RelayError('off');
      const known = typed(code), nonce = randomNonce();
      if (!PAIR.test(known)) throw new RelayError('code');
      const said = await post('/api/remote/pair/hello', { nonce });
      if (!NONCE.test(said?.nonce ?? '') || said.proof !== await hmac(known, `relay\n${origin}\n${nonce}\n${said.nonce}`)) throw new RelayError('not-yours');
      return got(await post('/api/remote/pair', { name, nonce: said.nonce, proof: await hmac(known, `device\n${origin}\n${nonce}\n${said.nonce}`) }));
    },
    /** On until off(): it calls again by itself, and is off the line while the app is not in front. Resolves once it is up; a rejection says only that the
     *  first call failed (state().on: it goes on trying). */
    on() {
      if (!key || !agreed()) return Promise.reject(new RelayError(key ? 'off' : 'not-paired'));
      if (on && up) return Promise.resolve(state());
      if (wish) return Promise.reject(new RelayError('busy'));
      off(); on = true;
      documentImpl?.addEventListener('visibilitychange', front); windowImpl?.addEventListener('pagehide', drop); windowImpl?.addEventListener('online', now);
      call();
      return new Promise((done, fail) => { wish = { kind: 'up', done, fail, timer: setTimer(() => settle(new RelayError('slow')), 10000) }; });
    },
    off: () => off(),
    code: () => ask('code', { do: 'code' }),
    allow: (id, number) => answerAsk(id, { do: 'allow', number }),
    refuse: (id) => answerAsk(id, { do: 'refuse' }),
    newKey: () => ask('new-key', { do: 'new-key' }),
    drop: (ai) => ask('drop', { do: 'drop', ai }),
    /** Everything the relay keeps of this device goes, and the key here too. */
    async forget() { if (!up) throw new RelayError('offline'); const mine = line; send({ do: 'forget' }); await store(null); on = false; setTimer(() => { if (line === mine) off(); }, 200); },
  });
}

function randomNonce() { const b = globalThis.crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); }
