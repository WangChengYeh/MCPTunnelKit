// Makes the Mac app of a relay of one's own: one file a person opens twice, with everything inside (no Node, Python or ngrok to install).
//   node scripts/pack-mac.mjs [--product products/yoga-3d-city.json] [--arch arm64|x64]
// On a Mac it is signed too: with MAC_SIGN_ID (a "Developer ID Application" certificate) for giving to others, else only for this Mac.
// scripts/notarize-mac.sh then has Apple look at it, so that other Macs open it without a warning.
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const option = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const ROOT = resolve(import.meta.dirname, '..'), arch = option('arch', process.arch), product = JSON.parse(readFileSync(resolve(option('product', join(ROOT, 'self/product.json')))));
const about = JSON.parse(readFileSync(join(ROOT, 'package.json'))), run = (what, args, more = {}) => execFileSync(what, args, { stdio: 'inherit', ...more });
if (!['arm64', 'x64'].includes(arch) || !/^[\w .-]{2,40}$/.test(product.title) || !/^[\w.-]+$/.test(product.id)) throw new Error('arch, title or id');

const out = join(ROOT, 'build', `mac-${arch}`), work = join(out, 'work'), app = join(out, `${product.title}.app`), inside = join(app, 'Contents'), program = join(inside, 'MacOS', 'relay');
rmSync(out, { recursive: true, force: true });
for (const folder of [work, join(inside, 'MacOS'), join(inside, 'Resources')]) mkdirSync(folder, { recursive: true });
for (const what of ['core.mjs', 'self', 'client', 'package.json', 'package-lock.json']) cpSync(join(ROOT, what), join(work, what), { recursive: true });
writeFileSync(join(work, 'self/product.json'), JSON.stringify(product));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
run(npm, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--os=darwin', `--cpu=${arch}`], { cwd: work });
rmSync(join(work, 'node_modules/@ngrok/ngrok-darwin-universal'), { recursive: true, force: true }); // both kinds of Mac in one: twice the size, and each has its own
run(join(ROOT, 'node_modules/.bin/bun'), ['build', '--compile', '--minify', `--target=bun-darwin-${arch}`, join(work, 'self/main.mjs'), '--outfile', program], { cwd: work });
chmodSync(program, 0o755);
cpSync(join(ROOT, 'self/mac/icon.icns'), join(inside, 'Resources/icon.icns'));
writeFileSync(join(inside, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries({ CFBundleIdentifier: product.id, CFBundleName: product.title, CFBundleDisplayName: product.title, CFBundleExecutable: 'relay', CFBundleIconFile: 'icon', CFBundlePackageType: 'APPL', CFBundleInfoDictionaryVersion: '6.0', CFBundleShortVersionString: about.version, CFBundleVersion: about.version, LSMinimumSystemVersion: '13.0' }).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('\n')}
<key>LSUIElement</key><true/>
</dict></plist>
`);
rmSync(work, { recursive: true });
if (process.platform === 'darwin') {
  const id = process.env.MAC_SIGN_ID;
  run('codesign', ['--force', '--options', 'runtime', ...(id ? ['--timestamp'] : []), '--entitlements', join(ROOT, 'self/mac/entitlements.plist'), '--sign', id || '-', app]);
  run('codesign', ['--verify', '--strict', app]);
  run('ditto', ['-c', '-k', '--keepParent', app, join(out, `${product.title.replaceAll(' ', '-')}-${about.version}-${arch}.zip`)]);
}
console.log(app);
