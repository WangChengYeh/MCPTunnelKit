// The relay for everybody, on Cloudflare: the core's home there. One Durable Object a device, one a login code (gone in minutes), one a visitor who tries
// codes. A device's line sleeps when nobody asks (hibernation), so an app that only waits costs nothing.
import { DurableObject } from 'cloudflare:workers';
import { Device, LIMITS, RULES, WIDER, digest, handle, placeOf, placesOf } from '../core.mjs';

const HOUR = 3600000, DAY = 24 * HOUR;
const UNMET = DAY, UNUSED = RULES.keyLasts; // a device that never called, and one that did not call for so long, is forgotten
const rules = (env) => (env.TEST_RULES ? { ...RULES, ...JSON.parse(env.TEST_RULES) } : RULES), limits = (env) => (env.TEST_LIMITS ? { ...LIMITS, ...JSON.parse(env.TEST_LIMITS) } : LIMITS);
const one = (space, name) => space.get(space.idFromName(name));

export default {
  async fetch(request, env) {
    const origin = env.ORIGIN || new URL(request.url).origin, url = `${origin}/mcp`;
    return handle(request, {
      origin, app: { name: env.APP_NAME, consent: { zh: env.APP_CONSENT, en: env.APP_CONSENT_EN || env.APP_CONSENT } }, enrol: env.ENROL === 'open' ? 'open' : 'closed', invite: env.INVITE,
      webOrigins: (env.WEB_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean), place: placeOf(request.headers.get('cf-connecting-ip')),
      device(id) {
        const its = one(env.DEVICE, id), say = (what) => (...args) => its.call(id, url, what, args);
        return { knows: say('knows'), mcp: say('mcp'), grant: say('grant'), tokens: say('tokens'), start: say('start') };
      },
      take: (code) => one(env.CODE, code).take(),
      async often(kind, place) {
        const [each, all] = limits(env)[kind];
        for (const [i, p] of placesOf(place).entries()) if (await one(env.COUNT, `${kind} ${await digest(p)}`).more(i ? each * WIDER : each)) return true;
        return one(env.COUNT, kind).more(all);
      },
      line: (id, hello) => one(env.DEVICE, id).fetch(`https://device/?${new URLSearchParams({ id, url, hello: hello ? '1' : '' })}`, { headers: { upgrade: 'websocket' } }),
    });
  },
};

const ASKED = new Set(['knows', 'mcp', 'grant', 'tokens', 'start']);
export class DeviceHome extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.lines = new Map(); this.setup = {};
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered while this sleeps
  }

  its(id, url) {
    return this.made ??= (async () => {
      const kept = await this.ctx.storage.get('kept');
      if (kept) kept.setup = Object.fromEntries([...await this.ctx.storage.list({ prefix: 'setup ' })].map(([k, v]) => [k.slice(6), v]));
      this.setup = { ...kept?.setup };
      const device = new Device({ id, url, kept, rules: rules(this.env), save: (value) => this.save(value), publish: (code, until) => one(this.env.CODE, code).put(id, until), forgotten: () => this.forgotten() });
      const here = this.ctx.getWebSockets().map((ws) => [ws, ws.deserializeAttachment()]).filter(([ws, a]) => a?.known && ws.readyState === 1).sort((a, b) => b[1].at - a[1].at)[0];
      if (here) await device.join(this.line(here[0]), true); // it woke up: the line is still there
      return device;
    })();
  }

  async save({ setup, ...kept }) {
    const now = {}, old = Object.keys(this.setup).filter((k) => !(k in setup)).map((k) => `setup ${k}`);
    for (const [k, v] of Object.entries(setup)) if (this.setup[k] !== v) now[`setup ${k}`] = v;
    this.setup = { ...setup };
    if (old.length) await this.ctx.storage.delete(old);
    await this.ctx.storage.put({ kept, ...now });
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + UNMET);
  }

  async forgotten() { this.made = null; this.setup = {}; await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }

  async alarm() {
    const kept = await this.ctx.storage.get('kept'), left = (kept?.used ?? 0) + (await this.ctx.storage.get('met') ? UNUSED : UNMET) - Date.now();
    if (kept && left > 0) return this.ctx.storage.setAlarm(Date.now() + left);
    for (const ws of this.ctx.getWebSockets()) ws.close(1000);
    await this.forgotten();
  }

  async call(id, url, what, args) { if (ASKED.has(what)) return (await this.its(id, url))[what](...args); }

  line(ws) {
    if (!this.lines.has(ws)) this.lines.set(ws, { send: (value) => ws.send(JSON.stringify(value)), close: () => ws.close(1000) });
    return this.lines.get(ws);
  }

  async fetch(request) {
    const q = Object.fromEntries(new URL(request.url).searchParams), device = await this.its(q.id, q.url);
    device.url = q.url; // the address the device itself came by
    if (q.hello && this.ctx.getWebSockets('stranger').filter((ws) => !ws.deserializeAttachment()?.known).length >= RULES.strangers) return Response.json({ error: 'too many' }, { status: 503 });
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours, q.hello ? ['stranger'] : []);
    ours.serializeAttachment({ id: q.id, url: q.url, known: !q.hello, at: Date.now() });
    if (!device.kept.key) { ours.send('{"refused":"key"}'); ours.close(1000); return new Response(null, { status: 101, webSocket: theirs }); }
    if (q.hello) this.ctx.waitUntil(new Promise((done) => setTimeout(() => { if (!ours.deserializeAttachment()?.known) ours.close(1008); done(); }, rules(this.env).hello)));
    else this.ctx.waitUntil(this.met(device, ours));
    return new Response(null, { status: 101, webSocket: theirs });
  }

  async met(device, ws) { if (!await this.ctx.storage.get('met')) await this.ctx.storage.put('met', true); await device.join(this.line(ws)); }

  async webSocketMessage(ws, data) {
    const about = ws.deserializeAttachment(), device = await this.its(about.id, about.url);
    if (typeof data !== 'string' || data.length > (about.known ? RULES.frame : 512)) return ws.close(1009);
    if (data === 'ping') return;
    let value; try { value = JSON.parse(data); } catch { return ws.close(1007); }
    if (about.known) return device.said(this.line(ws), value);
    const [id, secret, more] = String(value?.key ?? '').split('.');
    if (id !== about.id || more !== undefined || !await device.knows(secret)) { ws.send('{"refused":"key"}'); return ws.close(1000); }
    ws.serializeAttachment({ ...about, known: true, at: Date.now() });
    await this.met(device, ws);
  }

  async webSocketClose(ws) { await this.gone(ws); try { ws.close(1000); } catch { /* it is */ } }
  async webSocketError(ws) { await this.gone(ws); }
  async gone(ws) { const about = ws.deserializeAttachment(); if (this.made && about?.known) (await this.its(about.id, about.url)).gone(this.line(ws)); this.lines.delete(ws); }
}

/** One login code, by its digest: whose it is, once. */
export class CodeHome extends DurableObject {
  async put(id, until) {
    const kept = await this.ctx.storage.get('code');
    if (kept && kept.until > Date.now()) return false;
    await this.ctx.storage.put('code', { id, until }); await this.ctx.storage.setAlarm(until);
    return true;
  }
  async take() { const kept = await this.ctx.storage.get('code'); await this.alarm(); return kept && kept.until >= Date.now() ? kept.id : null; }
  async alarm() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
}

/** How often in this hour: from one visitor, or from all. */
export class CountHome extends DurableObject {
  async more(most) {
    const hour = Math.floor(Date.now() / HOUR), kept = await this.ctx.storage.get('n'), n = kept?.hour === hour ? kept.n : 0;
    if (n >= most) return true;
    await this.ctx.storage.put('n', { hour, n: n + 1 });
    if (!kept) await this.ctx.storage.setAlarm((hour + 2) * HOUR);
    return false;
  }
  async alarm() { await this.ctx.storage.deleteAll(); }
}
