import test from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './rules.mjs';
import { ai, cloud, wait } from './relays.mjs';

rules(cloud, (at) => {
  test('a device whose object fell asleep is asked on the same line', async () => {
    const one = await at.dev(), claude = await ai(at.relay).login((await one.client.code()).code), id = one.kept.key.split('.')[0], { code } = await one.client.code();
    for (let i = 0; i < 3; i++) {
      await at.relay.mf.unsafeEvictDurableObject('relay', 'DeviceHome', { name: id, webSockets: 'hibernate' });
      assert.deepEqual(await claude.tool(), { words: 'here is one', wrong: false });
    }
    assert.equal(one.Socket.lines.length, 1); assert.ok(one.client.state().up);
    await at.relay.mf.unsafeEvictDurableObject('relay', 'DeviceHome', { name: id, webSockets: 'hibernate' });
    assert.equal((await (await ai(at.relay).login(code)).tool()).wrong, false); // a login code shown before it slept is still good
    await at.relay.mf.unsafeEvictDurableObject('relay', 'DeviceHome', { name: id, webSockets: 'hibernate' });
    one.Socket.lines[0].send('ping'); await wait(100); assert.ok(one.client.state().up);
    one.client.off(); await wait(100); assert.match((await claude.tool()).words, /現在連不到/);
  });
});
