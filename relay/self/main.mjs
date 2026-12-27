// The relay for somebody's own computer, one program:
//   opened (twice clicked)             puts itself in place, starts at login from now on, opens its page
//   run                                the relay itself; the page is at 127.0.0.1 only and never goes through the tunnel
//   run --at https://…  --port 8080    with an https address of one's own in front, no page needed: the pairing code is printed
//   remove                             takes all of it away again, as the page's last button does
//   stay                               run, and run again if it falls over: where no system does that
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { platform } from 'node:os';
import { join } from 'node:path';
import product from './product.json' with { type: 'json' };
import about from '../package.json' with { type: 'json' };
import { createRelay, openFile } from './home.mjs';
import { createPage } from './page.mjs';
import { connectNgrok } from './ngrok.mjs';
import * as mac from './mac.mjs';
import * as windows from './windows.mjs';
import * as linux from './linux.mjs';
import { stay } from './place.mjs';
import { Said, wordsOf } from './words.mjs';
import { RULES, LIMITS } from '../core.mjs';

const args = process.argv.slice(2).filter((a) => !/main\.mjs$/.test(a)), option = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1]; };
const here = { darwin: mac, win32: windows }[platform()] ?? linux, FOLDER = process.env.MCP_RELAY_FOLDER ?? here.folder(product);
const RELAY = Number(option('port') ?? product.ports[0]), PAGE = Number(option('page-port') ?? product.ports[1]);

/** An address that may be the relay's: https, a name and nothing else. */
export function address(value) {
  if (process.env.MCP_RELAY_TEST && /^http:\/\/127\.0\.0\.1:\d+$/.test(value)) return value; // a simulator on this computer
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash && url.hostname.includes('.') ? url.origin : null;
  } catch { return null; }
}

async function run() {
  const settings = await openFile(join(FOLDER, 'settings.json')), file = await openFile(join(FOLDER, 'devices.json'));
  const kept = settings.value, now = { relay: null, tunnel: null, port: 0, wrong: null };
  const make = async (origin, port) => {
    const relay = createRelay({ origin, app: product.app, webOrigins: [...product.webOrigins, ...(process.env.MCP_RELAY_WEB_ORIGINS?.split(',').filter(Boolean) ?? [])], file,
      rules: testing('MCP_RELAY_TEST_RULES', RULES), limits: testing('MCP_RELAY_TEST_LIMITS', LIMITS) });
    try { now.port = await relay.listen(port); } catch { throw new Said(`127.0.0.1:${port} 被別的程式用掉了，關掉它再試一次`, `Another program is using 127.0.0.1:${port}. Close it and try again`); }
    now.relay = relay;
  };
  const stop = async () => { const { relay, tunnel } = now; now.relay = now.tunnel = null; await tunnel?.close(); await relay?.close(); };
  let turn = Promise.resolve(); const connect = (way) => (turn = turn.catch(() => {}).then(() => reach(way))); // one after another
  const reach = async (way) => {
    now.wrong = null;
    try {
      if (way.kind === 'own') {
        const origin = address(way.at);
        if (!origin) throw new Said('網址要是 https:// 開頭，後面只有名字', 'The address must be https:// and a name, nothing after it');
        await stop(); await make(origin, RELAY);
        kept.way = { kind: 'own', at: origin };
      } else {
        await stop();
        const port = await free(RELAY); // the tunnel's own business, so any will do
        now.tunnel = await connectNgrok({ token: way.token, at: way.at, port });
        const origin = address(now.tunnel.url);
        if (!origin) throw new Said('ngrok 沒有給網址', 'ngrok gave no address');
        await make(origin, port);
        kept.way = { kind: 'ngrok', token: way.token, at: origin };
      }
      await settings.save(kept);
    } catch (error) {
      await stop();
      if (kept.way && way !== kept.way) await reach(kept.way).catch(() => {}); // what worked before goes on
      now.wrong = wordsOf(error);
      throw error;
    }
  };

  if (option('at')) {
    await connect({ kind: 'own', at: option('at') });
    if (args.includes('--pair')) console.log(`配對碼，10 分鐘內用一次 / Pairing code, once within 10 minutes: ${shown(now.relay.pairing.start())}`);
    console.log(`ready ${now.relay.home.origin} 127.0.0.1:${now.port}`);
    return;
  }
  const page = await createPage({ product, port: PAGE, relayPort: RELAY, now, kept, connect, shown, quit: stop, remove: async () => { await stop(); await take(); } });
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 });
  writeFileSync(join(FOLDER, 'page.json'), JSON.stringify({ url: page.url, pid: process.pid }), { mode: 0o600 });
  console.log(`ready page ${new URL(page.url).host}`);
  if (process.stdout.isTTY) console.log(`設定頁，只有這台電腦打得開 / Settings, on this computer only: ${page.url}`); // it holds the page's secret: to the person, not to a log
  for (let wait = 5; ;) { // at login the network may not be there yet, and it may go while somebody changes the address
    await turn.catch(() => {});
    if (kept.way && !now.relay) { try { await connect(kept.way); wait = 5; } catch { wait = Math.min(wait * 2, 300); } }
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

const free = (port) => new Promise((done, fail) => { const s = createServer(); s.once('error', () => (port ? free(0).then(done, fail) : fail(new Error('no port')))); s.listen(port, '127.0.0.1', () => { const got = s.address().port; s.close(() => done(got)); }); });
const shown = (code) => code.match(/.{4}/g).join('-');
const testing = (name, rules) => (process.env[name] ? { ...rules, ...JSON.parse(process.env[name]) } : rules);
const take = (more) => (process.env.MCP_RELAY_FOLDER ? rmSync(FOLDER, { recursive: true, force: true }) : here.remove({ product, folder: FOLDER, ...more })); // one with a folder of its own was never put in place
const pageUrl = () => { try { return JSON.parse(readFileSync(join(FOLDER, 'page.json'), 'utf8')).url; } catch { return null; } };

if (args[0] === 'run') run().catch((error) => { console.error(String(error?.message ?? error)); process.exit(1); });
else if (args[0] === 'stay') stay();
else if (args[0] === 'remove') told(Promise.resolve(take({ pageUrl })).then(() => here.tell(product.title, '已經從這台電腦移除。\nIt is removed from this computer.')));
else if (!args.length) told(here.install({ product, version: about.version, folder: FOLDER, pageUrl }));
else { console.error('用法 / Usage: [run [--at https://relay.example.com --port 47810 --pair] | remove]'); process.exit(2); }

function told(work) { work.then(() => process.exit(0), async (error) => { await here.tell(product.title, String(error?.message ?? error)); process.exit(1); }); }
