// Linux' part: opened once, it puts itself in this user's own folder, starts after login from now on (systemd's user part, or the desktop's own list
// where there is none), stands in the menu of apps, and opens its page. Nobody is asked for a password: nothing outside this user's folders is touched.
import { chmodSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { ask, call, leave, nameOf, packed, quit, started } from './place.mjs';
import { Said } from './words.mjs';

export function places(product, env = process.env, home = homedir()) {
  const own = (name, or) => (env[name]?.startsWith('/') ? env[name] : join(home, or)), data = own('XDG_DATA_HOME', '.local/share'), config = own('XDG_CONFIG_HOME', '.config'), name = nameOf(product);
  return { place: join(data, name), app: join(data, name, name), folder: join(config, name), unit: join(config, 'systemd/user', `${name}.service`), login: join(config, 'autostart', `${product.id}.desktop`), menu: join(data, 'applications', `${product.id}.desktop`), service: `${name}.service` };
}
export const folder = (product) => places(product).folder;
const quoted = (path, dollar) => `"${path.replace(/["\\`]/g, '\\$&').replaceAll('$', dollar).replaceAll('%', '%%')}"`;
export const unit = (product, app) => `[Unit]
Description=${product.title}

[Service]
ExecStart=${quoted(app, '$$$$')} run
Restart=on-failure
RestartSec=10

[Install]
WantedBy=default.target
`;
export const desktop = (product, app, what = '') => `[Desktop Entry]
Type=Application
Name=${product.title}
Exec=${quoted(app, '\\\\$')}${what}
Icon=network-server
Categories=Network;
Terminal=false
`;
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const systemd = async () => (await call('systemctl', '--user', 'show-environment')).ok;

export async function install({ product, pageUrl, program = process.execPath }) {
  packed(program);
  const at = places(product), { app } = at, by = await systemd();
  if (program !== app) { // a newer one, or the first
    mkdirSync(at.place, { recursive: true }); cpSync(program, `${app}.new`); chmodSync(`${app}.new`, 0o755);
    if (by) await call('systemctl', '--user', 'stop', at.service);
    await quit(pageUrl); renameSync(`${app}.new`, app);
  }
  write(at.menu, desktop(product, app));
  if (by) {
    rmSync(at.login, { force: true }); write(at.unit, unit(product, app)); await call('systemctl', '--user', 'daemon-reload');
    if (!(await call('systemctl', '--user', 'enable', '--now', at.service)).ok) throw new Said('沒辦法設定登入時啟動', 'It could not be set to start at login');
  } else { write(at.login, desktop(product, app, ' stay')); if (!(await ask(pageUrl()))) leave(app, ['stay'], { cwd: at.place }); }
  const url = await started(pageUrl);
  if (process.stdout.isTTY) console.log(`裝好了，登入後會自己啟動。設定頁，只有這台電腦打得開：\nInstalled. It starts by itself after you log in. Settings, on this computer only:\n${url}`);
  if (!process.env.MCP_RELAY_SHOW_NOTHING && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) leave('xdg-open', [url]);
}

export async function remove({ product, folder, pageUrl }) {
  const at = places(product), by = existsSync(at.unit) && await systemd();
  if (by) await call('systemctl', '--user', 'disable', at.service);
  if (pageUrl) { if (by) await call('systemctl', '--user', 'stop', at.service); await quit(pageUrl); }
  for (const path of [at.unit, at.login, at.menu, folder, at.place]) rmSync(path, { recursive: true, force: true });
  if (by) await call('systemctl', '--user', 'daemon-reload');
}

export const tell = (title, words) => { console.error(words); if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) leave('notify-send', [title, words]); };
