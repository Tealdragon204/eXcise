'use strict';
const test = require('node:test'), assert = require('node:assert');
const load = require('./load');
const FILES = ['shared/countries.js', 'shared/rules.js', 'background/feed.js', 'background/lookups.js', 'background/actions.js', 'background/store.js', 'background/index.js'];

// A fake Firefox. X answers lookups from `abouts`; everything sent to X is recorded in `calls`.
async function start({ settings, abouts = {}, stored = {} } = {}) {
  const storage = { ...stored, ...(settings && { settings }) }, calls = [], hooks = {}, told = [], errors = [];
  const event = name => ({ addListener: f => { hooks[name] = f; } });
  const browser = {
    storage: { local: { get: async () => structuredClone(storage), set: async o => { Object.assign(storage, structuredClone(o)); } } },
    cookies: { getAll: async ({ name }) => [{ value: { ct0: 'CSRF', twid: 'u%3D42' }[name] }] },
    tabs: { query: async () => [{ id: 1 }], sendMessage: async (_, m) => { told.push(m); } },
    runtime: { getURL: () => 'moz-extension://me/', onMessage: event('message'), openOptionsPage() {} },
    browserAction: { onClicked: event('click') },
    webRequest: { onBeforeRequest: event('request'), onBeforeSendHeaders: event('headers'), filterResponseData: () => browser.filter = { written: [], write(b) { this.written.push(b); }, close() { this.closed = true; }, disconnect() {} } },
  };
  const fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method ?? 'GET', body: opts.body });
    const handle = url.includes('AboutAccountQuery') && JSON.parse(new URL(url).searchParams.get('variables')).screenName;
    return { status: 200, headers: { get: h => ({ 'x-rate-limit-remaining': '40', 'x-rate-limit-reset': String(Date.now() / 1000 + 900) })[h] ?? null },
      json: async () => ({ data: { user_result_by_screen_name: { result: { about_profile: abouts[handle] } } } }) };
  };
  load(FILES, ['judge'], { console: { error: (...a) => errors.push(a) }, browser, fetch, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, clearTimeout,
    setTimeout: (...a) => setTimeout(...a).unref(),   // the queues nap for seconds; do not make Node wait for that
    structuredClone });
  await tick();
  const send = m => hooks.message(m);
  const respond = async (op, body) => {
    hooks.request({ requestId: '1', url: `https://x.com/i/api/graphql/ID9/${op}?variables=%7B%22screenName%22%3A%22Opened%22%7D`, originUrl: 'https://x.com/home' });
    const f = browser.filter;
    f.ondata({ data: new TextEncoder().encode(body).buffer });
    await f.onstop();
    assert.ok(f.closed);
    return new TextDecoder().decode(f.written[0]);
  };
  return { send, respond, calls, storage, told, hooks, errors };
}
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const entry = (id, handle, text, following = false, uid = 'u' + handle) => ({ entryId: 'tweet-' + id, content: { itemContent: { tweet_results: { result: { __typename: 'Tweet', rest_id: id, core: { user_results: { result: { rest_id: uid, core: { screen_name: handle }, relationship_perspectives: { following } } } }, legacy: { full_text: text } } } } } });
const home = (...entries) => JSON.stringify({ data: { instructions: [{ type: 'TimelineAddEntries', entries }] } });
const shown = body => JSON.parse(body).data.instructions[0].entries.map(e => e.entryId.slice(6)).join();
const IN = { source: 'India App Store', account_based_in: 'United States' };
const blockIndia = { blocked: { India: 'all' } };

test('known blocked accounts never reach the page; followed and own posts do', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN, 'a:pal': IN, 'a:me': IN } });
  const out = await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), entry('2', 'Pal', 'x', true), entry('3', 'Me', 'x', false, '42'), entry('4', 'New', 'x')));
  assert.deepEqual(b.errors, []);
  assert.equal(shown(out), '2,3,4');
  const { activity } = await b.send({ type: 'status' });
  assert.deepEqual(activity.map(a => [a.id, a.handle, a.reason]), [['1', 'Bad', 'India']]);
});
test('profile pages are never filtered', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN } });
  assert.equal(shown(await b.respond('UserTweets', home(entry('1', 'Bad', 'x')))), '1');
});
test('"dim" keeps posts in the feed and marks them', async () => {
  const b = await start({ settings: { ...blockIndia, action: 'dim' }, stored: { 'a:bad': IN } });
  assert.equal(shown(await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x')))), '1');
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'dim');
});
test('an unknown account on a topic is dimmed, looked up, then hidden, saved and muted', async () => {
  const b = await start({ settings: { ...blockIndia, autoAction: 'mute' }, abouts: { bad: IN } });
  const answer = b.respond('HomeTimeline', home(entry('1', 'Bad', 'the election')));
  assert.equal(shown(await answer), '1');
  await tick();
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'hide');
  assert.equal(b.storage['a:bad'].source, 'India App Store');
  assert.ok(b.told.length);
  const post = b.calls.filter(c => c.method === 'POST');
  assert.equal(post.length, 1);
  assert.match(post[0].url, /mutes\/users\/create\.json$/);
  assert.equal(String(post[0].body), 'screen_name=bad');
});
test('nothing is muted or blocked while auto-action is off', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'election')));
  await tick();
  assert.equal(b.calls.filter(c => c.method === 'POST').length, 0);
});
test('visiting a blocked account\'s profile does not mute it', async () => {
  const b = await start({ settings: { ...blockIndia, autoAction: 'block' }, stored: { 'a:bad': IN } });
  await b.respond('UserTweets', home(entry('1', 'Bad', 'x')));
  await tick();
  assert.equal(b.calls.filter(c => c.method === 'POST').length, 0);
});
test('opening an About page saves its answer for free and teaches the lookup ID', async () => {
  const b = await start({ abouts: {} });
  await b.respond('AboutAccountQuery', JSON.stringify({ data: { user_result_by_screen_name: { result: { about_profile: IN } } } }));
  assert.equal(b.storage['a:opened'].source, 'India App Store');
  assert.equal(b.storage.lookupId, 'ID9');
});
test('data it cannot read is passed through untouched', async () => {
  const b = await start({ settings: blockIndia });
  assert.equal(await b.respond('HomeTimeline', '{not json'), '{not json');
  assert.equal(await b.respond('HomeTimeline', '{"data":{"instructions":[{"entries":[null]}]}}'), '{"data":{"instructions":[{"entries":[null]}]}}');
  assert.equal(b.errors.length, 2);
});
test('undo unmutes and whitelists', async () => {
  const b = await start({ settings: { ...blockIndia, autoAction: 'mute' }, stored: { 'a:bad': IN, actions: { queue: [], log: [{ handle: 'bad', action: 'mute', country: 'India', status: 'done', time: 1 }] } } });
  await b.send({ type: 'undo', handle: 'bad' });
  await tick();
  assert.match(b.calls.find(c => c.method === 'POST').url, /mutes\/users\/destroy\.json$/);
  assert.deepEqual([...(await b.send({ type: 'settings' })).whitelist], ['bad']);
});
test('login tokens are never stored', async () => {
  const b = await start({ settings: { ...blockIndia, autoAction: 'mute' }, abouts: { bad: IN } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'election')));
  await tick(700);
  assert.ok(!JSON.stringify(b.storage).includes('CSRF'));
});
test('accounts on screen are looked up before ones further down the feed', async () => {
  const b = await start({ settings: blockIndia, stored: { waiting: [{ handle: 'warm', priority: 1, seen: 1 }] } });
  await b.respond('HomeTimeline', home(entry('1', 'First', 'x'), entry('2', 'Second', 'x'), entry('3', 'Third', 'x')));
  await b.send({ type: 'posts', ids: ['3'] });
  await tick(2300);
  const asked = b.calls.filter(c => c.url.includes('AboutAccountQuery')).map(c => JSON.parse(new URL(c.url).searchParams.get('variables')).screenName);
  assert.deepEqual(asked.slice(0, 2), ['warm', 'third']);
});
