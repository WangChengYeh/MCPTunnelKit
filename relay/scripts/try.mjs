// Tries the packed program on a real computer as a person would: opened, there after login, back after it falls over, opened again, a newer one opened
// over it, taken away. Leaves nothing behind. Not where somebody already uses it: then it touches nothing.
//   node scripts/try.mjs path/to/the/program [--product products/yoga-3d-city.json]
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import * as mac from '../self/mac.mjs';
import * as linux from '../self/linux.mjs';
import * as windows from '../self/windows.mjs';
import { ask, wait } from '../self/place.mjs';

const option = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const ROOT = resolve(import.meta.dirname, '..'), program = resolve(process.argv[2]), product = JSON.parse(readFileSync(resolve(option('product') ?? join(ROOT, 'self/product.json')))), os = process.platform;
const here = { darwin: mac, win32: windows }[os] ?? linux, at = here.places(product), folder = here.folder(product), installed = os === 'darwin' ? join(at.app, 'Contents/MacOS/relay') : at.app;
const its = [at.app, at.place, at.agent, at.unit, at.login, at.menu, at.link, folder].filter(Boolean), env = { ...process.env, MCP_RELAY_SHOW_NOTHING: '1' };
const quiet = (...a) => { try { return execFileSync(a[0], a.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
const systemd = os === 'linux' && Boolean(quiet('systemctl', '--user', 'show-environment'));
const must = (ok, what) => { if (ok) return console.log(`ok   ${what}`); console.log(`FAILED ${what}`); for (const x of its) console.log(existsSync(x) ? 'there' : 'not there', x); if (os === 'darwin') console.log(login().slice(0, 3000)); process.exit(1); };
const until = async (is, seconds = 40) => { for (let i = 0; i < seconds * 4; i++) { if (await is()) return true; await wait(250); } return false; };
const page = () => { try { return JSON.parse(readFileSync(join(folder, 'page.json'), 'utf8')); } catch { return {}; } }, answers = async () => Boolean(await ask(page().url));
const said = join(tmpdir(), `said-${process.pid}`); // a file: a pipe would stay open for as long as what was started lives
const open = (what, ...args) => { const to = openSync(said, 'w'), { status, error } = spawnSync(what, args, { env, stdio: ['ignore', to, to], timeout: 120000 }); closeSync(to); if (status !== 0) console.log(status, error ?? '', readFileSync(said, 'utf8')); rmSync(said, { force: true }); return status === 0; };
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', LISTED = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${product.id}`;
const login = () => ({ darwin: () => quiet('launchctl', 'print', `gui/${process.getuid?.()}/${product.id}`), win32: () => quiet('reg.exe', 'query', RUN, '/v', product.id) }[os] ?? (() => (systemd ? /^enabled/.test(quiet('systemctl', '--user', 'is-enabled', at.service)) : existsSync(at.login))))();
const all = (url, wish) => fetch(new URL('/do', url), { method: 'POST', headers: { 'x-pass': url.split('#')[1] }, body: JSON.stringify(wish) }).then((r) => r.json());
const running = () => (os === 'win32' ? quiet('tasklist', '/fi', `imagename eq ${basename(at.app)}`, '/fo', 'csv', '/nh').includes(basename(at.app)) : Boolean(quiet('pgrep', '-f', installed)));

if (its.some(existsSync) || login()) { console.log('It is on this computer already: nothing touched'); process.exit(2); }
console.log(os, process.arch, systemd ? 'systemd' : '');
const mine = mkdtempSync(join(tmpdir(), 'a download ')), app = os === 'darwin' ? /^(.*\.app)\//.exec(program)[1] : program, copy = join(mine, basename(app)); cpSync(app, copy, { recursive: true }); // as it lies in Downloads
const MARK = ':Zone.Identifier'; if (os === 'win32') writeFileSync(copy + MARK, '[ZoneTransfer]\r\nZoneId=3\r\n');
const download = os === 'darwin' ? join(copy, 'Contents/MacOS/relay') : copy;

must(open(download), 'opened');
must(existsSync(installed) && Boolean(login()), 'in its place, and starts after login');
must(await answers(), 'its page answers');
const first = page(); process.kill(first.pid, 'SIGKILL');
must(await until(async () => page().pid !== first.pid && await answers()), 'back by itself after it fell over');
const second = page(); must(open(installed) && page().pid === second.pid, 'opened again: the same one, not a second');
must((await all(second.url, { do: 'own', at: 'https://made-up.app' })).mcp === 'https://made-up.app/mcp', 'takes an address');
const ngrok = (await all(second.url, { do: 'ngrok', token: 'made-up-token-that-nobody-has-00' })).wrong ?? ''; must(/不認得|does not know|連不上|cannot be reached/.test(ngrok), `ngrok’s part is in it, and says: ${ngrok}`); // the address before it goes on
must(open(download) && page().pid !== second.pid && await until(answers), 'a newer one opened over it takes its place');
must(await until(async () => (await ask(page().url))?.at === 'https://made-up.app'), 'and keeps the address');
if (os === 'win32') { must(!existsSync(installed + MARK), 'Windows does not ask about it again'); must(quiet('reg.exe', 'query', LISTED).includes('UninstallString'), 'among the installed apps'); must(await until(() => existsSync(at.link)), 'in the Start menu'); }
if (os === 'linux') must(existsSync(at.menu), 'in the menu of apps');
await all(page().url, { do: 'remove' });
const gone = () => !its.some(existsSync) && !login() && !running();
must(await until(gone), 'removed by its page: nothing left');
if (os !== 'darwin') { // Windows' own list of apps, a terminal on Linux
  must(open(download) && await until(answers), 'opened once more');
  must(open(installed, 'remove') && await until(gone), 'removed from outside: nothing left');
}
if (os === 'win32') { // what a person sees: its small window, and nothing else
  const shown = spawn(download, ['remove'], { stdio: 'ignore' }), title = () => quiet('powershell.exe', '-NoProfile', '-Command', `(Get-Process -Id ${shown.pid}).MainWindowTitle`).trim();
  must(await until(() => title() === product.title, 20), 'says so in a window'); shown.kill();
}
rmSync(mine, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); // Windows lets go of a file a little later
