// The hosted relay's settings for one app, from the same product file as its Mac program:
//   node scripts/cloud-config.mjs products/yoga-3d-city.json [--enrol open] [--origin https://…] [--name relay]
// Writes build/cloudflare/wrangler.json and says how to put it up. Puts nothing up itself.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..'), option = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const product = JSON.parse(readFileSync(resolve(process.argv[2]))), base = JSON.parse(readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$|(?<=[,{}\]"])\s*\/\/.*$/gm, ''));
const out = join(ROOT, 'build/cloudflare'), enrol = option('enrol', 'closed'); if (!['open', 'closed'].includes(enrol)) throw new Error('--enrol open | closed');
Object.assign(base, { $schema: undefined, name: option('name', product.cloud ?? product.id.split('.').slice(-2).join('-')).toLowerCase(), main: relative(out, join(ROOT, 'cloudflare/worker.mjs')) });
Object.assign(base.vars, { APP_NAME: product.app.name, APP_CONSENT: product.app.consent.zh, APP_CONSENT_EN: product.app.consent.en, WEB_ORIGINS: product.webOrigins.join(','), ENROL: enrol, ORIGIN: option('origin', '') });
mkdirSync(out, { recursive: true }); writeFileSync(join(out, 'wrangler.json'), JSON.stringify(base, null, 2));
const at = relative(process.cwd(), join(out, 'wrangler.json'));
console.log(`npx wrangler@4 deploy -c ${at}`);
if (enrol === 'closed') console.log(`npx wrangler@4 secret put INVITE -c ${at}`);
