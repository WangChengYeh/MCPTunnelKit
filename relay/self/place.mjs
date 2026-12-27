// What the program's place on Windows and on Linux have in common; the Mac has launchd for all of this.
import { execFile, spawn } from 'node:child_process';
import { basename } from 'node:path';
import { Said } from './words.mjs';

/** A last one that is no text says how. */
export const call = (...args) => new Promise((done) => { const more = typeof args.at(-1) === 'object' ? args.pop() : {}; execFile(args[0], args.slice(1), { windowsHide: true, ...more }, (error, out) => done({ ok: !error, out: String(out ?? '') })); });
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const nameOf = (product) => product.title.toLowerCase().replace(/[^\w.-]+/g, '-');
/** Goes on by itself after this program has ended. */
export const leave = (program, args, more = {}) => { const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true, ...more }); child.on('error', () => {}); child.unref(); };

/** Only the packed program can put itself in place: a copy of Node alone would be of no use there. */
export function packed(program) { if (/^(node|bun)(\.exe)?$/i.test(basename(program))) throw new Said('這是原始碼。先用 scripts/pack.mjs 打包，或加 run 直接執行', 'This is the source. Pack it with scripts/pack.mjs first, or run it with: run'); return program; }

/** Asks the relay's own page, by the address only this user can read. null: nobody answers there. */
export async function ask(url, wish) {
  if (!url) return null;
  const { origin, hash } = new URL(url);
  try { const r = await fetch(origin + (wish ? '/do' : '/state'), { headers: { 'x-pass': hash.slice(1) }, signal: AbortSignal.timeout(5000), ...(wish ? { method: 'POST', body: JSON.stringify({ do: wish }) } : {}) }); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function quit(pageUrl) { if (await ask(pageUrl(), 'quit')) for (let i = 0; i < 50 && await ask(pageUrl()); i++) await wait(200); }
export async function started(pageUrl) {
  for (const until = Date.now() + 75000; Date.now() < until;) { // the first time a system may look through the whole file first: an Intel Mac took more than 10 seconds
    if (await ask(pageUrl())) return pageUrl(); await wait(200);
  }
  throw new Said('個人中轉站沒有啟動，重新打開一次', 'The personal relay did not start. Open it again');
}

/** Where no system does it: the relay again, 10 seconds after it fell over. It ends when the relay is told to end. */
export function stay(program = process.execPath) {
  let child, over = false;
  const go = () => { child = spawn(program, ['run'], { stdio: 'ignore', windowsHide: true }); const after = (code) => { if (after.done) return; after.done = true; if (code === 0 || over) process.exit(0); setTimeout(go, 10000); }; child.on('exit', after); child.on('error', () => after(1)); };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { over = true; child.kill(); });
  go();
}
