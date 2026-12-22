'use strict';
// Does it catch up by itself, with X closed? Real background code, pretend X, pretend clock.
const test = require('node:test'), assert = require('node:assert');
const { pretendX, startFirefox, MINUTE, HOUR } = require('./simulate');

const accounts = h => Number(h.slice(1)) % 3 === 0 ? 'India' : 'Canada';   // u0, u3, u6… are from India
const people = (n, extra = {}, from = 0) => Array.from({ length: n }, (_, i) => ({ id: String(from + i + 1), handle: 'u' + (from + i), ...extra }));
const settings = { blocked: { India: 'all' }, autoAction: 'mute' };
const muted = x => x.acted.map(a => a.h).sort();
const indians = (n, from = 0) => people(n, {}, from).map(p => p.handle).filter(h => accounts(h) === 'India').sort();

test('with X closed it looks everyone up and mutes the right ones', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(200)); F.closeX();
  await F.pass(2 * HOUR);
  assert.equal(x.lookups.length, 200);
  assert.deepEqual(muted(x), indians(200));
  assert.equal(x.refused, 0);
  assert.deepEqual(F.errors, []);
});
test('it goes on by itself after Firefox restarts, without opening X', async () => {
  const x = pretendX({ accounts }); let F = await startFirefox(x, { settings });
  await F.feed(people(200)); await F.pass(5 * MINUTE);
  F.quit();
  F = await startFirefox(x, F.storage); F.closeX();
  await F.pass(3 * HOUR);
  assert.deepEqual(muted(x), indians(200));
  assert.ok(x.lookups.length <= 201);
});
test('blocking a place later also mutes accounts already known from the feed', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: {} } });
  await F.feed(people(40)); await F.pass(HOUR);
  assert.deepEqual(muted(x), []);
  await F.send({ type: 'place', name: 'India', mode: 'all' });
  await F.pass(HOUR);
  assert.deepEqual(muted(x), indians(40));
});
test('so does switching mute on later, and nobody is muted twice', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, autoAction: 'off' } });
  await F.feed(people(40)); await F.pass(HOUR);
  for (const autoAction of ['mute', 'off', 'mute']) { await F.send({ type: 'set', changes: { autoAction } }); await F.pass(HOUR); }
  assert.deepEqual(muted(x), indians(40));
});
test('posts long out of memory do not matter', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(30));
  await F.feed(Array.from({ length: 6000 }, (_, i) => ({ id: 'z' + i, handle: 'u1' })));   // pushes the first posts out
  await F.pass(HOUR);
  assert.deepEqual(muted(x), indians(30));
});
test('"topics only" mutes after a restart only those who posted on a topic', async () => {
  const x = pretendX({ accounts }); let F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'topics' } } });
  await F.feed([...people(30), ...people(30, { text: 'the election' }, 30)]);
  await F.pass(1000); F.quit(); F = await startFirefox(x, F.storage);
  await F.pass(2 * HOUR);
  assert.deepEqual(muted(x), indians(30, 30));
});
test('people the user follows, and authors only seen on a profile or an opened post, are never queued', async () => {
  const x = pretendX({ accounts }); let F = await startFirefox(x, { settings });
  await F.feed(people(30, { following: true }));
  await F.feed(people(30, {}, 30), 'UserTweets');
  await F.feed(people(30, {}, 60), 'TweetDetail');
  await F.pass(HOUR); F.quit(); F = await startFirefox(x, F.storage); await F.pass(2 * HOUR);
  assert.deepEqual(muted(x), []);
  assert.equal(x.checks, 0);
});
test('an outage loses nobody', async () => {
  let from = Infinity;
  const x = pretendX({ accounts, trouble: x => x.t >= from && x.t < from + 2 * HOUR ? 503 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(200)); await F.pass(5 * MINUTE); from = x.t;
  await F.pass(6 * HOUR);
  assert.deepEqual(muted(x), indians(200));
});
for (const status of [403, 500]) test(`one account X always answers with ${status} does not hold up the rest`, async () => {
  const x = pretendX({ accounts, trouble: (x, url) => url.includes('AboutAccountQuery') && url.includes('u5%22') ? status : null }), F = await startFirefox(x, { settings });
  await F.feed(people(40)); await F.pass(3 * HOUR);
  assert.deepEqual(muted(x), indians(40));
  assert.ok(x.asked < 90, `asked ${x.asked} times`);
});
test('while X is in use some lookups are kept free; once it is closed all 50 are used', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(300));
  await F.pass(12 * MINUTE);
  assert.ok(x.lookups.length <= 45);
  F.closeX(); await F.pass(18 * MINUTE);
  const before = x.lookups.length;
  await F.pass(HOUR);
  assert.ok(x.lookups.length - before >= 195, `${x.lookups.length - before}`);
  assert.equal(x.refused, 0);
});

test('unknown, unsure and allowed places are never muted, however long it runs', async () => {
  const x = pretendX({ accounts: h => ({ 0: 'India', 1: 'Canada', 2: 'Asia' })[Number(h.slice(1)) % 3], unsure: h => h === 'u0' }), F = await startFirefox(x, { settings });
  await F.feed(people(30)); await F.pass(3 * HOUR);
  assert.deepEqual(muted(x), indians(30).filter(h => h !== 'u0'));
});
test('a request that never gets an answer does not stop the rest', async () => {
  let hangs = 2;
  const x = pretendX({ accounts, trouble: () => hangs-- > 0 ? 'hangs' : null }), F = await startFirefox(x, { settings });
  await F.feed(people(30)); await F.pass(HOUR);
  assert.deepEqual(muted(x), indians(30));
});
test('logged out for hours, then in again: carries on by itself', async () => {
  let from = Infinity;
  const x = pretendX({ accounts, trouble: x => x.t >= from && x.t < from + 3 * HOUR ? 401 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(100)); await F.pass(3 * MINUTE); from = x.t; await F.pass(6 * HOUR);
  assert.deepEqual(muted(x), indians(100));
});
test('refused mutes: stops hammering, tries again by itself an hour later, loses nobody', async () => {
  let refusedCalls = 0, refuse = true;
  const x = pretendX({ accounts, trouble: (x, url) => refuse && url.includes('mutes/') ? (refusedCalls++, 403) : null }), F = await startFirefox(x, { settings });
  await F.feed(people(40)); await F.pass(5 * HOUR);
  assert.ok(refusedCalls <= 18, `${refusedCalls} calls`);
  assert.equal((await F.send({ type: 'status' })).actions.paused, true);
  refuse = false; await F.pass(2 * HOUR);
  assert.deepEqual(muted(x), indians(40));
});
test('one account X refuses to mute does not hold up the rest', async () => {
  const x = pretendX({ accounts, trouble: (x, url, body) => url.includes('mutes/') && body.get('screen_name') === 'u0' ? 403 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(40)); await F.pass(2 * HOUR);
  assert.deepEqual(muted(x), indians(40).filter(h => h !== 'u0'));
});

test('X changes the lookup ID: opens its About page in the background once, learns the new ID and goes on', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  x.lookupId = 'NEW';
  await F.feed(people(30)); await F.pass(5000);
  assert.deepEqual(F.opened.map(o => ({ ...o })), [{ url: 'https://x.com/X/about', active: false }]);
  await F.xAsks('NEW', 'X'); await F.pass(HOUR);
  assert.deepEqual(F.opened.slice(1), [99]);
  assert.deepEqual(muted(x), indians(30));
});
test('if that does not help, it does not keep opening tabs', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  x.lookupId = 'NEW';
  await F.feed(people(30)); await F.pass(5 * HOUR);
  assert.equal(F.opened.filter(o => o.url).length, 1);
});
test('an account that changed hands is not looked up over and over', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  for (let i = 0; i < 10; i++) { await F.feed([{ id: 'p' + i, handle: 'u1', userId: 'someone else' }]); await F.pass(MINUTE); }
  assert.equal(x.lookups.length, 1);
});

test('accounts whose profile names a blocked place go first', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(200).map(p => ({ ...p, location: accounts(p.handle) === 'India' ? 'Delhi, India' : 'Texas' })));
  await F.pass(10 * MINUTE);
  assert.equal(x.lookups.filter(l => accounts(l.h) === 'India').length, 45);
});

test('several outages one after another lose nobody either', async () => {
  let out = false;
  const x = pretendX({ accounts, trouble: () => out ? 503 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(400));
  for (let i = 0; i < 6; i++) { await F.pass(5 * MINUTE); out = true; await F.pass(4 * HOUR); out = false; }
  await F.pass(12 * HOUR);
  assert.deepEqual(muted(x), indians(400));
});
test('a mute that failed is tried again a day later by itself', async () => {
  let refuse = true;
  const x = pretendX({ accounts, trouble: (x, url, body) => refuse && url.includes('mutes/') && body.get('screen_name') === 'u0' ? 403 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(40)); await F.pass(2 * HOUR); refuse = false;
  await F.pass(25 * HOUR);
  assert.deepEqual(muted(x), indians(40));
});
