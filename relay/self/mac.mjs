// The Mac's part: one double click puts the app in the user's own Applications folder, starts it at login, and opens its page. No password is asked:
// nothing outside this user's own folder is touched. remove() takes all of it away again.
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { Said } from './words.mjs';

const call = (...args) => new Promise((done) => { execFile(args[0], args.slice(1), (error, out) => done({ ok: !error, out: String(out) })); });
const xml = (value) => String(value).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
export const places = (product, home = homedir()) => ({ app: join(home, 'Applications', `${product.title}.app`), agent: join(home, 'Library/LaunchAgents', `${product.id}.plist`) });

export const folder = (product, home = homedir()) => join(home, 'Library/Application Support', product.title);

export const agent = (product, program) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${xml(product.id)}</string>
<key>ProgramArguments</key><array><string>${xml(program)}</string><string>run</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ProcessType</key><string>Background</string>
<key>ThrottleInterval</key><integer>10</integer>
</dict></plist>
`;

export async function install({ product, folder, pageUrl, program = process.execPath }) {
  const { app, agent: plist } = places(product), from = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(program);
  if (!from) throw new Said('請打開 .app，不要直接執行裡面的程式', 'Open the .app, not the program inside it');
  const service = `gui/${userInfo().uid}/${product.id}`;
  if (from[1] !== app) { // a newer one, or the first
    const fresh = `${app}.new`; // whole beside the old one first: this may be the old one itself, shown by macOS at another place
    mkdirSync(dirname(app), { recursive: true });
    rmSync(fresh, { recursive: true, force: true });
    cpSync(from[1], fresh, { recursive: true });
    await call('xattr', '-dr', 'com.apple.quarantine', fresh); // macOS asked about it when it was opened; the copy is the same
    await call('launchctl', 'bootout', service);
    for (let i = 0; i < 50 && (await call('launchctl', 'print', service)).ok; i++) await new Promise((r) => setTimeout(r, 200)); // it ends a little later
    rmSync(app, { recursive: true, force: true });
    renameSync(fresh, app);
  }
  if (!(await call('launchctl', 'print', service)).ok) {
    mkdirSync(dirname(plist), { recursive: true });
    writeFileSync(plist, agent(product, program.replace(from[1], app)));
    rmSync(join(folder, 'page.json'), { force: true });
    const domain = `gui/${userInfo().uid}`;
    if (!(await call('launchctl', 'bootstrap', domain, plist)).ok) { await new Promise((r) => setTimeout(r, 1500)); if (!(await call('launchctl', 'bootstrap', domain, plist)).ok) throw new Said('沒辦法設定登入時啟動', 'It could not be set to start at login'); }
  }
  for (let i = 0; i < 50 && !pageUrl(); i++) await new Promise((r) => setTimeout(r, 200));
  if (!pageUrl()) throw new Said('個人中轉站沒有啟動，重新打開一次', 'The personal relay did not start. Open it again');
  if (!process.env.MCP_RELAY_SHOW_NOTHING) await call('open', pageUrl());
}

export async function remove({ product, folder }) {
  const { app, agent: plist } = places(product);
  for (const path of [plist, folder, app]) if (existsSync(path)) rmSync(path, { recursive: true, force: true });
  if (process.platform === 'darwin') spawn('launchctl', ['bootout', `gui/${userInfo().uid}/${product.id}`], { detached: true, stdio: 'ignore' }).unref(); // ends this program too
}

export const tell = (title, words) => { if (process.env.MCP_RELAY_SHOW_NOTHING) return console.error(words); spawn('osascript', ['-e', 'on run a', '-e', 'display dialog (item 2 of a) with title (item 1 of a) buttons {"OK"}', '-e', 'end run', title, words], { detached: true, stdio: 'ignore' }).unref(); };
