// The relay on somebody's own computer: the core's home on Node (or Bun), with everything in one small file for this user only (0600).
import http from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { WebSocketServer } from 'ws';
import { Asks, Counts, Device, Pairing, RULES, handle, placeOf, placesOf } from '../core.mjs';

/** One JSON file, written whole, one write after another. */
export async function openFile(path) {
  let value; try { value = JSON.parse(await readFile(path, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw new Error(`cannot read ${path}`); }
  let last = Promise.resolve(), n = 0;
  return { value: value ?? {}, save(now) {
    const whole = JSON.stringify(now), temp = `${path}.${process.pid}.${++n}`;
    last = last.catch(() => {}).then(async () => { await mkdir(dirname(path), { recursive: true, mode: 0o700 }); await writeFile(temp, whole, { mode: 0o600 }); await rename(temp, path); });
    return last;
  } };
}

/** The tunnel's program is on this computer and puts the visitor's address last in X-Forwarded-For. '' when it cannot be told: then only the counts of
 *  all hold, or one stranger would shut everybody out. */
export function visitor(headers, peer) {
  const near = /^(::ffff:)?127\.|^::1$/.test(peer ?? '');
  if (!near) return placeOf(peer);
  const last = String(headers['x-forwarded-for'] ?? '').split(',').pop().trim();
  return /^[\da-f.:]{3,45}$/i.test(last) ? placeOf(last) : '';
}

export function createRelay({ origin, app, file, webOrigins = [], rules = RULES, limits, enrol = 'pair', invite, changed = () => {} }) {
  const kept = file.value, devices = new Map(), codes = new Map(), counts = new Counts(limits), lines = new Set(), strangers = [];
  const tidy = () => {
    if (kept.origin !== origin) Object.assign(kept, { origin, devices: {} }); // another address: every key and login was for the one before
    for (const [id, { used }] of Object.entries(kept.devices)) if (used + rules.keyLasts < Date.now()) delete kept.devices[id];
  };
  const pairing = new Pairing({ origin, rules }), asks = new Asks({ rules, devices: () => Object.keys(kept.devices ?? {}).filter((id) => kept.devices[id].asks).map(device) });
  const save = async () => { await file.save(kept); changed(); };
  function device(id) {
    if (devices.has(id)) return devices.get(id);
    const made = new Device({ id, rules, asks, url: `${origin}/mcp`, kept: kept.devices[id],
      save: (value) => { kept.devices[id] = value; devices.set(id, made); return save(); },
      publish: async (code, until) => { for (const [c, x] of codes) if (x.until < Date.now()) codes.delete(c); return !codes.has(code) && Boolean(codes.set(code, { id, until })); },
      forgotten: () => { delete kept.devices[id]; devices.delete(id); return save(); } });
    if (kept.devices[id]) devices.set(id, made); // an id nobody has leaves nothing behind
    return made;
  }
  const home = { origin, app, enrol, invite, webOrigins, pairing, asks, device, often: (kind, place) => counts.often(kind, place),
    take(code) { const found = codes.get(code); codes.delete(code); return found && found.until >= Date.now() ? found.id : null; } };

  const sockets = new WebSocketServer({ noServer: true, maxPayload: rules.frame, perMessageDeflate: false });
  const asRequest = (req, body) => new Request(new URL(req.url, origin).origin === origin ? new URL(req.url, origin) : origin + '/elsewhere', {
    method: req.method, headers: Object.entries(req.headers).filter(([k]) => !k.startsWith(':')).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]])), body, ...(body ? { duplex: 'half' } : {}) });
  const place = (req) => visitor(req.headers, req.socket.remoteAddress);

  const server = http.createServer(async (req, res) => {
    try {
      let body; if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const parts = []; let size = 0;
        for await (const part of req) { if ((size += part.length) > rules.body) { res.writeHead(413, { connection: 'close', 'content-type': 'application/json' }); res.end('{"error":"too big"}'); return req.destroy(); } parts.push(part); }
        body = Buffer.concat(parts);
      }
      const answer = await handle(asRequest(req, body), { ...home, place: place(req), line: () => new Response('{"error":"websocket"}', { status: 426 }) });
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      res.end(answer.body ? Buffer.from(await answer.arrayBuffer()) : undefined);
    } catch { if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"relay"}'); }
  });
  Object.assign(server, { headersTimeout: 20000, requestTimeout: 60000, maxConnections: 500 });

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    let take; const no = (status, text) => socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\ncontent-type: application/json\r\nconnection: close\r\ncontent-length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
    try {
      const answer = await handle(asRequest(req), { ...home, place: place(req), line: (id, hello) => { take = { id, hello }; return new Response(null, { status: 204 }); } });
      if (!take) return no(answer.status, await answer.text());
      const from = placesOf(place(req)).at(-1) ?? '';
      if (take.hello && (strangers.length >= 256 || (from && strangers.filter((x) => x === from).length >= rules.strangers))) return no(503, '{"error":"too many"}');
      sockets.handleUpgrade(req, socket, head, (ws) => {
        ws.on('error', () => ws.terminate());
        if (kept.devices[take.id]) return stay(ws, take.id, !take.hello, from);
        ws.send('{"refused":"key"}'); ws.close(1000); // nobody waits for the key of a device that is not there
      });
    } catch { no(500, '{"error":"relay"}'); }
  });

  function stay(ws, id, known, from) {
    const line = { send: (value) => ws.send(JSON.stringify(value)), close: () => ws.close(1000) };
    let quiet, hello; const its = () => device(id);
    const heard = () => { clearTimeout(quiet); quiet = setTimeout(() => ws.terminate(), rules.quiet); quiet.unref?.(); };
    const join = () => { known = true; heard(); its().join(line).catch(() => ws.terminate()); changed(); };
    lines.add(ws);
    if (!known) { strangers.push(from); hello = setTimeout(() => ws.terminate(), rules.hello); }
    const met = () => { if (hello) { clearTimeout(hello); hello = null; strangers.splice(strangers.indexOf(from), 1); } };
    let turn = Promise.resolve(); // one after another, as they came
    ws.on('message', (data) => { turn = turn.then(async () => {
      const said = String(data);
      if (known) heard();
      if (said === 'ping') return known && ws.send('pong');
      let value; try { value = JSON.parse(said); } catch { return ws.terminate(); }
      if (known) return its().said(line, value);
      if (!hello || said.length > 512) return ws.terminate();
      const key = String(value?.key ?? '').split('.');
      if (key.length === 2 && key[0] === id && await its().knows(key[1])) { met(); return join(); }
      line.send({ refused: 'key' }); ws.close(1000);
    }).catch(() => ws.terminate()); });
    ws.on('ping', () => known && heard());
    ws.on('close', () => { met(); clearTimeout(quiet); lines.delete(ws); if (known) { its().gone(line); changed(); } });
    if (known) join();
  }

  return { server, home, pairing, asks, device,
    list: () => Object.entries(kept.devices).map(([id, value]) => ({ id, name: value.name, here: Boolean(devices.get(id)?.line), used: value.used, ais: device(id).ais() })),
    listen: (port = 0) => new Promise((done, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', () => { server.off('error', fail); tidy(); done(server.address().port); }); }),
    close: () => new Promise((done) => { for (const ws of lines) ws.terminate(); server.close(done); server.closeAllConnections?.(); }) };
}
