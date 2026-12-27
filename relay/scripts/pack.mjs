// Makes the personal relay as others download it: one file to open, with everything inside (no Node, Python or ngrok to install).
//   node scripts/pack.mjs [--product products/yoga-3d-city.json] [--os mac|windows|linux] [--arch arm64|x64]
// Any computer can make any of them, but only Windows can give Windows' its icon and only a Mac can sign the Mac's: with MAC_SIGN_ID (a "Developer ID Application" certificate) for giving to
// others, else only for this Mac. scripts/notarize-mac.sh then has Apple look at it, so that other Macs open it without a warning.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { nameOf } from '../self/place.mjs';

const option = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const ROOT = resolve(import.meta.dirname, '..'), OS = { mac: 'darwin', windows: 'win32', linux: 'linux' };
const os = option('os', Object.keys(OS).find((k) => OS[k] === process.platform)), arch = option('arch', os === 'windows' ? 'x64' : process.arch), product = JSON.parse(readFileSync(resolve(option('product', join(ROOT, 'self/product.json')))));
const about = JSON.parse(readFileSync(join(ROOT, 'package.json'))), run = (what, args, more = {}) => execFileSync(what, args, { stdio: 'inherit', ...more });
if (!OS[os] || !['arm64', 'x64'].includes(arch) || !/^[\w .-]{2,40}$/.test(product.title) || !/^[\w.-]+$/.test(product.id)) throw new Error('os, arch, title or id');
if (os === 'windows' && arch !== 'x64') throw new Error('Windows on ARM runs the x64 one');

const out = join(ROOT, 'build', `${os}-${arch}`), work = mkdtempSync(join(tmpdir(), 'pack-')) /* away from the packages for tests */, named = `${nameOf(product)}-${about.version}-${os}-${arch}`, inside = join(out, `${product.title}.app`, 'Contents');
const program = { mac: join(inside, 'MacOS', 'relay'), windows: join(out, `${named}.exe`), linux: join(out, nameOf(product)) }[os];
rmSync(out, { recursive: true, force: true });
for (const folder of [dirname(program), ...(os === 'mac' ? [join(inside, 'Resources')] : [])]) mkdirSync(folder, { recursive: true });
for (const what of ['core.mjs', 'self', 'client', 'package.json', 'package-lock.json']) cpSync(join(ROOT, what), join(work, what), { recursive: true });
writeFileSync(join(work, 'self/product.json'), JSON.stringify(product));
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${OS[os]}`, `--cpu=${arch}`, ...(os === 'linux' ? ['--libc=glibc'] : [])], { cwd: work, shell: process.platform === 'win32' });
const theirs = `ngrok-${OS[os]}-${arch}${{ windows: '-msvc', linux: '-gnu' }[os] ?? ''}`, all = join(work, 'node_modules/@ngrok'); // ngrok's own part for this one kind of computer, and no other
for (const name of readdirSync(all)) if (name.startsWith('ngrok-') && name !== theirs) rmSync(join(all, name), { recursive: true });
if (!readdirSync(all).includes(theirs)) throw new Error(`no ${theirs}`);
if (os === 'windows') writeFileSync(join(all, theirs, 'ngrok.win32-x64-msvc.node'), gunzipSync(readFileSync(join(ROOT, 'self/windows/ngrok.node.gz')))); // scripts/ngrok-windows.sh says why
const target = `bun-${os === 'mac' ? 'darwin' : os}-${arch}${arch === 'x64' && os !== 'mac' ? '-baseline' : ''}`; // baseline: computers from before 2013 too
run(join(ROOT, 'node_modules/bun/bin/bun.exe'), ['build', '--compile', '--minify', `--target=${target}`, '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig', // a file that lies beside it in Downloads has no say
  ...(os === 'windows' ? ['--windows-hide-console', ...(process.platform === 'win32' ? [`--windows-icon=${join(ROOT, 'self/windows/icon.ico')}`, `--windows-title=${product.title}`, `--windows-description=${product.title}`, `--windows-version=${about.version}.0`] : [])] : []),
  join(work, 'self/main.mjs'), '--outfile', program], { cwd: work });
rmSync(work, { recursive: true });
if (os === 'windows' && readFileSync(program).includes('VCRUNTIME140.dll')) throw new Error('a fresh Windows could not open it');

let file = program;
if (os !== 'windows') chmodSync(program, 0o755);
if (os === 'linux') { file = join(out, `${named}.tar.gz`); run('tar', ['-czf', file, '-C', out, basename(program)]); }
if (os === 'mac') {
  const app = dirname(inside); file = null;
  copyFileSync(join(ROOT, 'self/mac/icon.icns'), join(inside, 'Resources/icon.icns'));
  writeFileSync(join(inside, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries({ CFBundleIdentifier: product.id, CFBundleName: product.title, CFBundleDisplayName: product.title, CFBundleExecutable: 'relay', CFBundleIconFile: 'icon', CFBundlePackageType: 'APPL', CFBundleInfoDictionaryVersion: '6.0', CFBundleShortVersionString: about.version, CFBundleVersion: about.version, LSMinimumSystemVersion: '13.0' }).map(([k, v]) => `<key>${k}</key><string>${v}</string>`).join('\n')}
<key>LSUIElement</key><true/>
</dict></plist>
`);
  if (process.platform === 'darwin') {
    const id = process.env.MAC_SIGN_ID; file = join(out, `${named}.zip`);
    run('codesign', ['--force', '--options', 'runtime', ...(id ? ['--timestamp'] : []), '--entitlements', join(ROOT, 'self/mac/entitlements.plist'), '--sign', id || '-', app]);
    run('codesign', ['--verify', '--strict', app]);
    run('ditto', ['-c', '-k', '--keepParent', app, file]);
  }
}
if (file) writeFileSync(`${file}.sha256`, `${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${basename(file)}\n`);
console.log(file ?? dirname(inside));
