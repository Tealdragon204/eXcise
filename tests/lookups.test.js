'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createLookups } = require('./load')(['background/lookups.js'], ['createLookups']);

// A fake X: a clock that sleep() moves forward, and a limit that behaves like the real one.
function setup({ limit = 50, used = 0, reply } = {}) {
  const x = { t: 0, sent: [], saved: {}, left: limit - used, reset: 900_000 };
  const L = createLookups({
    now: () => x.t,
    sleep: async ms => { x.t += ms; if (x.stopAt && x.t >= x.stopAt) await new Promise(() => {}); },
    save: (h, about) => { x.saved[h] = about; },
    onChange: () => {},
    fetchAbout: async h => {
      if (x.t >= x.reset) { x.left = limit; x.reset = x.t + 900_000; }
      x.sent.push(h);
      const custom = reply?.(h, x);
      if (custom instanceof Error) throw custom;
      if (custom) return { reset: x.reset, remaining: x.left, ...custom };
      if (x.left <= 0) return { status: 429, remaining: 0, reset: x.reset };
      return { status: 200, about: { source: 'Web' }, remaining: --x.left, reset: x.reset };
    },
  });
  return { x, L };
}
const settle = () => new Promise(r => setTimeout(r, 20));

test('urgent accounts first, then the most often seen', async () => {
  const { x, L } = setup();
  L.add('rare', 3); L.add('often', 3); L.add('often', 3); L.add('topic', 2); L.add('urgent', 1);
  await L.run();
  assert.deepEqual(x.sent, ['urgent', 'topic', 'often', 'rare']);
});
test('priority goes up when an account is seen again, never down', async () => {
  const { x, L } = setup();
  L.add('a', 2); L.add('b', 3); L.add('b', 1); L.add('b', 3);
  await L.run();
  assert.deepEqual(x.sent, ['b', 'a']);
});
test('handles differing only in case are one account', async () => {
  const { x, L } = setup();
  L.add('Ann', 3); L.add('ANN', 1);
  await L.run();
  assert.deepEqual(x.sent, ['ann']);
  assert.deepEqual(Object.keys(x.saved), ['ann']);
});
test('keeps 5 lookups of each window for the user', async () => {
  const { x, L } = setup();
  for (let i = 0; i < 60; i++) L.add('u' + i, 1);
  x.stopAt = 800_000;
  L.run(); await settle();
  assert.equal(x.sent.length, 45);
  assert.equal(L.status().remaining, 5);
});
test('carries on after the window resets', async () => {
  const { x, L } = setup();
  for (let i = 0; i < 60; i++) L.add('u' + i, 1);
  await L.run();
  assert.equal(new Set(x.sent).size, 60);
  assert.equal(x.sent.length, 60);
});
test('non-urgent lookups leave 20 for urgent ones until the window is nearly over', async () => {
  const { x, L } = setup();
  for (let i = 0; i < 60; i++) L.add('u' + i, 3);
  x.stopAt = 700_000;
  L.run(); await settle();
  assert.equal(x.sent.length, 30);
});
test('an urgent account does not wait behind paused non-urgent ones', async () => {
  const { x, L } = setup({ used: 30 });
  L.add('warm', 1); await L.run();
  L.add('later', 3); L.add('now', 1);
  x.stopAt = x.t + 60_000;
  L.run(); await settle();
  assert.deepEqual(x.sent, ['warm', 'now']);
});
test('rate limited: waits for the reset and does not lose the account', async () => {
  const { x, L } = setup({ used: 50 });
  L.add('a', 1);
  await L.run();
  assert.deepEqual(x.sent, ['a', 'a']);
  assert.ok(x.t >= 900_000);
  assert.ok(x.saved.a);
});
test('a retired lookup ID stops lookups and says so, keeping the account', async () => {
  let fixed = false;
  const { x, L } = setup({ reply: () => fixed ? null : { status: 404 } });
  L.add('a', 1); L.add('b', 1);
  await L.run();
  assert.equal(x.sent.length, 1);
  assert.equal(L.status().broken, true);
  assert.deepEqual(x.saved, {});
  fixed = true; L.resume(); await L.run();
  assert.deepEqual(Object.keys(x.saved).sort(), ['a', 'b']);
});
test('a network failure is retried, not saved as an answer', async () => {
  let n = 0;
  const { x, L } = setup({ reply: () => n++ ? null : new Error('offline') });
  L.add('a', 1);
  await L.run();
  assert.equal(x.sent.length, 2);
  assert.ok(x.saved.a.source);
});
test('logged out: waits and keeps the account', async () => {
  let n = 0;
  const { x, L } = setup({ reply: () => n++ < 2 ? { status: 401 } : null });
  L.add('a', 1);
  await L.run();
  assert.ok(x.saved.a);
  assert.equal(L.status().broken, false);
});
test('an account X no longer has is saved as having no country', async () => {
  const { x, L } = setup({ reply: () => ({ status: 200, about: null }) });
  L.add('gone', 1);
  await L.run();
  assert.deepEqual({ ...x.saved.gone }, {});
  assert.equal(L.pending().length, 0);
});
test('two runs at once never overlap', async () => {
  const { x, L } = setup();
  L.add('a', 1); L.add('b', 1);
  await Promise.all([L.run(), L.run()]);
  assert.deepEqual(x.sent, ['b', 'a']);   // the newest first
});
test('the waiting list survives a restart', async () => {
  const a = setup(); a.L.add('x', 3); a.L.add('y', 1);
  const b = setup(); b.L.restore(JSON.parse(JSON.stringify(a.L.pending())));
  await b.L.run();
  assert.deepEqual(b.x.sent, ['y', 'x']);
});
test('an account dropped from the list is not looked up', async () => {
  const { x, L } = setup();
  L.add('a', 1); L.drop('A');
  await L.run();
  assert.deepEqual(x.sent, []);
});
test('an urgent account wakes a napping queue at once', async () => {
  const sent = [];
  const L = createLookups({
    now: () => 0, save: () => {}, onChange: () => {},
    sleep: ms => ms > 1000 ? new Promise(() => {}) : Promise.resolve(),   // naps never end by themselves
    fetchAbout: async h => { sent.push(h); return { status: 200, about: {}, remaining: 15, reset: 900_000 }; },
  });
  L.add('first', 1); L.add('later', 3);
  L.run(); await settle();
  assert.deepEqual(sent, ['first']);
  L.add('now', 2); await settle();
  assert.deepEqual(sent, ['first', 'now']);
});

test('an account X keeps refusing is left alone for a day, however often it is seen again', async () => {
  const { x, L } = setup({ reply: h => h === 'bad' ? { status: 500 } : null });
  const asks = () => x.sent.filter(h => h === 'bad').length;
  L.add('bad', 3); L.add('good', 3);
  await L.run();
  assert.deepEqual([asks(), !!x.saved.good], [40, true], 'given up on after 40 refusals, the others looked up');
  L.add('bad', 1); L.add('bad', 3);   // seen again in the feed, as queue() in index.js does
  await L.run();
  assert.equal(asks(), 40, 'not tried again the same day');
  L.add('bad', 0);   // the user opening the account's About page asks at once
  await L.run();
  assert.equal(asks(), 80);
  x.t += 25 * 60 * 60_000;
  L.add('bad', 3); await L.run();
  assert.equal(asks(), 120, 'and a day later it is tried again');
});
test('the waiting list stops growing at 5000, except for urgent accounts', () => {
  const L = createLookups({ now: () => 0, sleep: async () => {}, save() {}, onChange() {}, fetchAbout: async () => ({}) });
  for (let i = 0; i < 5100; i++) L.add('h' + i, 3);
  assert.equal(L.status().waiting, 5000);
  L.add('urgent', 1);
  assert.equal(L.status().waiting, 5001);
});
test('a full list lets newcomers in: first those seen once make room, the oldest first, then the one not seen for longest', () => {
  const L = createLookups({ now: () => 0, sleep: () => new Promise(() => {}), onChange() {}, fetchAbout: () => new Promise(() => {}), save() {} });
  L.restore([{ handle: 'often1', priority: 3, seen: 5 }, { handle: 'once', priority: 3, seen: 1 }, { handle: 'urgent', priority: 1, seen: 1 }, ...Array.from({ length: 4997 }, (_, i) => ({ handle: 'o' + i, priority: 3, seen: 2 }))]);
  const has = h => L.pending().some(w => w.handle === h);
  L.add('New1', 3); assert.deepEqual([has('new1'), has('once'), has('often1')], [true, false, true]);
  L.add('often1', 3); L.add('new1', 3); L.add('New2', 3);
  assert.deepEqual([has('new2'), has('o0'), has('often1'), has('new1'), has('urgent'), L.pending().length], [true, false, true, true, true, 5000]);
  L.add('later', 4); assert.equal(has('later'), false, 'nobody makes room for what is only for later');
});
