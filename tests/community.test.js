'use strict';
// The community list: hides at once, never mutes by itself. Real background code, pretend X and list, pretend clock.
const test = require('node:test'), assert = require('node:assert');
const { pretendX, startFirefox, MINUTE, HOUR } = require('./simulate');

const accounts = h => Number(h.slice(1)) % 3 === 0 ? 'India' : 'Canada';
const people = (n, extra = {}, from = 0) => Array.from({ length: n }, (_, i) => ({ id: String(from + i + 1), handle: 'u' + (from + i), ...extra }));
const settings = { blocked: { India: 'mute' }, community: true };
const muted = x => x.acted.map(a => a.h).sort();
const indians = n => people(n).map(p => p.handle).filter(h => accounts(h) === 'India').sort();

test('hides posts from blocked places before they are shown, without using a lookup', async () => {
  const x = pretendX({ accounts, community: accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } });
  const left = await F.feed(people(30));
  assert.equal(left.length, 20);
  await F.pass(HOUR);
  assert.equal(x.lookups.length, 0);
});
test('off by default: nothing is sent', async () => {
  const x = pretendX({ accounts, community: accounts }), F = await startFirefox(x, { settings: { ...settings, community: undefined } });
  await F.feed(people(30)); await F.pass(HOUR);
  assert.deepEqual(x.sent, []);
});
test('sends only strangers: nobody the user follows or whitelisted, nobody already known, nobody twice', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, whitelist: ['u7'] }, 'a:u8': { source: 'Canada App Store', at: 1 } });
  const posts = [{ id: 'a', handle: 'u1', following: true }, { id: 'b', handle: 'u7' }, { id: 'c', handle: 'u8' }, { id: 'd', handle: 'u9' }];
  await F.feed(posts); await F.feed(posts);
  assert.deepEqual(x.sent.map(s => [...s]), [['u9']]);
});
test('never mutes on the word of the list: X must confirm first', async () => {
  const x = pretendX({ accounts, community: () => 'India' }), F = await startFirefox(x, { settings });   // the list lies about two in three
  await F.feed(people(60)); await F.pass(3 * HOUR);
  assert.deepEqual(muted(x), indians(60));
});
test('spends lookups on the accounts to mute first, and none on the rest', async () => {
  const x = pretendX({ accounts, community: accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(90)); await F.pass(3 * HOUR);
  assert.deepEqual(muted(x), indians(90));
  assert.equal(x.lookups.length, 30);
});
test('accounts the list does not know are looked up as before', async () => {
  const x = pretendX({ accounts, community: h => Number(h.slice(1)) < 15 ? accounts(h) : null }), F = await startFirefox(x, { settings });
  await F.feed(people(30)); await F.pass(HOUR);
  assert.deepEqual(muted(x), indians(30));
  assert.equal(x.lookups.length, 5 + 15);
});
for (const broken of ['hangs', 500]) test(`the feed goes on when the list ${broken === 500 ? 'fails' : broken}`, async () => {
  const x = pretendX({ accounts, community: accounts, list: () => broken }), F = await startFirefox(x, { settings });
  const feed = F.feed(people(30));
  await F.pass(2000);
  assert.equal((await feed).length, 30);
  for (let i = 1; i < 5; i++) { const f = F.feed(people(30, {}, i * 100)); await F.pass(1500); await f; }
  assert.equal(x.sent.length, 1);   // leaves it alone for a while
  await F.pass(3 * HOUR);
  assert.ok(muted(x).length > 40);
});
test('stays below 25 requests a minute, 100 accounts each', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  for (let i = 0; i < 40; i++) await F.feed(people(130, {}, i * 130));
  assert.equal(x.sent.length, 25);
  assert.ok(x.sent.every(s => s.length <= 100));
});
test('switching it on also asks about accounts already waiting', async () => {
  const x = pretendX({ accounts, community: accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' }, community: false } });
  await F.feed(people(1000));
  await F.send({ type: 'set', changes: { community: true } }); await F.pass(10 * MINUTE);
  assert.ok((await F.send({ type: 'status' })).accounts > 990);
  assert.ok(x.lookups.length < 60);
});
test('files for friends hold only what X itself said', async () => {
  const x = pretendX({ accounts, community: accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(9)); await F.pass(HOUR);
  assert.deepEqual(Object.keys(await F.send({ type: 'exportAccounts' })).sort(), ['u0', 'u3', 'u6']);
});

const given = x => x.given.flatMap(e => Object.keys(e)).sort();
test('gives back what X itself said, once, in few requests', async () => {
  const x = pretendX({ accounts, unsure: h => h === 'u1' }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } });
  await F.feed(people(40)); await F.pass(HOUR);
  assert.deepEqual(given(x), people(40).map(p => p.handle).sort());
  assert.ok(x.given.length <= 8, `${x.given.length} requests`);
  const all = Object.assign({}, ...x.given.map(e => ({ ...e })));
  assert.deepEqual([{ ...all.u0 }, { ...all.u1 }], [{ l: 'India', d: 'India App Store', a: true, id: 'idu0' }, { l: 'Canada', d: 'Web', a: false, id: 'idu1' }]);
});
test('does not give back what came from the list or a file, nor people the user follows, whitelisted or only visited', async () => {
  const x = pretendX({ accounts, community: h => h === 'u1' ? 'Canada' : null }), F = await startFirefox(x, { settings });
  await F.feed([{ id: 'a', handle: 'u1' }, { id: 'b', handle: 'u2', following: true }]);
  await F.send({ type: 'importAccounts', accounts: { u3: { source: 'India App Store', account_based_in: 'India', at: x.t - 1 } } });
  await F.send({ type: 'account', handle: 'u4' });
  await F.send({ type: 'whitelist', add: ['u5'] }); await F.feed([{ id: 'c', handle: 'u5' }]);
  await F.pass(HOUR);
  assert.deepEqual(given(x), []);
});
test('gives nothing while the list is switched off, and tries again after a failure', async () => {
  const off = pretendX({ accounts }), A = await startFirefox(off, { settings: { ...settings, community: false } });
  await A.feed(people(9)); await A.pass(HOUR);
  assert.deepEqual(off.given, []);
  let broken = 500;
  const x = pretendX({ accounts, list: () => broken }), B = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } });
  await B.feed(people(9)); await B.pass(10 * MINUTE); broken = null; await B.pass(HOUR);
  assert.deepEqual(given(x), people(9).map(p => p.handle).sort());
});

// Findings of the third review.
const say = json => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => json });
const listSays = (x, f) => { const real = x.answer; x.answer = (url, method, body) => url.includes('x-posed') && !url.endsWith('/contribute') ? f(new URL(url).searchParams.get('users').split(','), () => real(url, method, body)) : real(url, method, body); };
const names = x => [...new Set(x.sent.flatMap(s => [...s]))].sort();

test('a list that answers and then stalls does not hold up the feed', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  listSays(x, () => ({ ...say(), json: () => new Promise(() => {}) }));
  let got = null;
  F.feed(people(3)).then(r => { got = r; });
  await F.pass(2000);
  assert.equal(got?.length, 3);
});
test('people the user follows, and the user, are never sent: not after a visit to their profile', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  x.lookupId = 'NEW';   // lookups are broken, so everyone keeps waiting
  await F.feed([{ id: 'p', handle: 'pal', following: true }, { id: 'me', handle: 'myself', userId: '42' }, ...people(1)]);
  for (const handle of ['pal', 'myself']) await F.send({ type: 'account', handle });
  await F.pass(30 * MINUTE);
  await F.send({ type: 'set', changes: { community: false } }); await F.send({ type: 'set', changes: { community: true } }); await F.pass(30 * MINUTE);
  assert.deepEqual(names(x), ['u0']);
});
test('nor when they were strangers before', async () => {
  const storage = { settings: { ...settings, community: false, blocked: { India: 'all' } } }, x = pretendX({ accounts }), F = await startFirefox(x, storage);
  x.lookupId = 'NEW';
  await F.feed(people(3));
  await F.feed([{ id: '1', handle: 'u0', following: true }]);
  await F.pass(MINUTE); F.quit();
  x.lookupId = null;
  storage.settings.community = true;
  const G = await startFirefox(x, storage);
  await G.pass(HOUR);
  assert.deepEqual([names(x), given(x)], [['u1', 'u2'], ['u1', 'u2']]);
});
test('answers wait to be given back; whoever is followed or whitelisted meanwhile is left out', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } });
  await F.feed(people(4)); await F.pass(20_000);
  await F.feed([{ id: '1', handle: 'u0', following: true }]);
  await F.send({ type: 'whitelist', add: ['u1'] });
  await F.pass(HOUR);
  assert.deepEqual(given(x), ['u2', 'u3']);
});
test('only authors from feeds are asked about, not from profiles or bookmarks', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  await F.feed(people(3), 'Bookmarks'); await F.feed(people(3, {}, 10), 'UserTweets'); await F.pass(20 * MINUTE);
  assert.deepEqual(names(x), []);
});
test('odd rows do no harm: the names of JavaScript built-ins, null, and rows without a place', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } }), t = x.t / 1000 - 60;
  listSays(x, () => say({ results: { u0: { l: 'constructor', d: 'constructor', t }, u1: null, u2: { t }, u3: { l: 'India', d: 'India App Store', a: true, t }, u4: { l: '__proto__', d: 'toString App Store', t }, u5: 7 } }));
  const left = await F.feed(people(6));
  assert.deepEqual(left, ['1', '2', '3', '5', '6']);
  const drawn = structuredClone(await F.send({ type: 'posts', ids: left }));
  assert.equal(drawn.length, 5);
  structuredClone(await F.send({ type: 'status' }));
  await F.pass(HOUR);
  assert.ok(x.lookups.some(l => l.h === 'u2'), 'X was asked about the row without a place');
});
test('an answer from X is never replaced by the list', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings });
  let answer;
  listSays(x, () => new Promise(r => { answer = () => r(say({ results: { u0: { l: 'Canada', d: 'Canada App Store', a: true, t: x.t / 1000 - 60 } } })); }));
  const feed = F.feed(people(1));
  await F.xAsks('AAA', 'u0');   // meanwhile the user opens the About page
  answer(); await feed;
  assert.equal(F.storage['a:u0'].shared, undefined);
});
test('a wrong id from the list does not lose the mute', async () => {
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings, waiting: ['u3', 'u6', 'u9', 'u0'].map((handle, i) => ({ handle, priority: 3, seen: 9 - i, marks: { feed: true } })) });
  listSays(x, () => say({ results: { u0: { l: 'India', d: 'India App Store', a: true, t: x.t / 1000 - 60, id: 'stale' } } }));
  await F.pass(HOUR);
  assert.deepEqual(muted(x), ['u0', 'u3', 'u6', 'u9']);
});
test('no lookups to confirm mutes once muting is off, and visited profiles go first', async () => {
  const x = pretendX({ accounts, community: () => 'India' }), F = await startFirefox(x, { settings });
  await F.feed(people(100)); await F.feed(people(100, {}, 100)); await F.pass(16 * MINUTE);
  const before = x.lookups.length;
  await F.send({ type: 'account', handle: 'visited' }); await F.pass(15 * MINUTE);
  assert.ok(x.lookups.findIndex(l => l.h === 'visited') <= before + 1);
  await F.send({ type: 'set', changes: { blocked: { India: 'all' } } });
  const then = x.lookups.length;
  await F.pass(2 * HOUR);
  assert.ok(x.lookups.length - then <= 1, `${x.lookups.length - then} more`);
  await F.send({ type: 'set', changes: { blocked: { India: 'mute' } } }); await F.pass(2 * HOUR);
  assert.deepEqual(muted(x), indians(200));
});
test('an account X keeps refusing is not tried without end', async () => {
  const x = pretendX({ accounts, community: () => 'India', trouble: (x, url) => url.includes('AboutAccountQuery') ? 500 : null }), F = await startFirefox(x, { settings });
  await F.feed(people(1)); await F.pass(24 * HOUR);
  const day = x.asked;
  await F.pass(48 * HOUR);
  assert.ok(x.asked - day <= 100, `${x.asked - day} in two days`);
});
test('answers the list refuses are not sent again and again; none go out while eXcise is off', async () => {
  let status = 400, tries = 0;
  const x = pretendX({ accounts }), F = await startFirefox(x, { settings: { ...settings, blocked: { India: 'all' } } }), real = x.answer;
  x.answer = (url, ...a) => url.endsWith('/contribute') && ++tries && status ? { ok: false, status, headers: { get: () => null } } : real(url, ...a);
  await F.feed(people(3)); await F.pass(3 * HOUR);
  assert.equal(tries, 1);
  status = null;
  await F.feed(people(3, {}, 10)); await F.pass(5000);
  await F.send({ type: 'set', changes: { enabled: false } }); await F.pass(HOUR);
  assert.equal(tries, 1);
});
