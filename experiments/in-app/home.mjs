// An experiment: the relay inside the app itself. The same core as the other two homes, with nobody in between: native code (ngrok/) takes the https
// request of an AI and hands it to the page; this answers it. README.md says when that is worth it.
import { Counts, Device, RULES, handle, placeOf } from '../../relay/core.mjs';

/** store: { get(), set(text) } of the app's own safe storage. dispatcher and authorizeRequest as in relay/client/mcp-relay.mjs. */
export function createInAppRelay({ origin, app, store, dispatcher, authorizeRequest, authorized, rules = RULES }) {
  const id = 'inapp'.padEnd(22, '0'), codes = new Map(), counts = new Counts();
  let kept; try { kept = JSON.parse(store.get()); } catch { kept = null; }
  if (kept?.origin !== origin) kept = null;
  const device = new Device({ id, url: `${origin}/mcp`, rules, kept: kept?.device, save: async (value) => store.set(JSON.stringify({ origin, device: value })), publish: async (code, until) => { codes.clear(); codes.set(code, { id, until }); return true; }, forgotten: async () => store.set('') });
  const seen = [];
  const line = { close() {}, send(said) {
    seen.push(said); if (seen.length > 20) seen.shift();
    if (typeof said.id !== 'string') return;
    const answer = (value) => device.said(line, { id: said.id, type: 'application/json', ...value });
    Promise.resolve().then(() => {
      const rpc = JSON.parse(said.body), may = authorizeRequest({ method: said.method, path: said.path, headers: said.headers, rpc });
      if (may === true) return dispatcher({ method: said.method, path: said.path, headers: said.headers, body: said.body }).then(answer);
      const text = typeof may === 'string' ? may : '使用者沒有開放這件事。';
      return answer({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: rpc.id ?? null, ...(rpc.method === 'tools/call' ? { result: { content: [{ type: 'text', text }], isError: true } } : { error: { code: -32000, message: text } }) }) });
    }).catch(() => answer({ status: 503, body: '{"error":"loading"}' }));
  } };
  const ready = (async () => { if (!device.kept.key) await device.start(app.name); await device.join(line); })();
  const home = { origin, app, enrol: 'closed', webOrigins: [], device: (asked) => (asked === id ? device : new Device({ id: asked, save: async () => {}, publish: async () => false, url: '' })), often: (kind, place) => counts.often(kind, place),
    take(code) { const found = codes.get(code); codes.delete(code); return found && found.until >= Date.now() ? found.id : null; }, line: () => new Response('{"error":"no lines here"}', { status: 404 }) };
  return {
    /** { method, url: '/path?query', headers, body, place } of the native part → { status, headers, body } */
    async ask({ method, url, headers, body, place }) {
      await ready;
      if (!authorized()) return { status: 503, headers: { 'retry-after': '60' }, body: '' };
      const got = await handle(new Request(new URL(url, origin), { method, headers, ...(body && method !== 'GET' && method !== 'HEAD' ? { body } : {}) }), { ...home, host: headers?.host, place: placeOf(place) });
      return { status: got.status, headers: Object.fromEntries(got.headers), body: await got.text() };
    },
    async code() { await ready; await device.said(line, { do: 'code' }); return seen.findLast((s) => s.code); },
    ais: () => device.ais(), drop: (ai) => device.drop(ai), newKey: async () => { await device.said(line, { do: 'new-key' }); await device.has(); },
  };
}
