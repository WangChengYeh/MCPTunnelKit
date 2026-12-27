// The Mac's part that can be looked at anywhere; the rest is tried on a real Mac by .github/workflows/relay.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agent, places } from '../self/mac.mjs';
import product from '../products/yoga-3d-city.json' with { type: 'json' };

test('only this user\'s own folders, and a name is only a name', () => {
  const at = places(product, '/Users/me'); assert.equal(at.app, '/Users/me/Applications/Yoga 3D City Relay.app'); assert.equal(at.agent, '/Users/me/Library/LaunchAgents/com.wangchengyeh.yoga3dcity.relay.plist');
  const plist = agent(product, '/Users/a&b<c/x'); assert.ok(plist.includes('/Users/a&amp;b&lt;c/x')); assert.match(plist, /<key>RunAtLoad<\/key><true\/>/); assert.match(plist, /<string>run<\/string>/);
});
