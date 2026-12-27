// Each system's part that can be looked at anywhere; the rest is tried on real ones by scripts/try.mjs in .github/workflows/relay.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as mac from '../self/mac.mjs';
import * as linux from '../self/linux.mjs';
import * as windows from '../self/windows.mjs';
import { packed } from '../self/place.mjs';
import product from '../products/yoga-3d-city.json' with { type: 'json' };

test('Mac: only this user\'s own folders, and a name is only a name', () => {
  const at = mac.places(product, '/Users/me'); assert.equal(at.app, '/Users/me/Applications/Yoga 3D City Relay.app'); assert.equal(at.agent, '/Users/me/Library/LaunchAgents/com.wangchengyeh.yoga3dcity.relay.plist');
  const plist = mac.agent(product, '/Users/a&b<c/x'); assert.ok(plist.includes('/Users/a&amp;b&lt;c/x')); assert.match(plist, /<key>RunAtLoad<\/key><true\/>/); assert.match(plist, /<string>run<\/string>/);
});

test('Linux: only this user\'s own folders, and a name is only a name', () => {
  const at = linux.places(product, {}, '/home/me'); for (const path of Object.values(at).filter((x) => x.includes('/'))) assert.ok(path.startsWith('/home/me/.local/share/') || path.startsWith('/home/me/.config/'), path);
  assert.equal(at.app, '/home/me/.local/share/yoga-3d-city-relay/yoga-3d-city-relay'); assert.equal(linux.places(product, { XDG_CONFIG_HOME: '/x' }, '/home/me').folder, '/x/yoga-3d-city-relay'); assert.equal(linux.places(product, { XDG_CONFIG_HOME: 'not/whole' }, '/home/me').folder, '/home/me/.config/yoga-3d-city-relay');
  assert.match(linux.unit(product, '/home/a $b%c/x'), /^ExecStart="\/home\/a \$\$b%%c\/x" run$/m); assert.match(linux.unit(product, '/x'), /^Restart=on-failure$/m);
  assert.match(linux.desktop(product, '/home/a $b%c/x', ' stay'), /^Exec="\/home\/a \\\\\$b%%c\/x" stay$/m);
});

test('Windows: only this user\'s own folders', () => {
  const at = windows.places(product, { LOCALAPPDATA: 'L', APPDATA: 'R' }, 'H'); assert.match(at.app, /^L.Programs.Yoga 3D City Relay.Yoga 3D City Relay\.exe$/); assert.match(at.folder, /^L.Yoga 3D City Relay$/); assert.match(at.link, /^R.Microsoft.Windows.Start Menu.Programs.Yoga 3D City Relay\.lnk$/);
  assert.notEqual(at.folder, at.place);
});

test('the source alone does not put itself in place', () => { for (const x of ['/usr/bin/node', '/x/bun', 'node.exe']) assert.throws(() => packed(x), /run/); assert.equal(packed('/x/relay'), '/x/relay'); });
