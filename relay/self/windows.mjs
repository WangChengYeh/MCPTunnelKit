// Windows' part: opened once, it puts itself in this user's own folder, starts after login from now on, stands in the Start menu and among the
// installed apps, and opens its page. No administrator is asked: nothing outside this user's own folders and registry is touched.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ask, call, leave, packed, quit, started } from './place.mjs';
import { Said } from './words.mjs';

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', APPS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
export function places(product, env = process.env, home = homedir()) {
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local'), roaming = env.APPDATA || join(home, 'AppData', 'Roaming'), place = join(local, 'Programs', product.title);
  return { place, app: join(place, `${product.title}.exe`), folder: join(local, product.title), link: join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${product.title}.lnk`) };
}
export const folder = (product) => places(product).folder;
// Windows' own programs by their whole path: a bare name would first be looked for beside the download
const SYSTEM = join(process.env.SystemRoot || 'C:\\Windows', 'System32'), REG = join(SYSTEM, 'reg.exe'), SHELL = join(SYSTEM, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const shell = (script, env) => call(SHELL, '-NoProfile', '-NonInteractive', '-Command', script, { env: { ...process.env, ...env }, cwd: tmpdir() }); // names go beside the script, never as part of it

export async function install({ product, version, pageUrl, program = process.execPath }) {
  packed(program);
  const { place, app, link } = places(product);
  if (program.toLowerCase() !== app.toLowerCase()) { // a newer one, or the first
    mkdirSync(place, { recursive: true });
    cpSync(program, `${app}.new`);
    try { unlinkSync(`${app}.new:Zone.Identifier`); } catch { /* it had none */ } // Windows asked about the download when it was opened; the copy is the same
    await quit(pageUrl);
    if (existsSync(app)) renameSync(app, `${app}.${Date.now()}.old`); // Windows lets go of a program's name while it still runs, not of the file
    renameSync(`${app}.new`, app);
  }
  const values = [[RUN, product.id, `"${app}" stay`], ...Object.entries({ DisplayName: product.title, DisplayVersion: version, DisplayIcon: app, InstallLocation: place, UninstallString: `"${app}" remove` }).map(([k, v]) => [`${APPS}\\${product.id}`, k, v])];
  for (const [at, name, value] of values) if (!(await call(REG, 'add', at, '/v', name, '/t', 'REG_SZ', '/d', value, '/f')).ok) throw new Said('沒辦法設定登入時啟動', 'It could not be set to start at login');
  for (const name of ['NoModify', 'NoRepair']) await call(REG, 'add', `${APPS}\\${product.id}`, '/v', name, '/t', 'REG_DWORD', '/d', '1', '/f');
  await shell('$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:RELAY_LINK);$s.TargetPath=$env:RELAY_APP;$s.Save()', { RELAY_LINK: link, RELAY_APP: app });
  if (!(await ask(pageUrl()))) leave(app, ['stay'], { cwd: place });
  open(await started(pageUrl));
  for (const old of readdirSync(place)) if (old.endsWith('.old')) try { rmSync(join(place, old)); } catch { /* it still runs: the next time */ }
}

export async function remove({ product, folder, pageUrl }) {
  const { place, link } = places(product);
  await call(REG, 'delete', RUN, '/v', product.id, '/f'); await call(REG, 'delete', `${APPS}\\${product.id}`, '/f');
  if (pageUrl) await quit(pageUrl); // asked from outside the relay: Windows' own list of apps
  for (const path of [link, folder]) rmSync(path, { recursive: true, force: true });
  if (existsSync(place)) await shell("Start-Process -WindowStyle Hidden $PSHOME\\powershell.exe '-NoProfile -NonInteractive -Command for($i=0;$i -lt 60 -and (Test-Path -LiteralPath $env:RELAY_PLACE);$i++){Start-Sleep -Milliseconds 500;Remove-Item -LiteralPath $env:RELAY_PLACE -Recurse -Force -ErrorAction SilentlyContinue}'", { RELAY_PLACE: place }); // a program that runs cannot take away its own file: one that goes on after it does
}

const open = (url) => { if (!process.env.MCP_RELAY_SHOW_NOTHING) leave(join(SYSTEM, 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]); };
export async function tell(title, words) { // Windows' own small window; waits until it is closed
  if (process.env.MCP_RELAY_SHOW_NOTHING || !process.versions.bun) return console.error(words);
  const { dlopen, ptr } = await import('bun:ffi'), wide = (text) => ptr(Buffer.from(`${text}\0`, 'utf16le'));
  dlopen(join(SYSTEM, 'user32.dll'), { MessageBoxW: { args: ['ptr', 'ptr', 'ptr', 'u32'], returns: 'i32' } }).symbols.MessageBoxW(null, wide(words), wide(title), 0x10040);
}
