'use strict';

// X's own web-client token. It is the same for everyone and is not a login.
const BEARER = 'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const RECHECK_AFTER = 90 * 24 * 60 * 60_000;
const POSTS_MAX = 5000;
const EXTENSION = browser.runtime.getURL('');

const posts = new Map();       // id -> post, newest last; `inFeed` once it passed through a filtered feed
const following = new Map();   // user id -> whether the user follows them, as last seen
let topics = [];
let lookupId = 'TzOG2twZEfhr9KmClvVVqA', lookupWith = {};   // X changes the ID now and then, and the variables that go with it; see learnFrom()
let selfId = null;

const hiddenHere = createHiddenHere();

const key = handle => handle.toLowerCase();
const isWhitelisted = h => store.settings.whitelist.some(w => key(w) === h);
const HEARTBEAT = 5 * 60_000, REPAIR_AGAIN = 6 * 60 * 60_000, DAY = 24 * 60 * 60_000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// What went wrong lately, for the report. People post reports in public: never pass in a login, or an address with a query.
const NOTES_MAX = 300;
let notes = [];
function note(what, detail = '') {
  const last = notes.at(-1), text = String(detail).slice(0, 300);
  if (last?.what === what && last.detail === text) { last.times = (last.times ?? 1) + 1; last.until = Date.now(); }
  else notes = [...notes, { time: Date.now(), what, detail: text }].slice(-NOTES_MAX);
  store.saveSoon('notes', () => notes);
}
const fail = what => e => { console.error(`[eXcise] ${what}:`, e); note(what, e); };

// ── Talking to X ──────────────────────────────────────────────────

async function cookie(name) {
  // firstPartyDomain: null also finds cookies in browsers that isolate them, such as hardened profiles.
  const [c] = await browser.cookies.getAll({ url: 'https://x.com/', name, firstPartyDomain: null });
  return c?.value ?? null;
}

async function callX(url, opts = {}) {
  const csrf = await cookie('ct0');
  if (!csrf) { note('not logged in to X'); return { status: 401 }; }
  const path = new URL(url).pathname;
  const ask = async () => {
    const r = await fetch(url, {
      credentials: 'include',
      ...opts,
      headers: { 'Authorization': `Bearer ${BEARER}`, 'X-Csrf-Token': csrf, 'X-Twitter-Auth-Type': 'OAuth2Session', 'X-Twitter-Active-User': 'yes' },
    });
    return [r, r.status === 200 ? await r.json().catch(() => null) : null];
  };
  // A request can hang for good, for example when the computer went to sleep, and would hold up all the others.
  const [r, json] = await Promise.race([ask(), sleep(30_000).then(() => { throw new Error('X did not answer'); })]).catch(e => { note('could not reach X', `${path} ${e.message}`); throw e; });
  if (r.status !== 200) note(`X answered ${r.status}`, path);
  const n = h => { const v = r.headers.get(h); return v === null ? null : Number(v); };
  const reset = n('x-rate-limit-reset');
  return { status: r.status, remaining: n('x-rate-limit-remaining'), reset: reset && reset * 1000, json };
}

// null when X did not really answer. An account without a country, or one that is gone, gives {}.
function readAbout(json) {
  const answered = 'user_result_by_screen_name' in (json?.data ?? {});
  if (!answered && json?.errors) return null;
  const user = json?.data?.user_result_by_screen_name?.result;
  return { ...user?.about_profile, ...(user?.rest_id && { id: user.rest_id }) };
}

const lookups = createLookups({
  now: Date.now, sleep,
  async fetchAbout(screenName) {
    const q = new URLSearchParams({
      variables: JSON.stringify({ ...lookupWith, screenName }),
      features: JSON.stringify({ hidden_profile_subscriptions_enabled: true }),
    });
    const r = await callX(`https://x.com/i/api/graphql/${lookupId}/AboutAccountQuery?${q}`);
    if (r.status !== 200) return r;
    const about = readAbout(r.json);
    return about ? { ...r, about } : { ...r, status: 0 };
  },
  save: learnAccount,
  onChange: () => store.saveSoon('waiting', () => lookups.pending()),
  on: () => store.settings.enabled,
  wanted: (handle, marks) => !isWhitelisted(handle) && (!marks?.confirm || !!actionFor(handle)),
  inUse: async () => (await xTabs()).length > 0,
});

const community = createCommunity({
  now: Date.now,
  async request(url, body) {
    // The feed waits for lookups, so not for long.
    const answer = async () => {
      const r = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20_000), ...(body && { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }) });
      if (r.status !== 200) throw Object.assign(new Error('refused'), { status: r.status });
      return body ? null : r.json();
    };
    return Promise.race([answer(), sleep(body ? 10_000 : 1500).then(() => { throw new Error('too slow'); })]).catch(e => { note('community list', `${e.message} ${e.status ?? ''}`); throw e; });
  },
  // Only for accounts X has not answered for, and only with a place and an app store: otherwise X is asked as usual.
  learn: answers => learnMany(answers.map(([h, a]) => [h, tidy(a)]).filter(([h, a]) => {
    const { country, region } = resolveCountry(a), old = store.accounts.get(h);
    return a?.source && (country || region) && (!old || old.shared);
  }).map(([h, a]) => [h, { ...a, shared: true }])),
});
const communityOn = () => store.settings.enabled && store.settings.community;
const askCommunity = async handles => { if (communityOn()) await community.ask(handles.map(key).filter(h => !store.accounts.has(h) && !isWhitelisted(h))); };
// Those waiting who showed up in a feed as strangers. The others may be friends whose profile the user opened.
const askAboutWaiting = () => askCommunity(lookups.pending().filter(w => w.marks?.feed).map(w => w.handle));

// What is known about an account. Handles change hands: an answer about another user id does not count.
function aboutFor(handle, userId) {
  const a = store.accounts.get(key(handle));
  return a?.id && userId && a.id !== userId ? undefined : a;
}

const ACTION_PATHS = {
  mute: 'mutes/users/create', unmute: 'mutes/users/destroy',
  block: 'blocks/create',     unblock: 'blocks/destroy',
};

// 'mute', 'block' or null, from the settings as they are now.
function actionFor(handle) {
  const mode = blockMode(resolveCountry(store.accounts.get(handle)), store.settings);
  return store.settings.enabled && ['mute', 'block'].includes(mode) && !isWhitelisted(handle) ? mode : null;
}

const actions = createActions({
  now: Date.now, sleep,
  send: (handle, action) => callX(`https://x.com/i/api/1.1/${ACTION_PATHS[action]}.json`, {
    method: 'POST', body: new URLSearchParams({ screen_name: handle }),
  }),
  decide: ({ handle }) => store.accounts.get(handle)?.shared ? null : actionFor(handle),   // only on X's own word
  // Only X knows for sure whom the user follows: they may have followed someone a second ago, or on their phone.
  async check(handle) {
    const r = await callX(`https://x.com/i/api/1.1/friendships/lookup.json?${new URLSearchParams({ screen_name: handle })}`);
    if (r.status !== 200) return r;
    if (Array.isArray(r.json) && !r.json.length) return { status: 200, skip: true };   // the account is gone
    const user = r.json?.[0], is = user?.connections;   // e.g. ['none'] or ['following', 'muting']
    if (!Array.isArray(is)) return { status: 0 };
    if (is.includes('following')) { following.set(user.id_str, true); tellTabs(); }
    // Already muted or blocked by the user themselves: not ours to log, or to undo later.
    if (!aboutFor(handle, user.id_str)) return { status: 200, skip: true };
    return { status: 200, already: is.includes('blocking') ? 'block' : is.includes('muting') ? 'mute' : undefined, skip: ['following', 'following_requested', 'blocking'].some(c => is.includes(c)) || (is.includes('muting') && actionFor(handle) === 'mute') };
  },
  onChange: () => store.saveSoon('actions', () => actions.state()),
  persist: () => browser.storage.local.set({ actions: actions.state() }),
  onSettled: handle => mark(handle, { feed: false }),
});

const ends = new Map();   // tab -> whether its reader has come to the end of the home feed, as the page last said
const portions = createPortions({
  now: Date.now, sleep, atEnd: tab => ends.get(tab) ?? true,
  size: () => store.settings.enabled ? store.settings.stopAfter : 0, wait: luck => drawWait(store.settings.stopWait, store.settings.stopAround, luck),
});
browser.tabs.onRemoved.addListener(id => ends.delete(id));

// A page of the home feed on its way to X. Returns true when it was changed.
async function portion(op, json, cursor, tab) {
  const before = homePage(json), rest = portions.leftovers(cursor);
  if (!before) return processFeed(op, json);
  if (rest.length) before.put([...rest.map(e => e.entry), ...before.entries]);
  let changed = await processFeed(op, json) || rest.length > 0;   // before the wait, so that unknown accounts are looked up meanwhile
  const waited = await portions.open(op, cursor, tab);
  if (waited) changed = !!filterFeed(json, op, p => passes(json, p)) || changed;
  const page = homePage(json), all = page.entries, given = portions.take(cursor, all.map(entry => ({ entry, posts: postsOf(entry) })), page.cursors, waited).map(e => e.entry);
  ends.set(tab, false);   // until the page says so again
  if (given.length === all.length) return changed;
  page.put(given);
  return true;
}
// The address of the page X asks for; undefined when that cannot be told.
function cursorOf(req) {
  try {
    const sent = req.method === 'POST' ? JSON.parse(new TextDecoder().decode(req.requestBody.raw[0].bytes)).variables : JSON.parse(new URL(req.url).searchParams.get('variables'));
    return sent.cursor || null;
  } catch { return undefined; }
}

// ── Whom to mute or block ─────────────────────────────────────────

// Saved with what is known about an account: `feed`, it showed up in the feed as a stranger and has not been dealt with. So muting needs neither the post nor X to be open, and survives a restart.
function mark(h, marks) {
  const a = store.accounts.get(h);
  if (a && Object.entries(marks).some(([k, v]) => !!a[k] !== v)) store.saveAccount(h, { ...a, ...marks }, a.at).catch(fail('saving an account'));
}

// seen: because a post of theirs came by, not as part of going through everyone.
function consider(h, seen = false) {
  const a = store.accounts.get(h);
  if (!a?.feed || !actionFor(h)) return;
  if (a.shared) {   // the community list says so: have X confirm it
    if (seen || lookups.hasRoomFor(h)) lookups.add(h, 2, { confirm: true });
    return;
  }
  const { country, region } = resolveCountry(a);
  actions.add(h, country ?? region);
}

// ── Judging ───────────────────────────────────────────────────────

const lookAlone = post => judge({ ...post, self: post.userId === selfId, following: following.get(post.userId) ?? post.following }, aboutFor(post.handle, post.userId), store.settings, topics);
// A stranger's post is no better than the one it quotes.
function look(post) {
  const j = lookAlone(post), q = post.quoted && j.stranger && j.verdict !== 'hide' && lookAlone(post.quoted);
  return !q || q.verdict === 'show' ? j : { ...j, verdict: q.verdict, reason: `${q.reason}, quoting @${post.quoted.handle}` };
}
const withQuoted = post => post.quoted ? [post, post.quoted] : [post];

function remember(post) {
  const old = posts.get(post.id);
  posts.delete(post.id);
  posts.set(post.id, { ...post, inFeed: old?.inFeed ?? false, counted: old?.counted });
  if (posts.size > POSTS_MAX) posts.delete(posts.keys().next().value);
  following.set(post.userId, post.following);
  if (post.quoted && post.quoted.following !== undefined) following.set(post.quoted.userId, post.quoted.following);
  for (const p of withQuoted(post)) if (p.following) befriend(key(p.handle));
}

// The user follows them: no reason left to mute them, or to mention them to the community list.
function befriend(h) {
  lookups.forgetMarks(h);
  mark(h, { feed: false });
  community.drop(h);
  actions.forget(h);
}

// For authors in a filtered feed, also quoted ones: look them up, mute or block them.
function queue(post, j, again) {
  const h = key(post.handle), about = aboutFor(post.handle, post.userId);
  const marks = j.stranger && { feed: true };
  // An answer that is about someone else, though it is new: the post is from before the handle changed hands.
  const saved = store.accounts.get(h);
  if (j.lookup && (saved?.shared || !(Date.now() - saved?.at < DAY))) lookups.add(h, j.lookup, marks || undefined, again);
  if (marks && about) { mark(h, marks); consider(h, !again); }
}

// For posts in a filtered feed: queue what the verdict asks for and note it in the activity list. Judged many times, a post counts once for its author.
function handle(post) {
  const kept = posts.get(post.id), again = !!kept?.counted;
  if (kept) kept.counted = true;
  for (const p of withQuoted(post)) queue(p, lookAlone(p), again);
  const j = look(post), { country, region } = resolveCountry(aboutFor(post.handle, post.userId));
  if (j.verdict === 'show') store.dropDimmed(post.id);
  else store.addActivity({ id: post.id, handle: post.handle, reason: j.reason, country: country ?? region, verdict: j.verdict, text: post.text.slice(0, 200), time: Date.now() });
  return j;
}

// X changed the lookup ID. Its own About page uses the new one, and learnFrom() picks it up from there.
let repairedAt = -Infinity;
async function repair() {
  if (!lookups.status().broken || Date.now() - repairedAt < REPAIR_AGAIN) return;
  repairedAt = Date.now();
  const { id } = await browser.tabs.create({ url: 'https://x.com/X/about', active: false });
  await sleep(30_000);
  const tab = await browser.tabs.get(id).catch(() => null);
  if (tab && !tab.active) await browser.tabs.remove(id);   // unless the user is looking at it
}

function work() {
  store.saveSoon('waiting', () => lookups.pending());
  lookups.run().then(repair).catch(fail('lookups'));
  actions.run().catch(fail('mute/block'));
}

const xTabs = () => browser.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] });

function tellTabs() {
  xTabs().then(tabs => tabs.forEach(t => browser.tabs.sendMessage(t.id, { type: 'changed' }).catch(() => {})));
}

// An answer from a file or the community list, which may hold anything: only what is understood. null without a usable date.
function tidy(a) {
  const text = v => typeof v === 'string' && v ? v.slice(0, 100) : undefined, renamed = Number(a?.username_changes?.count);
  if (typeof a?.at !== 'number' || !(a.at <= Date.now())) return null;
  return JSON.parse(JSON.stringify({ id: text(a.id), source: text(a.source), account_based_in: text(a.account_based_in),
    location_accurate: a.location_accurate === false ? false : undefined, username_changes: renamed ? { count: renamed } : undefined, at: a.at }));
}

// [handle, about], tidied
function learnMany(answers) {
  if (!answers.length) return;
  store.saveAccounts(answers.map(([h, about]) => [h, withMarks(h, about, lookups.drop(h))])).catch(fail('saving accounts'));
  for (const [h] of answers) consider(h);
  tellTabs();   // has the posts on screen judged again
  work();
}

function withMarks(h, about, marks) {
  const old = store.accounts.get(h), { feed = false } = !old || (old.id && !old.shared && old.id !== about.id) ? {} : old;   // a new owner starts afresh
  return { ...about, feed: marks?.feed ?? feed };
}

// Called with X's own answers only.
function learnAccount(handleName, about, marks) {
  const h = key(handleName), record = withMarks(h, about, marks);
  store.saveAccount(h, record).catch(fail('saving an account'));
  if (communityOn() && record.feed) community.give(h, about);   // strangers from the feed
  consider(h);
  for (const p of posts.values()) if (p.inFeed && key(p.handle) === h) handle(p);
  tellTabs();
  actions.run().catch(fail('mute/block'));
}

// ── X's data on its way to the page ───────────────────────────────

const cutOut = new WeakMap();   // X's answer -> the ids of the posts cut out of it
// Whether the page gets the post; notes it if not.
const passes = (json, post) => {
  const gone = handle(post).verdict === 'hide' && store.settings.action === 'hide';
  if (gone) cutOut.get(json).push(post.id);
  return !gone;
};

// Returns true when the data was changed.
async function processFeed(op, json) {
  cutOut.set(json, []);
  const found = readPosts(json);
  traffic[op].posts = (traffic[op].posts ?? 0) + found.length;
  const filtered = FILTERED_OPS.has(op);   // also while eXcise is off, so that turning it on can hide these posts
  if (filtered && selfId) await askCommunity(found.flatMap(withQuoted).filter(p => p.following === false && !following.get(p.userId) && p.userId !== selfId).map(p => p.handle));
  found.forEach(remember);
  const inFeed = new Set();
  const removed = filtered && filterFeed(json, op, p => {
    posts.get(p.id).inFeed = true;
    inFeed.add(p.id);
    return passes(json, p);
  });
  const tidied = filtered && store.settings.enabled && store.settings.cleanup.hideWhoToFollow && dropWhoToFollow(json);
  for (const p of found) {
    if (inFeed.has(p.id)) continue;
    for (const one of withQuoted(p)) {
      const { lookup } = lookAlone(one);
      if (lookup) lookups.add(one.handle, Math.max(3, lookup));
    }
  }
  // Refresh old answers only when nothing more useful is waiting: lowest priority.
  for (const p of found) {
    const a = store.accounts.get(key(p.handle));
    if (a?.at && Date.now() - a.at > RECHECK_AFTER && !p.following) lookups.add(p.handle, 4);
  }
  work();
  return !!(removed || tidied);
}

function learnFrom(url, json) {
  const about = readAbout(json);
  if (!about) return;
  const id = url.match(/graphql\/([^/]+)\//)[1], { screenName: name, ...others } = JSON.parse(new URL(url).searchParams.get('variables'));
  if (id !== lookupId || lookups.status().broken) {
    lookupId = id;
    lookupWith = others;
    browser.storage.local.set({ lookupId, lookupWith });
    lookups.resume();
  }
  learnAccount(name, about, lookups.drop(name));
  work();
}

// Notes on which page of which tab posts were cut out. An opened post is asked for before the address changes, and the home feed may come after a wait,
// with another page open by then: these go by what is asked for.
async function noteCut({ tabId, url }, op, ids) {
  if (!ids.length || !(tabId >= 0)) return;
  const time = Date.now(), opened = op === 'TweetDetail' && decodeURIComponent(url).match(/"focalTweetId":"(\d+)"/)?.[1];
  const path = opened ? `/status/${opened}` : HOME_OPS.has(op) ? '/home' : new URL((await browser.tabs.get(tabId)).url).pathname;
  for (const id of ids) hiddenHere.cut(tabId, path, id, time);
}

// For the report: did X's data and pages reach us since Firefox started?
const traffic = {};   // op -> { requests, read, posts, errors }
let pages = 0;
browser.webRequest.onBeforeRequest.addListener(req => {
  const op = req.url.match(/\/graphql\/[^/]+\/(\w+)/)?.[1];
  if (!op || req.method === 'OPTIONS' || req.originUrl?.startsWith(EXTENSION)) return;   // OPTIONS: the browser asks api.x.com first whether it may
  const seen = traffic[op] ??= { requests: 0 };
  seen.requests++;
  if (op !== 'AboutAccountQuery' && op !== 'TweetDetail' && !/Timeline|Tweets|Replies|Media|Likes|Bookmarks|SearchBy|PostSearch/.test(op)) return;

  const cursor = HOME_OPS.has(op) ? cursorOf(req) : undefined;
  const f = browser.webRequest.filterResponseData(req.requestId), chunks = [];
  f.ondata = e => chunks.push(e.data);
  // X's requests first fail as "ServiceWorker fallback redirection" and are then sent again; nothing to do.
  f.onerror = () => { (seen.errors ??= {})[f.error] = (seen.errors[f.error] ?? 0) + 1; };
  f.onstop = async () => {
    seen.read = (seen.read ?? 0) + 1;
    const original = await new Blob(chunks).arrayBuffer();
    let changed = null;
    try {
      await ready;
      if (op !== 'AboutAccountQuery') keepAnswer(op, original);
      selfId = (await cookie('twid'))?.match(/\d+$/)?.[0] ?? null;   // looks like "u%3D12345"
      const json = JSON.parse(new TextDecoder().decode(original));
      if (op === 'AboutAccountQuery') learnFrom(req.url, json);
      else if (await (cursor === undefined ? processFeed(op, json) : portion(op, json, cursor, req.tabId))) changed = new TextEncoder().encode(JSON.stringify(json));
      noteCut(req, op, cutOut.get(json) ?? []).catch(fail('noting what was hidden'));   // the page does not wait for this
    } catch (e) { fail(`reading ${op}`)(e); }
    try { f.write(changed ?? original); f.close(); }   // whatever went wrong, the page still gets X's data
    catch { ends.delete(req.tabId); }   // the page was closed or reloaded while it waited
  };
}, { urls: ['https://x.com/i/api/graphql/*', 'https://twitter.com/i/api/graphql/*', 'https://api.x.com/graphql/*'], types: ['xmlhttprequest'] }, ['blocking', 'requestBody']);

// The user pressing Follow or Unfollow counts at once, not only when X next sends one of that account's posts.
browser.webRequest.onBeforeRequest.addListener(req => {
  const id = req.requestBody?.formData?.user_id?.[0], did = req.url.match(/friendships\/(create|destroy)\.json/)?.[1];
  if (!id || !did) return;
  following.set(id, did === 'create');
  if (did === 'create') for (const h of new Set([...posts.values()].flatMap(withQuoted).filter(p => p.userId === id).map(p => key(p.handle)))) befriend(h);
  tellTabs();
}, { urls: ['https://x.com/i/api/1.1/friendships/*', 'https://twitter.com/i/api/1.1/friendships/*', 'https://api.x.com/1.1/friendships/*'] }, ['requestBody']);

// Requests from an extension carry its own address as Origin, which X refuses for mutes and blocks.
browser.webRequest.onBeforeSendHeaders.addListener(req => {
  if (!req.originUrl?.startsWith(EXTENSION)) return;
  const headers = req.requestHeaders.filter(h => !/^(origin|referer)$/i.test(h.name));
  if (!req.url.startsWith('https://x.com/')) return { requestHeaders: headers };   // that address is different in every Firefox, so it identifies the user
  return { requestHeaders: [...headers, { name: 'Origin', value: 'https://x.com' }, { name: 'Referer', value: 'https://x.com/' }] };
}, { urls: ['https://x.com/i/api/*', 'https://x-posed-cache.xaitax.workers.dev/*'] }, ['blocking', 'requestHeaders']);

// ── Messages from the page and the settings page ──────────────────

function describe(handleName, userId) {
  const about = aboutFor(handleName, userId), where = resolveCountry(about), { country, region } = where;
  return {
    handle: handleName, known: !!about, ...where, places: placesOf(where).map(key => ({ key, name: placeName(key) })),
    source: about?.source ?? null, basedIn: about?.account_based_in ?? null,
    renamed: Number(about?.username_changes?.count ?? 0),
    whitelisted: isWhitelisted(key(handleName)), shared: !!about?.shared,
  };
}

async function changeSettings(changes) {
  await store.saveSettings(changes);
  topics = compileTopics(store.settings.topics);
  tellTabs();
  askAboutWaiting();
  for (const h of store.accounts.keys()) consider(h);   // people already known may be from a place blocked just now
  work();
  return store.settings;
}

// Makes one video at a time: each keeps the processor busy. Shows how far along it is on the toolbar button.
let making = null, lastVideo = Promise.resolve();   // making: { filename, percent, stopped }
function makeVideo(filename, make) {
  const job = lastVideo.then(async () => {
    making = { filename, percent: 0, stopped: false };
    const mine = making;
    const progress = part => {
      const percent = Math.floor(part * 100);
      if (percent !== mine.percent) browser.browserAction.setBadgeText({ text: `${mine.percent = percent}%` });
    };
    try { return await make(progress, () => mine.stopped); }
    finally { making = null; browser.browserAction.setBadgeText({ text: '' }); }
  });
  lastVideo = job.catch(() => {});
  return job;
}

// Firefox calls a download started even if the server then refuses it, so this waits for the end. Returns the error, if any.
const DOWNLOAD_IDLE = 30_000;   // no progress for this long: the server has stopped coming, as loadVideo() in combine.js sees it
async function download(url, filename, more) {
  const id = await browser.downloads.download({ url, filename, conflictAction: 'uniquify', ...more });
  const error = await new Promise(resolve => {
    let idle;
    const done = e => { clearTimeout(idle); browser.downloads.onChanged.removeListener(check); resolve(e); };
    const arm = () => { clearTimeout(idle); idle = setTimeout(() => done('the download stalled'), DOWNLOAD_IDLE); };
    const check = async change => {
      if (change && change.id !== id) return;
      const [d] = await browser.downloads.search({ id });
      if (d?.state === 'in_progress') { arm(); return; }   // still coming: the wait starts again from here
      done(d?.error ?? null);
    };
    browser.downloads.onChanged.addListener(check);
    arm(); check();
  });
  return { id, error };
}
// Tries the addresses in turn. Failed tries leave Firefox's list, except the last.
async function downloadFirst(urls, filename) {
  for (const [i, url] of urls.entries()) {
    const { id, error } = await download(url, filename);
    if (!error || error === 'USER_CANCELED') return;
    note('download failed', `${error} ${url.split('?')[0]}`);
    if (i === urls.length - 1 || error.startsWith('FILE_')) throw new Error(`${error.startsWith('FILE_') ? 'Firefox could not write the file' : 'the server did not send it'} (${error})`);
    await browser.downloads.cancel(id).catch(() => {});   // removes what did arrive
    await browser.downloads.erase({ id });
  }
}

function savesFor(post) {
  if (!post) throw new Error('reload this page and try again');
  const thread = post.card ? threadOf(post, posts) : [], name = `${post.handle}-${post.id}`;
  const picture = (text, cards, filename) => ({ text, cards, filename: `${filename}.${hasImages(cards) ? 'jpg' : 'png'}` });
  // What concerns the whole post; each video by itself has a button of its own, on it.
  const files = post.card ? post.files.filter(canCombine) : [], had = halves.get(post.id), missing = had && pairOf(files).filter(n => !had.has(n));
  const what = files.length > 1 ? `${files.length} ${files.every(f => f.gif) ? 'GIFs' : 'videos'}` : files[0]?.gif ? 'GIF' : 'Video', whose = files.length && files.every(f => f.id !== post.id) ? ` from @${files[0].handle}` : '';
  return [
    ...(files.length ? [{ text: missing?.length ? `Try again: only ${listed(missing)}` : `${what}${whose} with the post`, files, card: post.card, filename: name }] : []),
    ...(post.card ? [picture('Picture of the post', [post.card], name)] : []),
    ...(thread.length > 1 ? [picture(`Picture of the thread, ${thread.length} posts`, thread, `${name}-thread`)] : []),
    ...(making ? [{ text: `Stop making ${making.filename}, ${making.percent}% done`, stop: true }] : []),
  ];
}

// The video whose still has this name, as the button on it saves it: always the best there is. GIFs as real ones, which chats loop.
function videoSave(key) {
  if (!browser.downloads) return null;
  for (const p of posts.values()) {
    const file = p.files.find(f => f.key === key);
    if (file) return { id: p.id, ...(file.gif && canCombine(file) ? { text: 'GIF', file, gif: true, filename: `${fileName(file)}.gif` } : videoAlone(file)) };
  }
  return null;
}

// The post and its videos: one video if everything can be read that way (onOneCard), else the post as a picture and each video by itself, as files that
// stand next to each other in any folder. One that fails does not take the others along, and is all that is fetched the next time.
const halves = new Map();   // post id -> what of it was saved, while something is missing
const pairOf = files => ['the picture', ...files.map((_, i) => files.length > 1 ? `video ${i + 1}` : 'the video')];
const listed = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
async function saveWithPost({ files, card: short, filename: name }, id, dark) {
  const card = await whole(short), reads = new Map(), have = halves.get(id) ?? new Set(), failed = [];
  const read = (file, stopped = () => false) => reads.get(file) ?? reads.set(file, readVideo(file, stopped)).get(file);
  const keep = async (blobs, nameOf) => {
    const urls = blobs.map(b => URL.createObjectURL(b));
    try { for (const [i, url] of urls.entries()) await downloadFirst([url], nameOf(blobs.length > 1 ? ` ${i + 1}` : '')); } finally { urls.forEach(u => URL.revokeObjectURL(u)); }
  };
  const video = async (stage, file, filename) => keep([await makeVideo(filename, (progress, stopped) => combineVideo(stage, file, dark, progress, stopped, read))], () => filename);

  const stage = !have.size && files.length === 1 && card.images.every(i => i.video) && await onOneCard(card, files[0]);
  if (stage) return video(stage, files[0], `${name}-post.mp4`);

  const [picture, ...videos] = pairOf(files);
  const part = async (what, save) => { if (!have.has(what)) try { await save(); have.add(what); } catch (e) { failed.push([what, e]); } };
  await part(picture, async () => keep(await drawCards([await withStills(card, files, read)], dark), n => `${name} 1 post${n}.jpg`));
  for (const [i, file] of files.entries()) await part(videos[i], async () => video(await byItself(card, file), file, `${name} ${i + 2} video.mp4`));

  if (!failed.length || !have.size) halves.delete(id); else halves.set(id, have);
  if (halves.size > 50) halves.delete(halves.keys().next().value);
  if (!failed.length) return;
  const [, error] = failed.find(([, e]) => !/cancel/i.test(e.message)) ?? failed[0];
  if (!have.size || /cancel/i.test(error.message)) throw error;
  throw new Error(`Only ${listed([...have])} ${have.size > 1 ? 'were' : 'was'} saved, not ${listed(failed.map(([what]) => what))}: ${error.message}. Save again, and only what is missing is fetched.`);
}

async function saveIt(s, id, dark) {
  saving++;
  let made = null, files = [];   // for each file the addresses to try
  try {
    if (s.files) return await saveWithPost(s, id, dark);
    made = s.cards ? await drawCards(await Promise.all(s.cards.map(whole)), dark) : s.gif ? [await makeVideo(s.filename, (...how) => makeGif(s.file, ...how))] : null;
    files = made?.map(b => [URL.createObjectURL(b)]) ?? [s.urls];
    for (const [i, urls] of files.entries()) await downloadFirst(urls, files.length > 1 ? s.filename.replace(/(?=\.\w+$)/, `-${i + 1}`) : s.filename);
  } catch (e) { if (!/cancel/i.test(e.message)) { note(`could not save "${s.text}"`, `post ${id}, ${e.message}`); throw e; } }   // stopped by the user, or they closed Firefox's "Save as" window
  finally { if (made) files.forEach(([u]) => URL.revokeObjectURL(u)); saving--; updateIfClosed(); }
}

// Feeds hold only the start of a long quoted post, some 280 letters, and nothing that says so. X's answer for the post itself has all of it.
const POST_ID = 'U8lc5aomF5krJzZ9vJ9wxg';
async function whole(card) {
  const q = card.quote;
  if (!q || q.whole || q.text.length < 100) return card;   // 100: Chinese is cut at 140, or a word earlier
  const ask = new URLSearchParams({
    variables: JSON.stringify({ tweetId: q.id, withCommunity: false, includePromotedContent: false, withVoice: false }),
    features: JSON.stringify({ longform_notetweets_consumption_enabled: true }),
  });
  const r = await callX(`https://x.com/i/api/graphql/${POST_ID}/TweetResultByRestId?${ask}`).catch(() => null);   // noted there; better cut short than not saved
  const full = attempt(() => toCard(unwrap(r?.json?.data?.tweetResult?.result), true));
  return full?.id === q.id ? { ...card, quote: { ...q, text: full.text } } : card;
}

// ── "Something is wrong here" ─────────────────────────────────────

const wrongs = new Map();   // file name -> the report, for the sentence that may still come

// here: what the page says is under the mouse; without it, the post is one from the activity list.
async function reportWrong(id, here = {}, picture = null) {
  const post = posts.get(id), sent = id ? fromX(id) : null, made = new Date(), { name, version } = await browser.runtime.getBrowserInfo();
  const about = p => ({ ...store.accounts.get(key(p.handle)), ...describe(p.handle, p.userId), marks: undefined });
  const j = post && look(post);
  const report = {
    what: 'eXcise: something is wrong here', said: '', made: made.toISOString(), version: browser.runtime.getManifest().version, browser: `${name} ${version}`,
    post: id ? { id, handle: post?.handle ?? here.handle ?? store.activity.find(a => a.id === id)?.handle ?? null, known: !!post, ...(post && { inFeed: post.inFeed, following: following.get(post.userId) ?? post.following ?? null, ...j }), activity: store.activity.find(a => a.id === id) ?? null } : null,
    accounts: post ? Object.fromEntries(withQuoted(post).map(p => [p.handle, about(p)])) : {},
    settings: settingsFor(store.settings, post), fromX: sent, page: here.page ?? null, traffic, lookups: lookups.status(),
    notes: notes.slice(-40).map(n => ({ ...n, time: new Date(n.time).toISOString() })), picture,
  };
  const file = `eXcise/wrong-${made.toISOString().slice(0, 19).replace(/\D/g, '-')}${id ? '-' + id : ''}.json`;
  wrongs.set(file, { report });
  if (wrongs.size > 5) wrongs.delete(wrongs.keys().next().value);
  await writeWrong(file);
  return file;
}
// saveAs: false, or LibreWolf would ask where to put it. Written again for each change, but only one line in Firefox's list of downloads.
async function writeWrong(file) {
  const w = wrongs.get(file), url = URL.createObjectURL(new Blob([JSON.stringify(w.report, null, 1)], { type: 'application/json' }));
  try {
    const { id, error } = await download(url, file, { saveAs: false, conflictAction: 'overwrite' });
    if (error) throw new Error(error);
    if (w.download) await browser.downloads.erase({ id: w.download });
    w.download = id;
    if (w.away) await discard(id);
  } finally { URL.revokeObjectURL(url); }
}
async function discard(id) {
  await browser.downloads.removeFile(id).catch(() => {});
  await browser.downloads.erase({ id });
}
// The user's click or key also allows one picture of the tab, of that part only.
async function pointOut(tab) {
  await ready;
  const here = await browser.tabs.sendMessage(tab.id, { type: 'whatIsHere' }).catch(() => null);
  if (!here) return;
  const picture = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png', rect: here.part, scale: 1 }).catch(e => { note('no picture', e.message); return null; });
  const name = await reportWrong(here.id, here, picture).catch(e => { fail('saving what is wrong')(e); return null; });
  if (name) await browser.tabs.sendMessage(tab.id, { type: 'askWhat', name });
}
// Firefox for Android has no such menu, no keys and no downloads: there eXcise filters, and offers nothing it cannot do.
browser.menus?.create({ id: 'wrong', title: 'Something is wrong here', contexts: ['page', 'link', 'image', 'video', 'selection'], documentUrlPatterns: ['https://x.com/*', 'https://twitter.com/*'] });
browser.menus?.onClicked.addListener((info, tab) => { pointOut(tab).catch(fail('pointing out')); });
browser.commands?.onCommand.addListener((name, tab) => { if (/^https:\/\/(x|twitter)\.com\//.test(tab?.url ?? '')) pointOut(tab).catch(fail('pointing out')); });

const MESSAGES = {
  answer: m => fromX(m.id),
  wrong: m => reportWrong(m.id),
  async said({ name, said }) {
    const w = wrongs.get(name);
    if (!w) throw new Error('too late');
    w.report.said = String(said).slice(0, 1000);
    await writeWrong(name);
  },
  async throwAway({ name }) {
    const w = wrongs.get(name);
    wrongs.delete(name);
    if (!w) return;
    w.away = true;   // for a sentence that is being written just now
    if (w.download !== undefined) await discard(w.download);
  },
  atEnd: (m, from) => { if (from.tab) ends.set(from.tab.id, !!m.is); },
  settings: () => store.settings,
  set: m => changeSettings(m.changes),
  posts(m) {
    const found = m.ids.map(id => {
      const p = posts.get(id), handleName = m.handles?.[id];
      if (!p && /^\w{1,15}$/.test(handleName)) {   // on the page, but X's data for it never came by here: label it by the name it shows
        if (!store.accounts.has(key(handleName))) lookups.add(handleName, 3, undefined, true);   // asked for at every drawing
        return { id, ...describe(handleName), inFeed: false, reason: null, verdict: 'show', unseen: true };
      }
      if (!p) return null;
      const j = p.inFeed ? handle(p) : look(p);   // judged again: the settings may have changed since it loaded
      return { id: p.id, ...describe(p.handle, p.userId), canSave: !!browser.downloads, media: p.media, quoted: p.quoted ? describe(p.quoted.handle, p.quoted.userId) : null, inFeed: p.inFeed, reason: j.reason, verdict: j.verdict === 'hide' && store.settings.action === 'dim' ? 'dim' : j.verdict };
    }).filter(Boolean);
    work();
    return found;
  },
  saves: m => savesFor(posts.get(m.id)).map(s => s.text),
  async save(m) {
    // By name: since the menu opened, more of the thread may have loaded, or another video started.
    const name = text => text.replace(/, \d+(% done| posts)$/, ''), stop = m.text.startsWith('Stop');
    const all = savesFor(posts.get(m.id)), same = s => s && name(s.text) === name(m.text);
    const s = same(all[m.n]) ? all[m.n] : all.find(same);   // the place tells apart sizes X says nothing about
    if (!s && stop) return;   // it was finished by then
    if (!s) throw new Error('reload this page and try again');
    if (s.stop) { making.stopped = true; return; }
    await saveIt(s, m.id, m.dark);
  },
  videos: m => m.keys.filter(videoSave),
  async saveVideo(m) {
    const s = videoSave(m.key);
    if (!s) throw new Error('reload this page and try again');
    await saveIt(s, s.id, false);
  },
  account: m => {
    if (!store.accounts.has(key(m.handle))) { lookups.add(m.handle, 0); work(); }   // the user is looking at it
    return describe(m.handle);
  },
  // Single edits, so a settings tab opened earlier cannot overwrite newer changes.
  whitelist({ add = [], remove = [] }) {
    const gone = new Set(remove.map(key));
    for (const h of add) actions.undo(h);   // takes back a mute or block by eXcise
    return changeSettings({ whitelist: [...new Set([...store.settings.whitelist, ...add].map(key))].filter(h => !gone.has(h)) });
  },
  media({ add, remove }) {
    const others = store.settings.hiddenMedia.filter(h => h.id !== (add?.id ?? remove));
    return changeSettings({ hiddenMedia: add ? [{ ...add, time: Date.now() }, ...others] : others });
  },
  // "off" is only kept where it says something: a country in a hidden region, or a wide area, which otherwise goes by its regions.
  place({ name, mode }) {
    const blocked = { ...store.settings.blocked, [name]: mode }, says = WIDE[name] || blocked[COUNTRY_DATA[name]?.region];
    if (!mode || (mode === 'off' && !says)) delete blocked[name];
    return changeSettings({ blocked });
  },
  // For the panel under the toolbar button.
  async panel({ tab, handles }) {
    const front = tab === undefined ? null : await browser.tabs.sendMessage(tab, { type: 'inFront' }).catch(() => null);
    const { broken } = lookups.status(), rest = { settings: store.settings, broken, paused: !!actions.state().paused };
    if (!front) return rest;
    const cut = hiddenHere.on(tab, front.path, front.since), judged = [...new Set([...cut, ...front.hidden])].map(id => posts.get(id)).filter(Boolean).map(p => [p, look(p)]);
    const reasons = {};
    for (const [, j] of judged) if (j.verdict === 'hide') { const why = j.reason.replace(/, quoting @\w+$/, ''); reasons[why] = (reasons[why] ?? 0) + 1; }
    const own = new Set([...posts.values()].filter(p => p.userId === selfId).map(p => key(p.handle)));
    return { ...rest, dark: front.dark, reasons, back: judged.filter(([p, j]) => j.verdict !== 'hide' && cut.includes(p.id) && !front.hidden.includes(p.id)).length,   // cut out, and would be shown now. One of each batch did reach the page
      front: (handles ?? front.handles.filter(h => !own.has(key(h))).slice(0, 3)).map(h => {
        const p = [...posts.values()].findLast(p => key(p.handle) === key(h));
        return { ...describe(h, p?.userId), following: !!(p && (following.get(p.userId) ?? p.following)) };
      }) };
  },
  // To keep a copy, or to share: every answer from someone else saves a lookup. Without the marks, which are about the user.
  exportAccounts: () => Object.fromEntries([...store.accounts].filter(([, a]) => !a.shared).map(([h, { feed, topic, ...about }]) => [h, about])),
  // Returns how many were new. The file may come from anyone, so only what tidy() understands is taken over.
  async importAccounts({ accounts }) {
    const news = Object.entries(accounts ?? {}).map(([name, a]) => [key(name), tidy(a)])
      .filter(([h, a]) => a && /^\w{1,15}$/.test(h) && !(!store.accounts.get(h)?.shared && store.accounts.get(h)?.at >= a.at));
    learnMany(news);
    return news.length;
  },
  undo: m => MESSAGES.whitelist({ add: [m.handle] }),
  resume: () => { actions.resume(); lookups.resume(); work(); },
  note: m => note(m.what, m.detail),
  // For the user to send when something is wrong. They read it first: it names accounts, but holds no logins or post texts.
  async report() {
    const { name, version } = await browser.runtime.getBrowserInfo(), { queue, log, ...rest } = actions.state();
    return {
      version: browser.runtime.getManifest().version, browser: `${name} ${version}`, made: new Date().toISOString(),
      settings: { ...store.settings, whitelist: store.settings.whitelist.length },
      accounts: store.accounts.size, shared: [...store.accounts.values()].filter(a => a.shared).length, lookups: lookups.status(),
      actions: { ...rest, waiting: queue.length, done: log.filter(e => e.status === 'done').length, failed: log.filter(e => e.status === 'failed') },
      pages, traffic, portions: portions.state(), sites: (await browser.permissions.getAll()).origins,
      making, notes: notes.map(n => ({ ...n, time: new Date(n.time).toISOString(), ...(n.until && { until: new Date(n.until).toISOString() }) })),
      posts: [...posts.values()].slice(-200).reverse().map(p => {
        const { verdict, reason, topic } = look(p), { country, region, source, basedIn, known, shared } = describe(p.handle, p.userId);
        return { id: p.id, handle: p.handle, inFeed: p.inFeed, verdict, reason, topic, known, shared, country, region, source, basedIn, files: p.files.length };
      }),
    };
  },
  status: () => ({ lookups: lookups.status(), accounts: store.accounts.size, actions: actions.state(), activity: store.activity }),
};

// A new version waits until no X tab is open, or Firefox starts anew: the posts on the screen would lose their save buttons and what is known about them.
// Nor does it stop a save half way, or close a page of eXcise's own.
let newVersion = false, saving = 0;
const updateIfClosed = async () => { if (newVersion && !(await xTabs()).length && !saving && !browser.extension.getViews({ type: 'tab' }).length) browser.runtime.reload(); };
browser.runtime.onUpdateAvailable.addListener(() => { newVersion = true; updateIfClosed(); });
browser.tabs.onRemoved.addListener(id => { hiddenHere.closed(id); setTimeout(updateIfClosed, 1000); });

browser.runtime.onMessage.addListener(async (m, from) => { if (m.type === 'settings' && from?.tab && !from.url?.startsWith(EXTENSION)) pages++; await ready; return MESSAGES[m.type]?.(m, from); });
// The consent the settings page asked for can be taken back in about:addons.
browser.permissions.onRemoved.addListener(async p => { await ready; if (p.data_collection?.includes('websiteContent')) await changeSettings({ community: false }); });

// One question at the start: whether to use the community list. Asked once, also of those who had eXcise before the question existed and do not
// use the list; for them in a tab that does not push itself forward. Closing it is an answer too: the settings page still offers the list.
browser.runtime.onInstalled.addListener(async ({ reason }) => {
  await ready;
  if (!['install', 'update'].includes(reason) || store.saved.asked) return;
  store.saved.asked = true;
  await browser.storage.local.set({ asked: true });
  if (!store.settings.community) await browser.tabs.create({ url: browser.runtime.getURL('src/start/index.html'), active: !store.saved.settings });
});

const ready = (async () => {
  await store.load();
  notes = [...(store.saved.notes ?? []), ...notes];
  lookupId = store.saved.lookupId ?? lookupId;
  lookupWith = store.saved.lookupWith ?? lookupWith;
  lookups.restore(store.saved.waiting);
  actions.restore(store.saved.actions);
  topics = compileTopics(store.settings.topics);
  // Taken back while eXcise was not running. Browsers without that question name no such list.
  const { data_collection: given } = await browser.permissions.getAll().catch(() => ({}));
  if (store.settings.community && given && !given.includes('websiteContent')) await store.saveSettings({ community: false });
  (function beat() {
    askAboutWaiting();
    if (communityOn()) community.flush((h, id) => !following.get(id) && !isWhitelisted(h));
    else community.forget();
    for (const h of store.accounts.keys()) consider(h);
    work();
    setTimeout(beat, HEARTBEAT);
  })();
})().catch(fail('starting up'));
