// The relay for somebody's own computer, one program:
//   opened (on a Mac, twice clicked)   puts itself in place, starts at login from now on, opens its page
//   run                                the relay itself; the page is at 127.0.0.1 only and never goes through the tunnel
//   run --at https://…  --port 8080    with an https address of one's own in front, no page needed: the pairing code is printed
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import product from './product.json' with { type: 'json' };
import { createRelay, openFile } from './home.mjs';
import { createPage } from './page.mjs';
import { connectNgrok } from './ngrok.mjs';
import * as mac from './mac.mjs';
import { RULES, LIMITS } from '../core.mjs';

const args = process.argv.slice(2).filter((a) => !/main\.mjs$/.test(a)), option = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1]; };
const FOLDER = process.env.MCP_RELAY_FOLDER ?? (platform() === 'darwin' ? join(homedir(), 'Library/Application Support', product.title) : join(homedir(), '.mcp-relay'));
const RELAY = Number(option('port') ?? 47810), PAGE = Number(option('page-port') ?? 47811);

/** An address that may be the relay's: https, a name and nothing else. */
export function address(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash && url.hostname.includes('.') ? url.origin : null;
  } catch { return null; }
}

async function run() {
  const settings = await openFile(join(FOLDER, 'settings.json')), file = await openFile(join(FOLDER, 'devices.json'));
  const kept = settings.value, now = { relay: null, tunnel: null, port: 0, wrong: null };
  const make = async (origin) => {
    await now.relay?.close();
    now.relay = createRelay({ origin, app: product.app, webOrigins: [...product.webOrigins, ...(process.env.MCP_RELAY_WEB_ORIGINS?.split(',').filter(Boolean) ?? [])], file,
      rules: testing('MCP_RELAY_TEST_RULES', RULES), limits: testing('MCP_RELAY_TEST_LIMITS', LIMITS) });
    now.port = await now.relay.listen(RELAY);
  };
  const connect = async (way) => {
    now.wrong = null;
    try {
      if (way.kind === 'own') {
        const origin = address(way.at);
        if (!origin) throw new Error('網址要是 https:// 開頭，後面只有名字');
        await now.tunnel?.close(); now.tunnel = null;
        await make(origin);
        kept.way = { kind: 'own', at: origin };
      } else {
        await now.tunnel?.close(); now.tunnel = null;
        now.tunnel = await connectNgrok({ token: way.token, at: way.at, port: RELAY });
        const origin = address(now.tunnel.url);
        if (!origin) throw new Error('ngrok 沒有給網址');
        await make(origin);
        kept.way = { kind: 'ngrok', token: way.token, at: origin };
      }
      await settings.save(kept);
    } catch (error) {
      if (kept.way && way !== kept.way) await connect(kept.way).catch(() => {}); // what worked before goes on
      now.wrong = String(error?.message ?? error).slice(0, 300);
      throw error;
    }
  };

  if (option('at')) {
    await connect({ kind: 'own', at: option('at') });
    if (args.includes('--pair')) console.log(`配對碼（10 分鐘內用一次）：${shown(now.relay.pairing.start())}`);
    console.log(`ready ${now.relay.home.origin} 127.0.0.1:${now.port}`);
    return;
  }
  const page = await createPage({ product, port: PAGE, folder: FOLDER, now, kept, connect, shown, remove: async () => { await now.tunnel?.close(); await now.relay?.close(); await mac.remove({ product, folder: FOLDER }); } });
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 });
  writeFileSync(join(FOLDER, 'page.json'), JSON.stringify({ url: page.url, pid: process.pid }), { mode: 0o600 });
  console.log(`ready page 127.0.0.1:${PAGE}`);
  for (let wait = 5; kept.way && !now.relay; wait = Math.min(wait * 2, 300)) { // at login the network may not be there yet
    try { await connect(kept.way); } catch { await new Promise((r) => setTimeout(r, wait * 1000)); }
  }
}

const shown = (code) => code.match(/.{4}/g).join('-');
const testing = (name, rules) => (process.env[name] ? { ...rules, ...JSON.parse(process.env[name]) } : rules);
const pageUrl = () => { try { return JSON.parse(readFileSync(join(FOLDER, 'page.json'), 'utf8')).url; } catch { return null; } };

if (args[0] === 'run') run().catch((error) => { console.error(String(error?.message ?? error)); process.exit(1); });
else if (platform() === 'darwin') mac.install({ product, folder: FOLDER, pageUrl }).catch((error) => { mac.tell(product.title, String(error?.message ?? error)); process.exit(1); });
else { console.error('用法：run [--at https://你的網址 --port 47810 --pair]'); process.exit(2); }
