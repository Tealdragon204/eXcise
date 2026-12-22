'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createActions } = require('./load')(['background/actions.js'], ['createActions']);

function setup({ reply, allowed = () => true } = {}) {
  const x = { t: 0, sent: [] };
  const A = createActions({
    now: () => x.t, sleep: async ms => { x.t += ms; }, onChange: () => {}, allowed,
    send: async (handle, action) => {
      x.sent.push(`${action} ${handle}`);
      const r = reply?.(x.sent.length, handle);
      if (r instanceof Error) throw r;
      return r ?? { status: 200 };
    },
  });
  return { x, A };
}
const log = A => Object.fromEntries(A.state().log.map(e => [e.handle, e.status]));

test('five accounts queued at once are each sent exactly once', async () => {
  const { x, A } = setup();
  for (const h of ['a', 'b', 'c', 'd', 'e']) { A.add(h, 'block', 'X'); A.run(); }
  await A.run(); await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(x.sent, ['block a', 'block b', 'block c', 'block d', 'block e']);
  assert.deepEqual(log(A), { a: 'done', b: 'done', c: 'done', d: 'done', e: 'done' });
});
test('calls are 8 seconds apart', async () => {
  const { x, A } = setup();
  A.add('a', 'mute', 'X'); A.add('b', 'mute', 'X');
  await A.run();
  assert.ok(x.t >= 8000);
});
test('an account is not queued twice, or again once done', async () => {
  const { x, A } = setup();
  A.add('Ann', 'mute', 'X'); A.add('ann', 'mute', 'X');
  await A.run();
  A.add('ANN', 'mute', 'X');
  await A.run();
  assert.deepEqual(x.sent, ['mute ann']);
});
test('asks whether the account is still fair game right before sending', async () => {
  const ok = { a: true, b: true };
  const { x, A } = setup({ allowed: h => ok[h] });
  A.add('a', 'mute', 'X'); A.add('b', 'mute', 'X');
  ok.a = false;
  await A.run();
  assert.deepEqual(x.sent, ['mute b']);
  assert.deepEqual(log(A), { b: 'done' });
});
test('rate limited: waits until X says, then sends it', async () => {
  const { x, A } = setup({ reply: n => n === 1 ? { status: 429, reset: 500_000 } : null });
  A.add('a', 'mute', 'X');
  await A.run();
  assert.equal(x.sent.length, 2);
  assert.ok(x.t >= 500_000);
  assert.deepEqual(log(A), { a: 'done' });
});
test('refused: pauses everything until resumed, losing nothing', async () => {
  let bad = true;
  const { x, A } = setup({ reply: () => bad ? { status: 403 } : null });
  A.add('a', 'mute', 'X'); A.add('b', 'mute', 'X');
  await A.run();
  assert.equal(x.sent.length, 1);
  assert.equal(A.state().paused, true);
  assert.equal(A.state().queue.length, 2);
  bad = false; A.resume(); await A.run();
  assert.deepEqual(log(A), { a: 'done', b: 'done' });
});
test('other failures are tried 3 times, then listed as failed', async () => {
  const { x, A } = setup({ reply: (n, h) => h === 'a' ? { status: 500 } : null });
  A.add('a', 'mute', 'X'); A.add('b', 'mute', 'X');
  await A.run();
  assert.equal(x.sent.filter(s => s === 'mute a').length, 3);
  assert.deepEqual(log(A), { a: 'failed', b: 'done' });
});
test('being offline is waited out, not counted as a failure', async () => {
  const { x, A } = setup({ reply: n => n <= 5 ? new Error('offline') : null });
  A.add('a', 'mute', 'X');
  await A.run();
  assert.deepEqual(log(A), { a: 'done' });
});
test('undo sends the opposite, even if the account is no longer fair game', async () => {
  const fair = { a: true, b: true };
  const { x, A } = setup({ allowed: h => fair[h] });
  A.add('a', 'block', 'X'); A.add('b', 'mute', 'X');
  await A.run();
  fair.a = fair.b = false;
  A.undo('a'); A.undo('B');
  await A.run();
  assert.deepEqual(x.sent.slice(2), ['unblock a', 'unmute b']);
  assert.deepEqual(log(A), { a: 'undone', b: 'undone' });
});
test('undo of something still waiting just cancels it', async () => {
  const { x, A } = setup();
  A.add('a', 'mute', 'X'); A.undo('a');
  await A.run();
  assert.deepEqual(x.sent, []);
});
test('the queue and log survive a restart', async () => {
  const a = setup(); a.A.add('x', 'mute', 'India');
  const b = setup(); b.A.restore(JSON.parse(JSON.stringify(a.A.state())));
  await b.A.run();
  assert.deepEqual(b.x.sent, ['mute x']);
  const c = setup(); c.A.restore(JSON.parse(JSON.stringify(b.A.state())));
  c.A.add('x', 'mute', 'India'); await c.A.run();
  assert.deepEqual(c.x.sent, []);
});
test('a failed account may be tried again a day later, not sooner', async () => {
  let bad = true;
  const { x, A } = setup({ reply: () => bad ? { status: 500 } : null });
  A.add('a', 'mute', 'X'); await A.run();
  bad = false;
  A.add('a', 'mute', 'X'); await A.run();
  assert.deepEqual(log(A), { a: 'failed' });
  x.t += 24 * 60 * 60_000;
  A.add('a', 'mute', 'X'); await A.run();
  assert.deepEqual(log(A), { a: 'done' });
});
test('server trouble slows the queue down instead of burning through it', async () => {
  const { x, A } = setup({ reply: () => ({ status: 503 }) });
  A.add('a', 'mute', 'X'); await A.run();
  assert.ok(x.t >= 3 * 60_000);
});
