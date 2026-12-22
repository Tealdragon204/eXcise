'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createPortions } = require('./load')(['background/portions.js'], ['createPortions']);
const ids = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

function setup(size = 10, wait = 5000) {
  const x = { t: 1e9, size, wait, opened: 0 }, timers = [];
  x.pass = async ms => { x.t += ms; for (const t of timers.splice(0)) if (t.at <= x.t) await t.done(); else timers.push(t); await new Promise(r => setImmediate(r)); };
  const P = createPortions({ now: () => x.t, sleep: ms => new Promise(done => timers.push({ at: x.t + ms, done })), size: () => x.size, wait: () => x.wait, onOpen: () => { x.opened++; } });
  return { x, P, stop: list => P.look(list).stop };
}

test('the feed ends after the chosen number of posts, however they come in', () => {
  const { stop } = setup();
  assert.equal(stop(ids(1, 4)), null);
  assert.equal(stop(ids(3, 10)), null);
  assert.equal(stop(ids(8, 14)), '11');
  assert.equal(stop(ids(1, 5)), null);   // scrolled back up: seen ones stay
  assert.equal(stop(ids(8, 14)), '11');
});
test('reloading, another tab or "Show new posts" do not get around it', () => {
  const { stop } = setup();
  stop(ids(1, 10));
  assert.equal(stop(ids(50, 60)), '50');
  assert.equal(stop(['99', ...ids(1, 10)]), '99');
});
test('more comes only after the wait, once, however often the button is pressed', async () => {
  const { x, P, stop } = setup();
  stop(ids(1, 11));
  P.more(); await x.pass(3000); P.more();
  assert.deepEqual([stop(ids(1, 11)), P.look([]).readyAt], ['11', 1e9 + 5000]);
  await x.pass(2000);
  assert.deepEqual([stop(ids(1, 20)), stop(ids(15, 25)), x.opened, P.look([]).readyAt], [null, '21', 1, 0]);
  await x.pass(60_000);
  assert.equal(stop(ids(15, 25)), '21');
});
test('the button does nothing while there are posts left', async () => {
  const { x, P, stop } = setup();
  stop(ids(1, 5));
  P.more(); await x.pass(5000);
  assert.equal(stop(ids(1, 12)), '11');
});
test('after half an hour without new posts it starts afresh; looking at the end in the meantime changes nothing', async () => {
  const { x, stop } = setup();
  stop(ids(1, 11));
  await x.pass(29 * 60_000);
  assert.equal(stop(ids(1, 11)), '11');
  await x.pass(60_000);
  assert.equal(stop(ids(11, 20)), null);
});
test('switched off nothing ends; a new number counts from now', () => {
  const { x, stop } = setup(0);
  assert.equal(stop(ids(1, 500)), null);
  x.size = 10;
  assert.equal(stop(ids(501, 520)), '511');
  x.size = 20;
  assert.equal(stop(ids(501, 560)), '521');
});
test('posts the user already scrolled past are never too many, but do count while there are some left', () => {
  const { x, P, stop } = setup();
  stop(ids(31, 38));
  assert.equal(P.look(ids(29, 38), 10).stop, null);   // the last two
  assert.equal(P.look(ids(20, 30), 11).stop, null);
  assert.equal(P.look(ids(35, 45), 4).stop, '39');
  assert.equal(P.look(['99', ...ids(20, 30)], 0).stop, '99');
});
