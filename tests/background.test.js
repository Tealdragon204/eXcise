'use strict';
const test = require('node:test'), assert = require('node:assert');
const load = require('./load');
const FILES = ['shared/countries.js', 'shared/rules.js', 'background/feed.js', 'background/cards.js', 'background/mp4.js', 'background/combine.js', 'background/gif.js', 'background/lookups.js', 'background/community.js', 'background/actions.js', 'background/portions.js', 'background/store.js', 'background/wrong.js', 'background/hidden.js', 'background/index.js'];

// A fake Firefox. X answers lookups from `abouts`; everything sent to X is recorded in `calls`.
async function start({ draw = () => {}, combine = null, gif = null, refuses = () => null, cancels = false, webCodecs = false, fits = () => true, absent = [], given, at = 'https://x.com/home', front = null, settings, abouts = {}, stored = {}, follows = [], reply, timers = null } = {}) {
  const storage = { ...stored, ...(settings && { settings }) }, calls = [], hooks = {}, told = [], errors = [], badges = [], opened = [];
  const tabs = [{ id: 1 }], views = [];
  const event = name => ({ addListener: f => { hooks[name] = f; } });
  const browser = {
    storage: { local: { get: async () => structuredClone(storage), set: async o => { Object.assign(storage, structuredClone(o)); } } },
    cookies: { getAll: async ({ name }) => [{ value: { ct0: 'CSRF', twid: 'u%3D42' }[name] }] },
    tabs: { onRemoved: event('tabClosed'), query: async () => tabs, get: async () => ({ url: at }), create: async t => { opened.push(t); return { id: 9 }; }, sendMessage: async (_, m) => { if (m.type === 'inFront') return front; told.push(m); } },
    permissions: { onRemoved: event('permissionGone'), getAll: async () => ({ origins: ['https://x.com/*'], data_collection: given }) }, extension: { getViews: () => views },
    runtime: { onUpdateAvailable: { addListener: f => { hooks.newVersion = f; } }, onInstalled: event('installed'), reload() { hooks.reloaded = true; }, getURL: (path = '') => 'moz-extension://me/' + path, onMessage: event('message'), openOptionsPage() {}, getManifest: () => ({ version: '9.9' }), getBrowserInfo: async () => ({ name: 'LibreWolf', version: '162' }) },
    menus: { create() {}, onClicked: event('menu') }, commands: { onCommand: event('command') },
    browserAction: { onClicked: event('click'), setBadgeText: ({ text }) => badges.push(text) },
    downloads: { download: async o => { calls.push({ download: { ...o } }); if (cancels) throw new Error('Download canceled by the user'); return calls.length; }, cancel: async () => {}, search: async ({ id }) => { const error = refuses(calls[id - 1].download.url); return [{ id, state: error === 'stall' ? 'in_progress' : error ? 'interrupted' : 'complete', error }]; }, erase: async ({ id }) => { calls[id - 1].erased = true; }, onChanged: { addListener() {}, removeListener() {} } },
    webRequest: { onBeforeRequest: { addListener: (f, filter) => { hooks[filter.urls[0].includes('friendships') ? 'follow' : 'request'] = f; } }, onBeforeSendHeaders: event('headers'), filterResponseData: () => browser.filter = { written: [], write(b) { this.written.push(b); }, close() { this.closed = true; }, disconnect() {} } },
  };
  for (const name of absent) delete browser[name];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method ?? 'GET', body: opts.body });
    const own = reply?.(url);
    if (own) return { status: own.refused ?? 200, headers: { get: () => null }, json: async () => own };
    if (url.includes('friendships/lookup')) {
      const h = new URL(url).searchParams.get('screen_name');
      return { status: 200, headers: { get: () => null }, json: async () => [{ id_str: 'u' + h, screen_name: h, connections: follows.includes(h) ? ['following'] : ['none'] }] };
    }
    const handle = url.includes('AboutAccountQuery') && JSON.parse(new URL(url).searchParams.get('variables')).screenName;
    return { status: 200, headers: { get: h => ({ 'x-rate-limit-remaining': '40', 'x-rate-limit-reset': String(Date.now() / 1000 + 900) })[h] ?? null },
      json: async () => ({ data: { user_result_by_screen_name: { result: { about_profile: abouts[handle] } } } }) };
  };
  load(FILES, ['x: drawCards = async cards => { globalThis.fakeDraw(cards); return cards.map(() => new Blob([])); }', 'y: combineVideo = globalThis.fakeCombine ?? (async (card, file, dark, onProgress) => { onProgress(.5); return new Blob([]); })', 'z: makeGif = globalThis.fakeGif', 'v: onOneCard = async (card, file) => globalThis.fakeFits(card) ? { card, file } : null', 'w: byItself = async (card, file) => ({ card, file, alone: true })'],   // no page to draw on here
    { fakeFits: fits, fakeDraw: draw, ...(combine && { fakeCombine: combine }), fakeGif: gif, console: { error: (...a) => errors.push(a) }, browser, fetch, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, clearTimeout: timers?.clearTimeout ?? clearTimeout, AbortSignal: { timeout: () => undefined },
    setTimeout: timers?.setTimeout ?? ((...a) => setTimeout(...a).unref()),   // the queues nap for seconds; do not make Node wait for that
    structuredClone,
    ...(webCodecs && { VideoEncoder: class { static isConfigSupported = async () => ({ supported: webCodecs !== 'no H.264' }); }, VideoDecoder: class {} }) });
  await tick();
  // Like the page: a save names the choice as the menu showed it.
  const send = async m => hooks.message(m.type === 'save' && !m.text ? { ...m, text: (await hooks.message({ type: 'saves', id: m.id }))[m.n] } : m);
  const respond = async (op, body) => {
    hooks.request({ requestId: '1', tabId: 1, url: `https://x.com/i/api/graphql/ID9/${op}?variables=%7B%22screenName%22%3A%22Opened%22%7D`, originUrl: 'https://x.com/home' });
    const f = browser.filter;
    f.ondata({ data: new TextEncoder().encode(body).buffer });
    await f.onstop();
    assert.ok(f.closed);
    return new TextDecoder().decode(f.written[0]);
  };
  return { opened, views, filter: () => browser.filter, badges, send, respond, calls, storage, told, hooks, errors, tabs };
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
test('a video hidden once is gone from every post, and never leads to a mute', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, stored: { 'a:ann': { source: 'Canada App Store' }, 'a:bob': { source: 'Canada App Store' } } });
  const video = (id, handle) => { const e = entry(id, handle, 'x'); e.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [{ id_str: '7', type: 'video', media_url_https: 'https://x/7' }] }; return e; };
  assert.equal(shown(await b.respond('HomeTimeline', home(video('1', 'Ann'), entry('2', 'Bob', 'x')))), '1,2');
  const [p] = await b.send({ type: 'posts', ids: ['1'] });
  assert.deepEqual(p.media.map(m => ({ ...m })), [{ id: '7', kind: 'video' }]);
  await b.send({ type: 'media', add: { ...p.media[0], handle: 'Ann', post: '1' } });
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'hide', 'also on the page already open');
  assert.equal(shown(await b.respond('HomeTimeline', home(video('3', 'Bob'), entry('4', 'Bob', 'x')))), '4');
  assert.equal(b.storage.settings.hiddenMedia.length, 1);
  await tick();
  assert.ok(!b.calls.some(c => /mutes|blocks/.test(c.url)));
  await b.send({ type: 'media', remove: '7' });
  assert.equal(shown(await b.respond('HomeTimeline', home(video('5', 'Bob')))), '5');
});
const quoting = (e, q) => { e.content.itemContent.tweet_results.result.quoted_status_result = { result: q.content.itemContent.tweet_results.result }; return e; };
test('a post that quotes a blocked account goes too, unless the user follows who quotes it or who is quoted', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN, 'a:pal': IN } });
  const out = await b.respond('HomeTimeline', home(quoting(entry('1', 'Ann', 'x'), entry('91', 'Bad', 'y')), quoting(entry('2', 'Fay', 'x', true), entry('92', 'Bad', 'y')), quoting(entry('3', 'Ann', 'x'), entry('93', 'Pal', 'y', true)), entry('4', 'Ann', 'x')));
  assert.deepEqual(b.errors, []);
  assert.equal(shown(out), '2,3,4');
  assert.equal((await b.send({ type: 'status' })).activity[0].reason, 'India, quoting @Bad');
  const [p] = await b.send({ type: 'posts', ids: ['2'] });
  assert.deepEqual([p.verdict, p.quoted.handle, p.quoted.country], ['show', 'Bad', 'India']);
});
test('quoted accounts are looked up, then judged and muted like any other in the feed', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, abouts: { Bad: IN, bad: IN, ann: { source: 'Canada App Store' } } });
  await b.respond('HomeTimeline', home(quoting(entry('1', 'Ann', 'x'), entry('91', 'Bad', 'y'))));
  await tick(1300);
  assert.ok(b.storage['a:bad']);
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'hide');
  await tick(200);
  assert.equal(b.calls.filter(c => /mutes/.test(c.url)).length, 1);
});
test('ragebait does not get through by being quoted', async () => {
  const b = await start({}), bait = entry('91', 'Bad', 'men are odd');
  Object.assign(bait.content.itemContent.tweet_results.result.legacy, { reply_count: 400, favorite_count: 100 });
  assert.equal(shown(await b.respond('HomeTimeline', home(quoting(entry('1', 'Ann', 'look'), bait), entry('2', 'Ann', 'x')))), '2');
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
  const b = await start({ settings: { blocked: { India: 'mute' } }, abouts: { bad: IN } });
  const answer = b.respond('HomeTimeline', home(entry('1', 'Bad', 'the election')));
  assert.equal(shown(await answer), '1');
  await tick();
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'hide');
  assert.equal(b.storage['a:bad'].source, 'India App Store');
  assert.ok(b.told.length);
  const post = b.calls.filter(c => c.method === 'POST');
  assert.equal(post.length, 1);
  assert.match(post[0].url, /mutes\/users\/create\.json$/);
  assert.equal(post[0].body.get('screen_name'), 'bad');
});
test('a place that is only hidden gets nobody muted or blocked', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'election')));
  await tick();
  assert.equal(b.calls.filter(c => c.method === 'POST').length, 0);
});
test('visiting a blocked account\'s profile does not mute it', async () => {
  const b = await start({ settings: { blocked: { India: 'block' } }, stored: { 'a:bad': IN } });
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
  const b = await start({ settings: { blocked: { India: 'mute' } }, stored: { 'a:bad': IN, actions: { queue: [], log: [{ handle: 'bad', action: 'mute', country: 'India', status: 'done', time: 1 }] } } });
  await b.send({ type: 'undo', handle: 'bad' });
  await tick();
  assert.match(b.calls.find(c => c.method === 'POST').url, /mutes\/users\/destroy\.json$/);
  assert.deepEqual([...(await b.send({ type: 'settings' })).whitelist], ['bad']);
});
test('the old setting for all places moves to each place that hid everything', async () => {
  const b = await start({ settings: { blocked: { India: 'all', Kenya: 'topics', Canada: 'off' }, autoAction: 'block' } });
  const after = await b.send({ type: 'settings' });
  assert.deepEqual({ ...after.blocked }, { India: 'block', Kenya: 'topics', Canada: 'off' });
  assert.equal(after.autoAction, undefined);
  const off = await (await start({ settings: { ...blockIndia, autoAction: 'off' } })).send({ type: 'settings' });
  assert.deepEqual({ ...off.blocked }, { India: 'all' });
});
test('an account un-whitelisted after an undo is muted again, but not while whitelisted', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, stored: { 'a:bad': { ...IN, feed: true }, actions: { queue: [], log: [{ handle: 'bad', action: 'mute', country: 'India', status: 'done', time: 1 }] } } });
  await b.send({ type: 'undo', handle: 'bad' });
  await tick(60);
  assert.deepEqual(posted(b), ['mutes/users/destroy bad']);
  await b.respond('HomeTimeline', home(entry('1', 'bad', 'x')));
  await tick(120);
  assert.deepEqual(posted(b), ['mutes/users/destroy bad'], 'whitelisted: no mute again');
  await b.send({ type: 'whitelist', remove: ['bad'] });
  await tick(8600);   // the queue rests 8 seconds between sends, unmute included
  assert.deepEqual(posted(b), ['mutes/users/destroy bad', 'mutes/users/create bad']);
});
test('whitelisting an account eXcise muted takes the mute back', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, stored: { 'a:bad': IN, actions: { queue: [], log: [{ handle: 'bad', action: 'mute', country: 'India', status: 'done', time: 1 }] } } });
  await b.send({ type: 'whitelist', add: ['Bad'] });
  await tick(60);
  assert.deepEqual(posted(b), ['mutes/users/destroy bad']);
});
test('login tokens are never stored', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, abouts: { bad: IN } });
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

const posted = b => b.calls.filter(c => c.method === 'POST').map(c => c.url.match(/1\.1\/(.+)\.json/)[1] + ' ' + c.body.get('screen_name'));
const queued = (...hs) => ({ queue: hs.map(handle => ({ handle, country: 'India', tries: 0 })), log: [] });
const blocking = { blocked: { India: 'block' } };

test('someone followed after their post loaded is not blocked, and their post stays', async () => {
  const b = await start({ settings: blocking, abouts: { pal: IN }, follows: ['pal'] });
  await b.respond('HomeTimeline', home(entry('1', 'pal', 'x')));
  await tick(60);
  assert.deepEqual(posted(b), []);
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'show');
});
test('pressing Follow on X counts at once', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:pal': IN } });
  await b.respond('HomeTimeline', home(entry('1', 'pal', 'x')));
  b.hooks.follow({ url: 'https://x.com/i/api/1.1/friendships/create.json', requestBody: { formData: { user_id: ['upal'] } } });
  await tick();
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'show');
  b.hooks.follow({ url: 'https://x.com/i/api/1.1/friendships/destroy.json', requestBody: { formData: { user_id: ['upal'] } } });
  await tick();
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].verdict, 'hide');
});
test('a queue restored after a restart does not block someone the user follows', async () => {
  const b = await start({ settings: blocking, stored: { 'a:pal': IN, actions: queued('pal') }, follows: ['pal'] });
  await tick(60);
  assert.deepEqual(posted(b), []);
  assert.equal((await b.send({ type: 'status' })).actions.queue.length, 0);
});
test('nobody is blocked when X does not say whether the user follows them', async () => {
  const b = await start({ settings: blocking, stored: { 'a:bad': IN, actions: queued('bad') }, reply: url => url.includes('friendships/lookup') && [{ id_str: '1' }] });
  await tick(60);
  assert.deepEqual(posted(b), []);
});
test('switching from block to mute applies to accounts already queued', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' } }, stored: { 'a:bad': IN, actions: queued('bad') } });
  await tick(60);
  assert.deepEqual(posted(b), ['mutes/users/create bad']);
});
test('switching a place to hiding only spares accounts already queued', async () => {
  for (const mode of ['all', 'topics', 'off']) {
    const b = await start({ settings: { blocked: { India: mode } }, stored: { 'a:bad': IN, actions: queued('bad') } });
    await tick(60);
    assert.deepEqual(posted(b), []);
  }
});
test('an error answer from X is not saved as "no country"', async () => {
  const b = await start({ settings: blockIndia, reply: url => url.includes('AboutAccountQuery') && { errors: [{ message: 'Timeout' }], data: {} } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x')));
  await tick(60);
  assert.equal(b.storage['a:bad'], undefined);
  assert.equal((await b.send({ type: 'status' })).lookups.waiting, 1);
});
test('an error on an About page the user opens does not erase a saved answer', async () => {
  const b = await start({ stored: { 'a:opened': IN } });
  await b.respond('AboutAccountQuery', '{"errors":[{"message":"Timeout"}],"data":{}}');
  assert.equal(b.storage['a:opened'].source, 'India App Store');
});
test('whitelist and place changes are single edits, so an old settings tab cannot undo newer ones', async () => {
  const b = await start({ settings: { whitelist: ['friend'], blocked: { Ghana: 'all', Kenya: 'all' } } });
  await b.send({ type: 'whitelist', add: ['Nasa'], remove: ['gone'] });
  await b.send({ type: 'place', name: 'Pakistan', mode: 'all' });
  await b.send({ type: 'place', name: 'Kenya', mode: null });
  const s = await b.send({ type: 'settings' });
  assert.deepEqual([...s.whitelist], ['friend', 'nasa']);
  assert.deepEqual({ ...s.blocked }, { Ghana: 'all', Pakistan: 'all' });
});
test('Activity lists posts hidden after a place is blocked, and drops posts that turned out fine', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:late': { source: 'Ghana App Store' } }, abouts: { fine: { source: 'Canada App Store' } } });
  await b.respond('HomeTimeline', home(entry('1', 'Late', 'x'), entry('2', 'fine', 'election')));
  await tick(60);
  await b.send({ type: 'place', name: 'Ghana', mode: 'all' });
  await b.send({ type: 'posts', ids: ['1', '2'] });
  assert.deepEqual((await b.send({ type: 'status' })).activity.map(a => [a.handle, a.verdict]), [['Late', 'hide']]);
});

test('the button on a video saves that one, the best there is, under a readable name; the post has only its picture left', async () => {
  const b = await start({});
  const e = entry('1', 'Ann', 'x');
  e.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [{ type: 'video', media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/5/img/Still.jpg', video_info: { duration_millis: 1000, variants: [
    { content_type: 'video/mp4', bitrate: 800, url: 'https://cdn.example/480x270/low.mp4' }, { content_type: 'video/mp4', bitrate: 900, url: 'https://cdn.example/1280x720/high.mp4' }] } }] };
  await b.respond('UserTweets', home(e));
  assert.deepEqual([...await b.send({ type: 'saves', id: '1' })], ['Picture of the post']);
  assert.deepEqual([...await b.send({ type: 'videos', keys: ['Still', 'an ad'] })], ['Still']);
  await b.send({ type: 'saveVideo', key: 'Still' });
  assert.deepEqual(b.calls.filter(c => c.download).map(c => c.download), [{ url: 'https://cdn.example/1280x720/high.mp4', filename: 'Ann-1.mp4', conflictAction: 'uniquify' }]);
  await assert.rejects(b.send({ type: 'saveVideo', key: 'an ad' }), /reload/);
});

test('a video the server refuses is tried in its other sizes, and if none comes the user hears about it', async () => {
  const video = { type: 'video', media_url_https: 'https://pbs.twimg.com/Still.jpg', video_info: { variants: [1, 2, 3].map(n => ({ content_type: 'video/mp4', bitrate: n, url: `https://cdn.example/${n}.mp4` })) } };
  const run = async refuses => { const b = await start({ refuses }); await b.respond('HomeTimeline', home(withMedia('1', [video]))); const error = await b.send({ type: 'saveVideo', key: 'Still' }).then(() => null, e => e.message); return [b.calls.filter(c => c.download).map(c => c.download.url.at(-5) + (c.erased ? ' erased' : '')).join(), error]; };
  assert.deepEqual(await run(url => url.includes('3.mp4') ? 'SERVER_FORBIDDEN' : null), ['3 erased,2', null]);
  const [tried, error] = await run(() => 'SERVER_FORBIDDEN');
  assert.equal(tried, '3 erased,2 erased,1');
  assert.match(error, /SERVER_FORBIDDEN/);
  assert.deepEqual(await run(() => 'USER_CANCELED'), ['3', null]);
  assert.match((await run(() => 'FILE_NO_SPACE')).join(), /^3,.*FILE_NO_SPACE/);
});

test('a download that stalls is given up after a while, and the next size is tried', async () => {
  const pending = [];
  let nid = 0;
  const timers = { setTimeout: (f, ms) => { const id = ++nid; pending.push({ id, f, ms }); return id; }, clearTimeout: id => { const i = pending.findIndex(t => t.id === id); if (i >= 0) pending.splice(i, 1); }, fire: ms => pending.splice(0).filter(t => t.ms === ms).forEach(t => t.f()) };
  const video = { type: 'video', media_url_https: 'https://pbs.twimg.com/Still.jpg', video_info: { variants: [1, 2, 3].map(n => ({ content_type: 'video/mp4', bitrate: n, url: `https://cdn.example/${n}.mp4` })) } };
  const b = await start({ timers, refuses: url => url.includes('3.mp4') ? 'stall' : url.includes('2.mp4') ? 'SERVER_FORBIDDEN' : null });
  await b.respond('HomeTimeline', home(withMedia('1', [video])));
  const saving = b.send({ type: 'saveVideo', key: 'Still' }).then(() => 'saved', e => e.message);
  await tick();
  timers.fire(30_000);   // no progress for 30 seconds
  assert.equal(await Promise.race([saving, tick(500).then(() => 'hangs')]), 'saved');
  assert.deepEqual(b.calls.filter(c => c.download).map(c => c.download.url.at(-5) + (c.erased ? ' erased' : '')), ['3 erased', '2 erased', '1']);
});
test('"Who to follow" inside the feed goes when it is switched off, and stays otherwise', async () => {
  const wtf = { entryId: 'who-to-follow-123', content: { items: [{ item: { itemContent: { user_results: {} } } }] } };
  const left = async cleanup => shown(await (await start({ settings: { cleanup } })).respond('HomeTimeline', home(entry('1', 'A', 'x'), wtf)));
  assert.equal(await left({ hideWhoToFollow: true }), '1');
  assert.notEqual(await left({}), '1');
});

test('offers the whole thread once X has loaded more of it', async () => {
  const b = await start({});
  const reply = entry('2', 'Ann', 'more');
  reply.content.itemContent.tweet_results.result.legacy.in_reply_to_status_id_str = '1';
  await b.respond('HomeTimeline', home(reply));
  assert.deepEqual([...await b.send({ type: 'saves', id: '2' })], ['Picture of the post']);
  await b.respond('TweetDetail', home(entry('1', 'Bob', 'first'), reply));
  assert.deepEqual([...await b.send({ type: 'saves', id: '2' })], ['Picture of the post', 'Picture of the thread, 2 posts']);
});

test('pictures with photos are saved as JPEG, text alone as PNG', async () => {
  const b = await start({});
  const photo = entry('1', 'Ann', 'x'), quoting = entry('2', 'Bob', 'y');
  photo.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/a.jpg' }] };
  quoting.content.itemContent.tweet_results.result.quoted_status_result = { result: photo.content.itemContent.tweet_results.result };
  await b.respond('HomeTimeline', home(photo, quoting, entry('3', 'Cy', 'z')));
  for (const [id, name] of [['1', 'Ann-1.jpg'], ['2', 'Bob-2.jpg'], ['3', 'Cy-3.png']]) await b.send({ type: 'save', id, n: 0 });
  assert.deepEqual(b.calls.filter(c => c.download).map(c => c.download.filename), ['Ann-1.jpg', 'Bob-2.jpg', 'Cy-3.png']);
});

const gifMedia = name => ({ type: 'animated_gif', media_url_https: 'https://pbs.twimg.com/tweet_video_thumb/a.jpg', video_info: { variants: [{ content_type: 'video/mp4', bitrate: 0, url: `https://cdn.example/${name}.mp4` }] } });
const names = b => b.calls.filter(c => c.download).map(c => c.download.filename);
test('offers the videos together with their post, and shows progress', async () => {
  const b = await start({ webCodecs: true });
  const e = entry('1', 'Ann', 'x'), q = entry('2', 'Bob', 'y');
  e.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [gifMedia('a'), gifMedia('b')] };
  q.content.itemContent.tweet_results.result.quoted_status_result = { result: e.content.itemContent.tweet_results.result };
  await b.respond('HomeTimeline', home(e, q));
  assert.deepEqual([...await b.send({ type: 'saves', id: '1' })].slice(0, 2), ['2 GIFs with the post', 'Picture of the post']);
  assert.equal([...await b.send({ type: 'saves', id: '2' })][0], '2 GIFs from @Ann with the post');
  await b.send({ type: 'save', id: '1', n: 0 });
  assert.deepEqual(names(b), ['Ann-1 1 post.jpg', 'Ann-1 2 video.mp4', 'Ann-1 3 video.mp4'], 'several videos are numbered on');
  assert.deepEqual(b.badges, ['50%', '', '50%', '']);
});

test('turning eXcise on hides posts that loaded while it was off', async () => {
  const b = await start({ settings: { ...blockIndia, enabled: false }, stored: { 'a:bad': IN } });
  assert.equal(shown(await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x')))), '1');
  await b.send({ type: 'set', changes: { enabled: true } });
  const [p] = await b.send({ type: 'posts', ids: ['1'] });
  assert.deepEqual([p.verdict, p.inFeed], ['hide', true]);
});
test('no lookups while eXcise is off, nor for accounts whitelisted since', async () => {
  const waiting = [{ handle: 'pal', priority: 1, seen: 1 }, { handle: 'other', priority: 2, seen: 1 }];
  const asked = b => b.calls.filter(c => c.url?.includes('AboutAccountQuery')).length;
  const off = await start({ settings: { enabled: false }, stored: { waiting } });
  assert.equal(asked(off), 0);
  await off.send({ type: 'set', changes: { enabled: true, whitelist: ['pal'] } });
  await tick();
  assert.deepEqual(off.calls.map(c => c.url).filter(u => u.includes('About')).map(u => JSON.parse(new URL(u).searchParams.get('variables')).screenName), ['other']);
});
test('a handle that now belongs to someone else is neither judged by the old answer nor muted', async () => {
  const b = await start({ settings: blocking, stored: { 'a:bad': { ...IN, id: 'uOld' } } });
  await b.respond('HomeTimeline', home(entry('1', 'bad', 'x')));
  assert.equal((await b.send({ type: 'posts', ids: ['1'] }))[0].known, false);
  const c = await start({ settings: blocking, stored: { 'a:bad': { ...IN, id: 'uOld' }, actions: { queue: [{ handle: 'bad', tries: 0 }], log: [] } } });
  await tick(60);
  assert.deepEqual(posted(c), []);
});
test('posts X marks as sensitive can be hidden, but not from people the user follows', async () => {
  const mark = e => { e.content.itemContent.tweet_results.result.legacy.possibly_sensitive = true; return e; };
  const feed = () => home(mark(entry('1', 'A', 'x')), mark(entry('2', 'Pal', 'x', true)), entry('3', 'B', 'x'));
  assert.equal(shown(await (await start({})).respond('HomeTimeline', feed())), '1,2,3');
  const b = await start({ settings: { ...blocking, hideSensitive: true } });
  assert.equal(shown(await b.respond('HomeTimeline', feed())), '2,3');
  assert.equal((await b.send({ type: 'status' })).activity[0].reason, 'Sensitive');
  await tick(60);
  assert.deepEqual(posted(b), []);
});

const videoOf = ms => ({ ...gifMedia('v'), type: 'video', video_info: { ...gifMedia('v').video_info, duration_millis: ms } });
const withMedia = (id, media, more) => { const e = entry(id, 'Ann', 'x'); Object.assign(e.content.itemContent.tweet_results.result.legacy, { extended_entities: { media } }, more); return e; };
test('a video with its post is not offered for long videos or without H.264', async () => {
  const first = async (ms, webCodecs = true) => { const b = await start({ webCodecs }); await b.respond('HomeTimeline', home(withMedia('1', [videoOf(ms)]))); return (await b.send({ type: 'saves', id: '1' }))[0]; };
  assert.equal(await first(60_000), 'Video with the post');
  assert.equal(await first(11 * 60_000), 'Picture of the post');
  assert.equal(await first(60_000, 'no H.264'), 'Picture of the post');
});
// The user, Dec 24: photos of its own and a quoted video become two files, with some way to know that they belong together.
const quotingVideo = (media, video, text = 'x') => { const e = withMedia('1', media, { full_text: text }); e.content.itemContent.tweet_results.result.quoted_status_result = { result: { ...withMedia('2', [video]).content.itemContent.tweet_results.result, core: { user_results: { result: { rest_id: 'ubob', core: { screen_name: 'Bob' } } } } } }; return e; };
const photo = { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' };
test('photos and a quoted video are saved as a picture and a video next to each other; text alone stays on the card of the video', async () => {
  const run = async (e, fits) => { const drawn = [], stages = [], b = await start({ webCodecs: true, fits, draw: cards => drawn.push(cards), combine: async stage => { stages.push(stage); return new Blob([]); } }); await b.respond('HomeTimeline', home(e)); await b.send({ type: 'save', id: '1', n: 0 }); return { b, files: names(b), drawn, stages }; };
  const two = await run(quotingVideo([photo], videoOf(4000)));
  assert.deepEqual([...await two.b.send({ type: 'saves', id: '1' })], ['Video from @Bob with the post', 'Picture of the post']);
  assert.deepEqual(two.files, ['Ann-1 1 post.jpg', 'Ann-1 2 video.mp4']);
  assert.deepEqual([two.drawn[0][0].images.length, two.drawn[0][0].quote.images[0].ms, two.stages[0].alone, two.stages[0].file.id], [1, 4000, true, '2']);
  assert.deepEqual((await run(withMedia('1', [photo, videoOf(4000)]))).files, ['Ann-1 1 post.jpg', 'Ann-1 2 video.mp4'], 'also with the video beside them');
  const one = await run(quotingVideo([], videoOf(4000)));
  assert.deepEqual([one.files, one.drawn.length, one.stages[0].alone], [['Ann-1-post.mp4'], 0, undefined]);
  assert.deepEqual((await run(quotingVideo([], videoOf(4000), 'very long'), () => false)).files, ['Ann-1 1 post.jpg', 'Ann-1 2 video.mp4'], 'too much text for one card');
});
test('of a post and its video, what was saved stays, and only the other is fetched again', async () => {
  const run = async broken => {
    let trouble = true; const made = { picture: 0, video: 0 };
    const b = await start({ webCodecs: true, draw: () => { made.picture++; if (trouble && broken === 'picture') throw new Error('too large'); }, combine: async () => { made.video++; if (trouble && broken !== 'picture') throw new Error(broken); return new Blob([]); } });
    await b.respond('HomeTimeline', home(quotingVideo([photo], videoOf(4000))));
    const said = await b.send({ type: 'save', id: '1', n: 0 }).then(() => null, e => e.message), first = names(b), menu = [...await b.send({ type: 'saves', id: '1' })][0];
    trouble = false; await b.send({ type: 'save', id: '1', n: 0 });
    return { said, first, menu, all: names(b), made: [made.picture, made.video], after: [...await b.send({ type: 'saves', id: '1' })][0] };
  };
  const video = await run('the video did not load (403)');
  assert.equal(video.said, 'Only the picture was saved, not the video: the video did not load (403). Save again, and only what is missing is fetched.');
  assert.deepEqual([video.first, video.menu, video.all, video.made], [['Ann-1 1 post.jpg'], 'Try again: only the video', ['Ann-1 1 post.jpg', 'Ann-1 2 video.mp4'], [1, 2]]);
  assert.equal(video.after, 'Video from @Bob with the post', 'complete: from the start again');
  const picture = await run('picture');
  assert.match(picture.said, /^Only the video was saved, not the picture: too large/);
  assert.deepEqual([picture.menu, picture.all, picture.made], ['Try again: only the picture', ['Ann-1 2 video.mp4', 'Ann-1 1 post.jpg'], [2, 1]]);
  const stopped = await run('canceled');
  assert.deepEqual([stopped.said, stopped.menu], [null, 'Try again: only the video'], 'whoever stops it knows');
});
test('a thread too long for one picture becomes several', async () => {
  const b = await start({});
  await b.respond('HomeTimeline', home(withMedia('1', []), withMedia('2', [], { in_reply_to_status_id_str: '1' })));
  await b.send({ type: 'save', id: '1', n: 1 });
  assert.deepEqual(b.calls.filter(c => c.download).map(c => c.download.filename), ['Ann-1-thread-1.png', 'Ann-1-thread-2.png']);
});
test('a post no longer remembered says what to do; a cancelled download says nothing', async () => {
  const b = await start({ cancels: true });
  await assert.rejects(b.send({ type: 'saves', id: '404' }), /reload/i);
  await b.respond('HomeTimeline', home(withMedia('1', [])));
  await b.send({ type: 'save', id: '1', n: 0 });
});
test('one odd post does not switch off filtering for the others', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN } });
  assert.equal(shown(await b.respond('HomeTimeline', home(withMedia('1', [], { entities: null, display_text_range: null }), entry('2', 'Bad', 'x'), entry('3', 'C', 'x')))), '1,3');
});
test('known accounts can be saved to a file and loaded elsewhere, so nobody looks them up twice', async () => {
  const at = Date.now() - 1000;
  const a = await start({ stored: { 'a:bad': { ...IN, at, feed: true, topic: true }, 'a:good': { source: 'Canada App Store', at } } });
  const file = JSON.parse(JSON.stringify(await a.send({ type: 'exportAccounts' })));
  assert.deepEqual(file, { bad: { ...IN, at }, good: { source: 'Canada App Store', at } });   // not what showed up in the user's feed

  const b = await start({ settings: blocking, reply: url => url.includes('AboutAccountQuery') && { errors: ['busy'] }, stored: { waiting: [{ handle: 'bad', priority: 3, seen: 1, marks: { feed: true } }] } });
  assert.equal(await b.send({ type: 'importAccounts', accounts: file }), 2);
  await tick(60);
  assert.equal((await b.send({ type: 'status' })).accounts, 2);
  assert.equal(posted(b).length, 1);   // it was waiting for just this answer
});
test('loading a file keeps newer answers, and ignores anything odd in it', async () => {
  const now = Date.now(), b = await start({ stored: { 'a:x': { source: 'Canada App Store', at: now } } });
  const odd = JSON.parse(`{ "x": { "source": "India App Store", "at": 5 }, "__proto__": { "source": "India App Store", "at": 5 }, "not a name!": { "at": 5 }, "nodate": { "source": "India App Store" },
    "future": { "at": 9e15 }, "nothing": null, "number": { "source": 7, "account_based_in": {}, "at": 5, "feed": true, "extra": "x" } }`);
  assert.equal(await b.send({ type: 'importAccounts', accounts: odd }), 2);
  assert.equal((await b.send({ type: 'account', handle: 'x' })).country, 'Canada');
  assert.deepEqual({ ...(await b.send({ type: 'exportAccounts' })).number }, { at: 5 });
  for (const bad of [undefined, null, 'text', [1]]) assert.equal(await b.send({ type: 'importAccounts', accounts: bad }), 0);
});

test('taking back the consent in about:addons switches the community list off', async () => {
  const b = await start({ settings: { community: true } });
  await b.hooks.permissionGone({ permissions: [], origins: [], data_collection: ['technicalAndInteraction'] });
  assert.equal((await b.send({ type: 'settings' })).community, true);
  await b.hooks.permissionGone({ permissions: [], origins: [], data_collection: ['websiteContent'] });
  assert.equal((await b.send({ type: 'settings' })).community, false);
});
test('videos are made one after the other, and the one being made can be stopped', async () => {
  const jobs = [];
  const combine = (card, file, dark, onProgress, stopped) => new Promise((done, fail) => jobs.push({ card, onProgress, stopped, done: () => done(new Blob([])), fail }));
  const b = await start({ webCodecs: true, combine });
  await b.respond('HomeTimeline', home(withMedia('1', [videoOf(4000)]), withMedia('2', [videoOf(4000)])));
  const downloads = () => b.calls.filter(c => c.download).length, last = async id => [...await b.send({ type: 'saves', id })].at(-1);
  assert.doesNotMatch(await last('1'), /Stop/);
  const first = b.send({ type: 'save', id: '1', n: 0 }), second = b.send({ type: 'save', id: '2', n: 0 });
  await tick();
  assert.equal(jobs.length, 1);
  jobs[0].onProgress(.42);
  assert.equal(await last('2'), 'Stop making Ann-1-post.mp4, 42% done');
  assert.equal(jobs[0].stopped(), false);
  await b.send({ type: 'save', id: '2', n: [...await b.send({ type: 'saves', id: '2' })].length - 1 });
  assert.equal(jobs[0].stopped(), true);
  jobs[0].fail(new Error('canceled'));
  await first;   // the user wanted this: no error
  await tick();
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].stopped(), false);
  jobs[1].done();
  await second;
  assert.equal(downloads(), 1);
  assert.equal(b.badges.at(-1), '');
  assert.doesNotMatch(await last('1'), /Stop/);
});
test('a video that cannot be made does not hold up the next one', async () => {
  let n = 0;
  const b = await start({ webCodecs: true, combine: async () => { if (!n++) throw new Error('broken file'); return new Blob([]); } });
  await b.respond('HomeTimeline', home(withMedia('1', [videoOf(4000)])));
  await assert.rejects(b.send({ type: 'save', id: '1', n: 0 }), /broken file/);
  await b.send({ type: 'save', id: '1', n: 0 });
  assert.equal(b.calls.filter(c => c.download).length, 1);
});

test('someone followed while X is being asked about them is not muted', async () => {
  let b;
  b = await start({ settings: blocking, stored: { 'a:bad': IN }, reply: url => {
    if (!url.includes('friendships/lookup')) return;
    b.hooks.follow({ requestId: '9', method: 'POST', url: 'https://x.com/i/api/1.1/friendships/create.json', originUrl: 'https://x.com/home', requestBody: { formData: { screen_name: ['bad'], user_id: ['ubad'] } } });
    return [{ id_str: 'ubad', connections: ['none'] }];
  } });
  await b.respond('HomeTimeline', home(entry('1', 'bad', 'x')));
  await tick(60);
  assert.ok(b.calls.some(c => c.url?.includes('friendships/lookup')));
  assert.deepEqual(posted(b), []);
});
test('the save menu does what it said, though more was loaded or another video started since', async () => {
  const jobs = [], combine = (card, file, dark, progress, stopped) => new Promise(done => jobs.push({ stopped, done: () => done(new Blob([])) }));
  const b = await start({ webCodecs: true, combine });
  await b.respond('HomeTimeline', home(withMedia('1', [videoOf(4000)]), withMedia('2', [videoOf(4000)])));
  const first = b.send({ type: 'save', id: '1', n: 0 }), second = b.send({ type: 'save', id: '2', n: 0 });
  await tick();
  const menu = await b.send({ type: 'saves', id: '1' }), n = menu.length - 1;
  assert.match(menu[n], /^Stop/);
  await b.respond('TweetDetail', home(withMedia('3', [], { in_reply_to_status_id_str: '1' })));   // now there is a thread
  jobs[0].done(); await first; await tick();
  await b.send({ type: 'save', id: '1', n, text: menu[n] });
  assert.equal(jobs[1].stopped(), false);
  assert.equal(b.calls.filter(c => c.download).length, 1);
  jobs[1].done(); await second;
});
test('a long quoted post, which X cuts short in feeds, is saved whole', async () => {
  const cut = 'He said this. '.repeat(18).trim(), whole = cut + ' And then the rest.';
  const quoting = text => home({ entryId: 'tweet-1', content: { itemContent: { tweet_results: { result: { ...post('1', 'Ann', 'Look'), quoted_status_result: { result: post('2', 'Sara', text) } } } } } });
  const post = (id, handle, text) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: { result: { rest_id: 'u' + handle, core: { screen_name: handle } } } }, legacy: { full_text: text, display_text_range: [0, 999] } });
  const save = async (text, answer) => {
    let drawn;
    const b = await start({ reply: url => url.includes('TweetResultByRestId') && answer, draw: cards => { drawn = cards; } });
    await b.respond('HomeTimeline', quoting(text));
    await b.send({ type: 'save', id: '1', n: 0 });
    return [drawn[0].quote.text, b.calls.filter(c => c.url?.includes('TweetResultByRestId')).length];
  };
  const full = { data: { tweetResult: { result: { ...post('2', 'Sara', cut), note_tweet: { note_tweet_results: { result: { text: whole } } } } } } };
  assert.deepEqual(await save(cut, full), [whole, 1]);
  assert.deepEqual(await save('Short.', full), ['Short.', 0]);
  assert.deepEqual(await save(cut, { refused: 429 }), [cut, 1]);   // better cut short than not saved
  assert.deepEqual(await save(cut, { data: {} }), [cut, 1]);
});
test('a list answer without an app store does not keep X from being asked', async () => {
  const b = await start({ settings: { ...blockIndia, community: true }, reply: url => url.includes('x-posed') && { results: { new: { l: 'United States', d: '', a: true, t: Date.now() / 1000 - 9, id: 'uNew' } } } });
  await b.respond('HomeTimeline', home(entry('1', 'New', 'x')));
  await tick(60);
  assert.ok(b.calls.some(c => c.url?.includes('AboutAccountQuery')));
});

test('a GIF can be saved as a real .gif, and stopped like a video', async () => {
  let stopped = null;
  const b = await start({ webCodecs: true, gif: async (file, progress, stop) => { stopped = stop; progress(.3); assert.equal(file.gif, true); return new Blob([]); } });
  await b.respond('HomeTimeline', home(withMedia('1', [gifMedia('a')]), withMedia('2', [videoOf(4000)])));
  assert.deepEqual([...await b.send({ type: 'saves', id: '1' })], ['GIF with the post', 'Picture of the post']);
  await b.send({ type: 'saveVideo', key: 'a' });
  assert.equal(b.calls.find(c => c.download).download.filename, 'Ann-1.gif');
  assert.equal(stopped(), false);
  assert.deepEqual(b.badges, ['30%', '']);
});

test('a report tells what went wrong and why each post was shown or hidden, without logins or the whitelist', async () => {
  const b = await start({ settings: { ...blockIndia, whitelist: ['friend'] }, stored: { 'a:bad': IN }, refuses: () => 'SERVER_FORBIDDEN', reply: url => url.includes('AboutAccountQuery') && { refused: 503 } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), withMedia('2', [videoOf(4000)])));
  await tick();
  await b.send({ type: 'saveVideo', key: 'a' }).catch(() => {});
  await b.send({ type: 'note', what: 'the page', detail: 'TypeError: x' });
  await b.send({ type: 'note', what: 'the page', detail: 'TypeError: x' });
  const r = await b.send({ type: 'report' }), said = r.notes.map(n => `${n.what}: ${n.detail}`).join('\n');
  assert.deepEqual([r.version, r.browser], ['9.9', 'LibreWolf 162']);
  assert.match(said, /X answered 503: .*AboutAccountQuery/);
  assert.match(said, /could not save.*: post 2, .*SERVER_FORBIDDEN/);
  assert.equal(r.notes.find(n => n.what === 'the page').times, 2);
  const bad = r.posts.find(p => p.id === '1');
  assert.deepEqual([bad.handle, bad.verdict, bad.reason, bad.country, bad.source], ['Bad', 'hide', 'India', 'India', 'India App Store']);
  assert.equal(r.settings.whitelist, 1);
  assert.doesNotMatch(JSON.stringify(r), /CSRF|Bearer|AAAAAAAA|u%3D42|friend"/);
});
test('what went wrong is still in the report after a restart', async () => {
  const b = await start({ stored: { notes: [{ time: 1, what: 'before', detail: '' }] } });
  assert.equal((await b.send({ type: 'report' })).notes[0].what, 'before');
});

test('people the user follows get a country too, after everyone else, but are never marked, muted or mentioned to the list', async () => {
  const b = await start({ settings: { blocked: { India: 'mute' }, community: true }, abouts: { pal: IN }, reply: url => url.includes('workers.dev') && { results: {} } });
  await b.respond('HomeLatestTimeline', home(entry('1', 'Pal', 'x', true)));
  await tick();
  const [p] = await b.send({ type: 'posts', ids: ['1'] });
  assert.deepEqual([p.country, p.verdict], ['India', 'show']);
  assert.ok(!b.storage['a:pal'].feed);
  assert.ok(!b.calls.some(c => /workers\.dev|mutes|blocks/.test(c.url ?? '')));
});
test('the report tells whether X\'s data and pages reach eXcise at all', async () => {
  const b = await start();
  await b.hooks.message({ type: 'settings' }, { tab: { id: 1 }, url: 'https://x.com/home' });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x')));
  b.hooks.request({ requestId: '2', url: 'https://x.com/i/api/graphql/ID9/HomeTimeline?variables=1', originUrl: 'https://x.com/home' });
  b.filter().error = 'Broken'; b.filter().onerror();
  b.hooks.request({ requestId: '3', url: 'https://x.com/i/api/graphql/ID9/BrandNew?variables=1', originUrl: 'https://x.com/home' });
  const r = await b.send({ type: 'report' });
  assert.deepEqual([r.pages, r.traffic], [1, { HomeTimeline: { requests: 2, read: 1, posts: 1, errors: { Broken: 1 } }, BrandNew: { requests: 1 } }]);
  assert.deepEqual(r.sites, ['https://x.com/*']);
});

// X's rebuilt site talks to api.x.com, under partly other names.
test('new site: its feeds are filtered too, and the check that comes before each request is left alone', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN } });
  for (const op of ['HomeTimeline', 'HomeLatestTimelineQuery', 'SearchByRawQuery', 'TweetDetail'])
    assert.equal(shown(await b.respond(op, home(entry('1', 'Good', 'x'), { ...entry('2', 'Bad', 'x'), ...(op === 'TweetDetail' && { content: { items: [{ item: entry('2', 'Bad', 'x').content }] } }) }))), '1', op);
  const last = b.filter();
  b.hooks.request({ requestId: '2', method: 'OPTIONS', url: 'https://api.x.com/graphql/ID9/HomeTimeline', originUrl: 'https://x.com/home' });
  assert.equal(b.filter(), last);
  const { permissions, content_scripts } = require('../manifest.json');
  assert.ok(permissions.includes('https://api.x.com/*'));
  assert.ok(permissions.includes('https://*.twimg.com/*'), 'or LibreWolf blocks X\'s videos and photos as trackers');
  assert.ok(content_scripts[0].matches.every(m => !m.includes('api.')));
});
test('new site: a learned lookup ID keeps the other variables it needs', async () => {
  const b = await start({ settings: blockIndia, abouts: { new: IN } });
  const url = `https://api.x.com/graphql/FRESH/AboutAccountQuery?variables=${encodeURIComponent(JSON.stringify({ screenName: 'Opened', __relay_x: true }))}`;
  b.hooks.request({ requestId: '1', tabId: 1, method: 'GET', url, originUrl: 'https://x.com/Opened/about' });
  b.filter().ondata({ data: new TextEncoder().encode(JSON.stringify({ data: { user_result_by_screen_name: { result: { about_profile: IN, rest_id: '7' } } } })).buffer });
  await b.filter().onstop();
  assert.equal(b.storage['a:opened'].source, 'India App Store');
  await b.respond('HomeTimeline', home(entry('1', 'New', 'x')));
  await tick();
  const asked = b.calls.map(c => c.url).filter(u => u?.includes('AboutAccountQuery')).at(-1);
  assert.match(asked, /graphql\/FRESH\//);
  assert.deepEqual(JSON.parse(new URL(asked).searchParams.get('variables')), { __relay_x: true, screenName: 'new' });
  const again = await start({ settings: blockIndia, stored: structuredClone(b.storage), abouts: { other: IN } });
  await again.respond('HomeTimeline', home(entry('2', 'Other', 'x')));
  await tick();
  assert.match(decodeURIComponent(again.calls.map(c => c.url).filter(u => u?.includes('AboutAccountQuery')).at(-1)), /FRESH.*__relay_x/);
});
test('a post whose data never came by still gets a label from the name on it', async () => {
  const b = await start({ settings: blockIndia, stored: { 'a:bad': IN }, abouts: { new: IN } });
  const [bad, fresh, odd] = await b.send({ type: 'posts', ids: ['1', '2', '3'], handles: { 1: 'Bad', 2: 'New', 3: 'no/name' } });
  assert.deepEqual([bad.id, bad.known, bad.country, bad.verdict, bad.unseen], ['1', true, 'India', 'show', true]);
  assert.deepEqual([fresh.known, odd], [false, undefined]);
  await tick();
  assert.equal(b.storage['a:new'].source, 'India App Store');
});

test('a new version waits until no X tab is open', async () => {
  const b = await start();
  b.hooks.newVersion({ version: '10' });
  await tick();
  assert.equal(b.hooks.reloaded, undefined);
  b.tabs.pop();
  b.hooks.tabClosed(1);
  await tick(1100);
  assert.equal(b.hooks.reloaded, true);
});

test('the report of one post holds what X sent for it and of the settings only what concerns it', async () => {
  const b = await start({ settings: { blocked: { India: 'all' }, whitelist: ['friend', 'bad'], hiddenMedia: [{ id: '5' }] }, stored: { 'a:bad': IN } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), entry('2', 'Other', 'y')));
  const sent = await b.send({ type: 'answer', id: '1' });
  assert.equal(sent.item.tweet_results.result.rest_id, '1');
  assert.doesNotMatch(JSON.stringify(sent), /Other/);
  assert.equal(await b.send({ type: 'answer', id: '99' }), null);
});

test('an account X gives only a wide area for has a place of its own in the menu', async () => {
  const b = await start({ stored: { 'a:broad': { source: 'Africa App Store' }, 'a:west': { source: 'Web', account_based_in: 'West Asia' }, 'a:ann': IN } });
  const places = async h => (await b.send({ type: 'account', handle: h })).places.map(p => p.name).join('; ');
  assert.equal(await places('Broad'), 'Africa, country not given');
  assert.equal(await places('West'), 'Middle East; Middle East, country not given');
  assert.equal(await places('Ann'), 'India; South Asia');
});
test('"Show" is only kept where it says something', async () => {
  const b = await start({ settings: { blocked: { 'South Asia': 'all', Canada: 'all' } } });
  const set = async (name, mode) => ({ ...(await b.send({ type: 'place', name, mode })).blocked });
  assert.deepEqual(await set('Canada', 'off'), { 'South Asia': 'all' });
  assert.deepEqual(await set('India', 'off'), { 'South Asia': 'all', India: 'off' });
  assert.deepEqual(await set('Africa', 'off'), { 'South Asia': 'all', India: 'off', Africa: 'off' });
  assert.deepEqual(await set('South Asia', 'off'), { India: 'off', Africa: 'off' });
});
test('on Firefox for Android, without menus, keys and downloads, it filters and offers no saving', async () => {
  const b = await start({ absent: ['menus', 'commands', 'downloads'], settings: blockIndia, stored: { 'a:bad': IN } });
  const e = entry('2', 'Ok', 'x'); e.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [{ id_str: '7', type: 'video', media_url_https: 'https://pbs.twimg.com/a/AbC.jpg', video_info: { duration_millis: 5000, variants: [{ content_type: 'video/mp4', url: 'https://v/a.mp4', bitrate: 2 }] } }] };
  assert.equal(shown(await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), e))), '2');
  assert.deepEqual([(await b.send({ type: 'settings' })).blocked.India, (await b.send({ type: 'posts', ids: ['2'] }))[0].canSave, (await b.send({ type: 'videos', keys: ['AbC'] })).length], ['all', false, 0]);
  assert.deepEqual(b.errors, []);
});
test('a post counts once for its author, however often it is judged', async () => {
  const b = await start({ reply: url => url.includes('AboutAccountQuery') ? { refused: 429 } : null });
  const seen = async () => { await tick(700); return Object.fromEntries(b.storage.waiting.map(w => [w.handle, w.seen])); };
  const page = home(entry('1', 'Ann', 'x'), entry('2', 'Bob', 'x'));
  await b.respond('HomeTimeline', page); await b.send({ type: 'posts', ids: ['1', '2'] });
  assert.deepEqual(await seen(), { ann: 1, bob: 1 });
  await b.respond('HomeTimeline', page); await b.send({ type: 'posts', ids: ['1', '2', '9'], handles: { 9: 'Eve' } }); await b.send({ type: 'posts', ids: ['9'], handles: { 9: 'Eve' } });
  await b.respond('HomeTimeline', home(entry('3', 'Ann', 'x')));
  assert.deepEqual(await seen(), { ann: 2, bob: 1, eve: 1 });
});
test('a new version stops no save half way, and closes no page of eXcise', async () => {
  let stop; const b = await start({ webCodecs: true, combine: () => new Promise(r => { stop = r; }) });
  const e = entry('1', 'Ann', 'x'); e.content.itemContent.tweet_results.result.legacy.extended_entities = { media: [{ id_str: '7', type: 'video', media_url_https: 'https://pbs.twimg.com/a/AbC.jpg', video_info: { duration_millis: 5000, variants: [{ content_type: 'video/mp4', url: 'https://v/1280x720/a.mp4', bitrate: 2 }] } }] };
  await b.respond('HomeTimeline', home(e));
  const save = b.send({ type: 'save', id: '1', n: 0 });
  await tick(); b.hooks.newVersion({}); b.tabs.pop(); b.hooks.tabClosed(1); await tick(1100);
  assert.ok(stop); assert.equal(b.hooks.reloaded, undefined, 'the video goes on');
  b.views.push({}); stop(new Blob([])); await save; await tick();
  assert.equal(b.hooks.reloaded, undefined, 'the settings are open');
  b.views.pop(); b.hooks.tabClosed(2); await tick(1100);
  assert.equal(b.hooks.reloaded, true, 'then it comes');
});
test('consent for the list taken back while eXcise was not running counts too', async () => {
  const community = async given => (await (await start({ given, settings: { community: true } })).send({ type: 'settings' })).community;
  assert.deepEqual([await community([]), await community(['websiteContent']), await community(undefined)], [false, true, true]);
});
test('what is cut out of the home feed is noted for the home feed, whatever page is open by then', async () => {
  const front = { path: '/ann/status/77', since: Date.now() - 1000, handles: [], hidden: [] };
  const b = await start({ at: 'https://x.com/ann/status/77', front, settings: blockIndia, stored: { 'a:bad': IN } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), entry('2', 'Ok', 'x'))); await tick();
  assert.deepEqual({ ...(await b.send({ type: 'panel', tab: 1 })).reasons }, {});
  front.path = '/home'; assert.deepEqual({ ...(await b.send({ type: 'panel', tab: 1 })).reasons }, { India: 1 });
});
test('the panel tells what was hidden on this page, and why, and who is on the screen', async () => {
  const front = { path: '/home', since: Date.now() - 1000, handles: ['Ann', 'Me', 'Pal'], hidden: ['4'] };
  const b = await start({ front, settings: { blocked: { India: 'all' } }, stored: { 'a:bad': IN, 'a:bob': IN, 'a:ann': { source: 'Canada App Store' } } });
  await b.respond('HomeTimeline', home(entry('1', 'Bad', 'x'), entry('2', 'Bob', 'x'), entry('3', 'Ann', 'x'), entry('4', 'New', 'x'), entry('5', 'Me', 'x', false, '42'), entry('6', 'Pal', 'x', true)));
  const p = await b.send({ type: 'panel', tab: 1 });
  assert.deepEqual({ ...p.reasons }, { India: 2 }, 'and not the one that was only waiting for its country');
  assert.deepEqual(p.front.map(a => [a.handle, a.following, a.places.length]), [['Ann', false, 2], ['Pal', true, 0]], 'not the user');
  await b.send({ type: 'place', name: 'India', mode: null });
  const after = await b.send({ type: 'panel', tab: 1 });
  assert.deepEqual([Object.keys(after.reasons).length, after.back], [0, 2], 'they come back with the next load');
  front.hidden.push('2');
  assert.equal((await b.send({ type: 'panel', tab: 1 })).back, 1, 'one that did reach the page comes back by itself');
  front.path = '/search';
  assert.equal((await b.send({ type: 'panel', tab: 1 })).back, 0, 'another page');
  front.path = '/home'; front.since = Date.now() + 5000;
  assert.equal((await b.send({ type: 'panel', tab: 1 })).back, 0, 'loaded anew');
  assert.equal((await b.send({ type: 'panel' })).front, undefined, 'not on X');
});
test('the question about the community list comes once: at the first install, or later to whoever does not use it', async () => {
  const fresh = await start();
  await fresh.hooks.installed({ reason: 'install' }); await fresh.hooks.installed({ reason: 'update' });
  assert.deepEqual(fresh.opened.map(t => [t.url, t.active]), [['moz-extension://me/src/start/index.html', true]]);
  assert.equal(fresh.storage.asked, true);
  assert.equal((await fresh.send({ type: 'settings' })).community, false, 'nothing is chosen for them');
  const old = await start({ settings: { blocked: { India: 'all' } } });
  await old.hooks.installed({ reason: 'update' });
  assert.deepEqual(old.opened.map(t => t.active), [false], 'without pushing itself forward');
  const asked = await start({ settings: { blocked: {} }, stored: { asked: true } });
  await asked.hooks.installed({ reason: 'update' });
  const uses = await start({ settings: { community: true } });
  await uses.hooks.installed({ reason: 'update' });
  const browserOnly = await start({ settings: {} });
  await browserOnly.hooks.installed({ reason: 'browser_update' });
  assert.deepEqual([asked, uses, browserOnly].map(b => b.opened.length), [0, 0, 0]);
});
