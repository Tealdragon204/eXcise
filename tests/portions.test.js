'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createPortions, drawWait } = require('./load')(['background/portions.js'], ['createPortions', 'drawWait']);

// Time stands still until pass(). A feed of posts 1, 2, 3, …; each page of X brings 20.
function setup({ size = 10, wait = 5000 } = {}) {
  const x = { t: 1e9, size, wait, atEnd: true }, timers = [];
  const tick = () => new Promise(r => setImmediate(r));
  x.pass = async ms => { for (const end = x.t + ms; ;) { await tick(); const next = Math.min(end, ...timers.map(t => t.at)); x.t = next; const due = timers.filter(t => t.at <= next); if (!due.length) break; for (const t of due) { timers.splice(timers.indexOf(t), 1); t.done(); } } await tick(); };
  x.jump = ms => { x.t += ms; for (const t of timers) t.at += ms; };   // the clock moves; timers keep their distance, as real ones do
  const P = createPortions({ now: () => x.t, sleep: ms => new Promise(done => timers.push({ at: x.t + ms, done })), size: () => x.size, wait: () => x.wait, atEnd: () => x.atEnd });
  const cursors = n => [{ type: 'Top', value: `top${n}` }, { type: 'Bottom', value: `after${n}` }];
  // Asks for a page like X does, with the cursor of the last one. Resolves to the posts given out.
  const page = async (after, tab = 1) => {
    const cursor = after ? `after${after}` : null, start = after ?? 0;
    const waited = await P.open('Home', cursor, tab);
    return P.take(cursor, [...P.leftovers(cursor), ...Array.from({ length: 20 }, (_, i) => ({ n: start + i + 1, posts: 1 }))], cursors(start + 20), waited).map(e => e.n);
  };
  const soon = async promise => { let got; promise.then(v => { got = v; }); await tick(); await tick(); return got; };
  return { x, P, page, soon, cursors };
}
const from = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test('so many posts at once, then more only after the wait, none lost and in order', async () => {
  const { x, page, soon } = setup();
  assert.deepEqual(await page(), from(1, 10));
  const more = page(20);
  assert.equal(await soon(more), undefined);
  await x.pass(4900); assert.equal(await soon(more), undefined);
  await x.pass(200); assert.deepEqual(await more, from(11, 20));
  const third = page(40); await x.pass(5000);
  assert.deepEqual(await third, from(21, 30));
});
test('a portion larger than a page of X takes several, without a wait', async () => {
  const { x, page, soon } = setup({ size: 50 });
  assert.equal((await page()).length, 20); assert.equal((await page(20)).length, 20);
  assert.deepEqual(await page(40), from(41, 50));
  assert.equal(await soon(page(60)), undefined);
});
test('the clock starts when the reader is at the end, or after five minutes', async () => {
  const { x, page, soon } = setup();
  await page(); x.atEnd = false;
  let more = page(20); await x.pass(60_000); assert.equal(await soon(more), undefined);
  x.atEnd = true; await x.pass(4000); assert.equal(await soon(more), undefined); await x.pass(1500); assert.equal((await more).length, 10);
  x.atEnd = false; more = page(40); await x.pass(5 * 60_000 + 5500); assert.equal((await soon(more))?.length, 10);
});
test('the wait does not grow when the clock goes back during it', async () => {
  const { x, page, soon } = setup();
  await page();
  const more = page(20);
  await x.pass(1000);
  x.jump(-600_000);   // the clock is set back ten minutes: the load would stare for ten more minutes
  await x.pass(4500);
  assert.deepEqual(await soon(more), from(11, 20));
});
test('a reload and a second tab wait too, together', async () => {
  const { x, page, soon } = setup();
  await page();
  const again = page(); await x.pass(3000); const second = page(null, 2);
  assert.equal(await soon(again), undefined);
  await x.pass(2000);
  assert.deepEqual(await again, from(1, 10));
  assert.deepEqual(await second, from(1, 10), 'also when the first of the two is gone by then, as after a reload');
  assert.equal(await soon(page(20)), undefined, 'and then the next wait');
});
test('asked again for the same page, as after an error: the rest of the wait, and the same posts', async () => {
  const { x, page, soon } = setup();
  await page(); page(20); await x.pass(3000);
  const retry = page(20); await x.pass(2100);
  assert.ok((await soon(retry)).includes(11));
});
test('new posts on top never wait, but count', async () => {
  const { x, P, page, soon, cursors } = setup({ size: 30 });
  await page();
  assert.equal(await P.open('Home', 'top20', 1), false);
  assert.equal(P.take('top20', from(100, 109).map(n => ({ n, posts: 1 })), [cursors(5)[0]]).length, 10);
  assert.equal(await soon(page(20)), undefined, 'that was the portion');
});
test('no end when switched off, also in the middle of a wait; leftovers still come', async () => {
  const { x, page } = setup();
  await page(); const more = page(20); await x.pass(1000); x.size = 0; await x.pass(400);
  assert.deepEqual(await more, from(11, 40));
  assert.deepEqual(await page(40), from(41, 60));
});
test('another waiting time counts at once, also for the wait that is on', async () => {
  const { x, page, soon } = setup({ wait: 60_000 });
  await page(); const more = page(20); await x.pass(10_000); assert.equal(await soon(more), undefined);
  x.wait = 15_000; await x.pass(4000); assert.equal(await soon(more), undefined, 'what has passed counts');
  x.wait = 20_000; await x.pass(2000); assert.equal(await soon(more), undefined, 'longer again');
  await x.pass(4500); assert.deepEqual(await more, from(11, 20));
  const next = page(40); await x.pass(1000); x.wait = 500; await x.pass(300); assert.deepEqual(await next, from(21, 30), 'shorter than what has passed');
});
test('after half an hour, or with another number, it starts afresh', async () => {
  const { x, page, soon } = setup();
  await page(); await x.pass(31 * 60_000); assert.deepEqual(await soon(page()), from(1, 10));
  x.size = 20; assert.deepEqual(await soon(page()), from(1, 20));
});
test('modules and other things between posts are not posts, and stay in their place', async () => {
  const { P, cursors } = setup();
  const list = [...from(1, 10).map(n => ({ n, posts: 1 })), { n: 'who to follow', posts: 0 }, { n: 11, posts: 3 }, { n: 12, posts: 1 }];
  await P.open('Home', null, 1);
  assert.equal(P.take(null, list, cursors(1)).at(-1).n, 'who to follow');
  assert.deepEqual(P.leftovers('after1').map(e => e.n), [11, 12]);
});
test('a page without a way on is given out whole', async () => {
  const { P } = setup();
  await P.open('Home', null, 1);
  assert.equal(P.take(null, from(1, 25).map(n => ({ n, posts: 1 })), []).length, 25);
});
test('waits differ each time, within the range, mostly near the middle, never a mere blink', () => {
  const all = Array.from({ length: 3000 }, () => drawWait(10, 5));
  assert.ok(Math.min(...all) >= 5000 && Math.max(...all) <= 15_000);
  assert.ok(new Set(all).size > 2000 && all.filter(ms => ms % 1000 === 0).length < 20);
  assert.ok(all.filter(ms => Math.abs(ms - 10_000) < 2500).length > 2000);
  assert.equal(drawWait(1, 5, -1), 600);
});
