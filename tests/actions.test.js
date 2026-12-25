'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createActions } = require('./load')(['background/actions.js'], ['createActions']);

function setup({ reply, decide, check = () => ({ status: 200 }) } = {}) {
  const x = { t: 0, sent: [], action: 'mute' };
  const A = createActions({
    now: () => x.t, sleep: async ms => { x.t += ms; }, onChange: () => {}, decide: decide ?? (() => x.action), check: async h => check(h),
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
  x.action = 'block';
  for (const h of ['a', 'b', 'c', 'd', 'e']) { A.add(h, 'X'); A.run(); }
  await A.run(); await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(x.sent, ['block a', 'block b', 'block c', 'block d', 'block e']);
  assert.deepEqual(log(A), { a: 'done', b: 'done', c: 'done', d: 'done', e: 'done' });
});
test('calls are 8 seconds apart', async () => {
  const { x, A } = setup();
  A.add('a', 'X'); A.add('b', 'X');
  await A.run();
  assert.ok(x.t >= 8000);
});
test('an account is not queued twice, or again once done', async () => {
  const { x, A } = setup();
  A.add('Ann', 'X'); A.add('ann', 'X');
  await A.run();
  A.add('ANN', 'X');
  await A.run();
  assert.deepEqual(x.sent, ['mute ann']);
});
test('asks whether the account is still fair game right before sending', async () => {
  const ok = { a: true, b: true };
  const { x, A } = setup({ decide: e => ok[e.handle] ? 'mute' : null });
  A.add('a', 'X'); A.add('b', 'X');
  ok.a = false;
  await A.run();
  assert.deepEqual(x.sent, ['mute b']);
  assert.deepEqual(log(A), { b: 'done' });
});
test('rate limited: waits until X says, then sends it', async () => {
  const { x, A } = setup({ reply: n => n === 1 ? { status: 429, reset: 500_000 } : null });
  A.add('a', 'X');
  await A.run();
  assert.equal(x.sent.length, 2);
  assert.ok(x.t >= 500_000);
  assert.deepEqual(log(A), { a: 'done' });
});
test('refused three times in a row: rests for an hour or until resumed, losing nothing', async () => {
  let bad = true;
  const { x, A } = setup({ reply: () => bad ? { status: 403 } : null });
  A.add('a', 'X'); A.add('b', 'X');
  await A.run(); await A.run();
  assert.equal(x.sent.length, 3);
  assert.equal(A.state().paused, true);
  assert.equal(A.state().queue.length, 2);
  x.t += 60 * 60_000; await A.run();
  assert.equal(x.sent.length, 6);
  bad = false; A.resume(); await A.run();
  assert.deepEqual(log(A), { a: 'done', b: 'done' });
});
test('other failures are tried 3 times, then listed as failed', async () => {
  const { x, A } = setup({ reply: (n, h) => h === 'a' ? { status: 500 } : null });
  A.add('a', 'X'); A.add('b', 'X');
  await A.run();
  assert.equal(x.sent.filter(s => s === 'mute a').length, 3);
  assert.deepEqual(log(A), { a: 'failed', b: 'done' });
});
test('being offline is waited out, not counted as a failure', async () => {
  const { x, A } = setup({ reply: n => n <= 5 ? new Error('offline') : null });
  A.add('a', 'X');
  for (let i = 0; i < 2; i++) { await A.run(); assert.equal(A.state().paused, false); x.t += 5 * 60_000; }
  assert.deepEqual(log(A), { a: 'done' });
});
test('undo sends the opposite, even if the account is no longer fair game', async () => {
  const fair = { a: 'block', b: 'mute' };
  const { x, A } = setup({ decide: e => fair[e.handle] });
  A.add('a', 'X'); A.add('b', 'X');
  await A.run();
  fair.a = fair.b = null;
  A.undo('a'); A.undo('B');
  await A.run();
  assert.deepEqual(x.sent.slice(2), ['unblock a', 'unmute b']);
  assert.deepEqual(log(A), { a: 'undone', b: 'undone' });
});
test('an undone account can be queued again when it is fair game again', async () => {
  const { x, A } = setup();
  A.add('a', 'India'); await A.run();
  A.undo('a'); await A.run();
  A.add('a', 'India'); await A.run();   // undoing whitelists them; this is after that was taken back
  assert.deepEqual(x.sent, ['mute a', 'unmute a', 'mute a']);
  assert.deepEqual(log(A), { a: 'done' });
});
test('undo of something still waiting just cancels it', async () => {
  const { x, A } = setup();
  A.add('a', 'X'); A.undo('a');
  await A.run();
  assert.deepEqual(x.sent, []);
});
test('the queue and log survive a restart', async () => {
  const a = setup(); a.A.add('x', 'India');
  const b = setup(); b.A.restore(JSON.parse(JSON.stringify(a.A.state())));
  await b.A.run();
  assert.deepEqual(b.x.sent, ['mute x']);
  const c = setup(); c.A.restore(JSON.parse(JSON.stringify(b.A.state())));
  c.A.add('x', 'India'); await c.A.run();
  assert.deepEqual(c.x.sent, []);
});
test('a failed account may be tried again a day later, not sooner', async () => {
  let bad = true;
  const { x, A } = setup({ reply: (n, h) => bad && h === 'a' ? { status: 500 } : null });
  A.add('a', 'X'); A.add('b', 'X'); await A.run();
  bad = false;
  A.add('a', 'X'); await A.run();
  assert.equal(log(A).a, 'failed');
  x.t += 24 * 60 * 60_000;
  A.add('a', 'X'); await A.run();
  assert.equal(log(A).a, 'done');
});
test('server trouble slows the queue down, and is not blamed on the accounts', async () => {
  const { x, A } = setup({ reply: () => ({ status: 503 }) });
  A.add('a', 'X'); await A.run(); await A.run();
  assert.equal(x.sent.length, 3);
  assert.ok(x.t >= 3 * 60_000);
  assert.deepEqual([log(A), A.state().queue.length], [{}, 1]);
});
test('one account X keeps refusing does not hold up the others', async () => {
  const { x, A } = setup({ reply: (n, h) => h === 'bad' ? { status: 403 } : null });
  A.add('bad', 'X'); A.add('b', 'X');
  await A.run();
  assert.equal(A.state().paused, false);
  assert.deepEqual(log(A), { bad: 'failed', b: 'done' });
});
test('a refused undo can be tried again and does not hold up other undos', async () => {
  let refuse = false;
  const { x, A } = setup({ reply: (n, h) => refuse && h === 'a' ? { status: 403 } : null });
  A.add('a', 'X'); A.add('b', 'X'); await A.run();
  refuse = true;
  A.undo('a'); A.undo('b'); await A.run(); A.resume(); await A.run();
  assert.deepEqual(log(A), { a: 'done', b: 'undone' });
  assert.equal(A.state().queue.length, 0);
});
test('asks X first, and skips accounts that must be left alone', async () => {
  const { x, A } = setup({ check: h => ({ status: 200, skip: h === 'pal' }) });
  A.add('pal', 'X'); A.add('b', 'X');
  await A.run();
  assert.deepEqual(x.sent, ['mute b']);
  assert.deepEqual(log(A), { b: 'done' });
});
test('nothing is sent when the check itself fails', async () => {
  const { x, A } = setup({ check: () => ({ status: 500 }) });
  A.add('a', 'X'); await A.run();
  assert.deepEqual(x.sent, []);
  assert.equal(A.state().queue.length, 1);
});
test('a setting turned off during the check still counts', async () => {
  const { x, A } = setup({ check: () => { x.action = null; return { status: 200 }; } });
  A.add('a', 'X'); await A.run();
  assert.deepEqual(x.sent, []);
});

test('the log keeps the newest 5000 and forgets older ones', async () => {
  const { A } = setup();
  A.restore({ queue: [], log: Array.from({ length: 5000 }, (_, i) => ({ handle: 'h' + i, action: 'mute', status: 'done', time: i })) });
  A.add('new', 'X'); await A.run();
  assert.equal(A.state().log.length, 5000);
  assert.equal(A.state().log.some(e => e.handle === 'h0'), false);
  assert.equal(log(A).new, 'done');
});
test('adding to a very long queue stays fast', () => {
  const { A } = setup();
  const start = Date.now();
  for (let round = 0; round < 3; round++) for (let i = 0; i < 30_000; i++) A.add('u' + i, 'X');
  assert.equal(A.state().queue.length, 30_000);
  assert.ok(Date.now() - start < 1000, `${Date.now() - start} ms`);
});

test('a mute whose answer got lost, or that came just before Firefox closed, still shows up and can be undone', async () => {
  let muted = false;
  const check = () => ({ status: 200, skip: muted, already: muted ? 'mute' : undefined });
  const lost = setup({ check, reply: () => { muted = true; return new Error('connection lost'); } });
  lost.A.add('a', 'India'); await lost.A.run();
  assert.deepEqual(lost.x.sent, ['mute a']);
  assert.deepEqual(log(lost.A), { a: 'done' });
  const again = setup({ check });
  again.x.action = null;   // switched off since: it was muted all the same
  again.A.restore({ queue: [{ handle: 'b', country: 'India', tries: 0, sent: 'mute' }], log: [] });
  await again.A.run();
  assert.deepEqual([again.x.sent, log(again.A)], [[], { b: 'done' }]);
  const own = setup({ check });
  own.A.add('c', 'India'); await own.A.run();
  assert.deepEqual(log(own.A), {});   // muted by the user themselves: not ours
});
test('a mute whose "sent" note cannot be saved first is saved before the next try sends it', async () => {
  let calls = 0, saved = null;
  const atSend = [];
  const A = createActions({ now: () => 0, sleep: async () => {}, onChange: () => {}, decide: () => 'mute', check: async () => ({ status: 200 }),
    persist: async () => { if (!calls++) throw new Error('no space'); saved = JSON.stringify(A.state().queue); },
    send: async () => { atSend.push(saved); return { status: 200 }; } });
  A.add('a', 'India');
  await A.run();
  assert.deepEqual(atSend, ['[{"handle":"a","country":"India","tries":0,"sent":"mute"}]']);
  assert.deepEqual(log(A), { a: 'done' });
});
test('what is about to be sent is saved first', async () => {
  const { x, A } = setup();
  let saved = null;
  const B = createActions({ now: () => 0, sleep: async () => {}, onChange() {}, decide: () => 'block', check: async () => ({ status: 200 }),
    persist: async () => { saved = JSON.stringify(B.state().queue); }, send: async () => { assert.match(saved, /"sent":"block"/); return { status: 200 }; } });
  B.add('a', 'X'); await B.run();
  assert.deepEqual(log(B), { a: 'done' });
});
