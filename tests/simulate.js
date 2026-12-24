'use strict';
// Runs the real background code against a pretend X on a pretend clock, so a whole day takes seconds.
const load = require('./load');
const FILES = ['shared/countries.js', 'shared/rules.js', 'background/feed.js', 'background/cards.js', 'background/mp4.js', 'background/combine.js', 'background/gif.js', 'background/lookups.js', 'background/community.js', 'background/actions.js', 'background/portions.js', 'background/store.js', 'background/wrong.js', 'background/hidden.js', 'background/index.js'];
const MINUTE = 60_000, HOUR = 60 * MINUTE;

// X: 50 country lookups per 15 minutes, counted from the first one.
// community(handle): what the community list says, or null when it does not know the account. `list` can break it.
function pretendX({ accounts, unsure = () => false, trouble = () => null, community = () => null, list = () => null }) {
  const x = { t: Date.UTC(2027, 0, 1), used: 0, reset: 0, lookups: [], refused: 0, acted: [], checks: 0, sent: [], given: [] };
  x.answer = (url, method, body) => {
    const say = (status, json = {}, headers = {}) => ({ status, headers: { get: h => headers[h] ?? null }, json: async () => json });
    if (url.endsWith('/contribute')) {
      const broken = list(x);
      if (broken) return say(broken);
      x.given.push(JSON.parse(body).entries);
      return say(200, { accepted: 1 });
    }
    if (url.includes('x-posed-cache')) {
      const names = new URL(url).searchParams.get('users').split(',');
      x.sent.push(names);
      const broken = list(x);
      if (broken === 'hangs') return new Promise(() => {});
      if (broken) return say(broken);
      return say(200, { results: Object.fromEntries(names.filter(community).map(h => [h, { l: 'Somewhere', d: community(h) + ' App Store', a: true, t: Math.floor(x.t / 1000) - 60, id: 'id' + h }])) });
    }
    if (url.includes('About')) x.asked = (x.asked ?? 0) + 1;
    const bad = trouble(x, url, body);
    if (bad === 'hangs') return new Promise(() => {});
    if (bad === 'offline') throw new Error('offline');
    if (bad) return say(bad);
    if (url.includes('AboutAccountQuery') && x.lookupId && !url.includes(x.lookupId)) return say(404);
    if (url.includes('AboutAccountQuery')) {
      if (x.t >= x.reset) { x.used = 0; x.reset = x.t + 15 * MINUTE; }
      const headers = () => ({ 'x-rate-limit-remaining': String(Math.max(0, 50 - x.used)), 'x-rate-limit-reset': String(Math.ceil(x.reset / 1000)) });
      if (x.used >= 50) { x.refused++; return say(429, {}, headers()); }
      x.used++;
      const h = JSON.parse(new URL(url).searchParams.get('variables')).screenName.toLowerCase();
      x.lookups.push({ h, t: x.t });
      return say(200, { data: { user_result_by_screen_name: { result: { rest_id: 'id' + h, about_profile: { ...(unsure(h) ? { source: 'Web', account_based_in: accounts(h), location_accurate: false } : { source: accounts(h) + ' App Store', account_based_in: accounts(h) }) } } } } }, headers());
    }
    if (url.includes('friendships/lookup')) {
      x.checks++;
      const h = new URL(url).searchParams.get('screen_name');
      return say(200, [{ id_str: 'id' + h, connections: ['none'] }]);
    }
    if (method === 'POST') { x.acted.push({ h: body.get('screen_name'), t: x.t }); return say(200); }
    return say(404);
  };
  return x;
}

// One run of Firefox. `storage` outlives it.
async function startFirefox(x, storage) {
  const timers = [], hooks = {}, errors = [], opened = [];
  let n = 0, alive = true, tabs = [{ id: 1 }];
  const event = name => ({ addListener: f => { hooks[name] ??= f; } });
  const browser = {
    storage: { local: { get: async () => structuredClone(storage), set: async o => { if (alive) Object.assign(storage, structuredClone(o)); } } },
    cookies: { getAll: async ({ name }) => [{ value: { ct0: 'C', twid: 'u%3D42' }[name] }] },
    tabs: { onRemoved: { addListener() {} }, query: async () => tabs, sendMessage: async () => {}, get: async () => ({ active: false }), create: async o => { opened.push(o); return { id: 99 }; }, remove: async id => { opened.push(id); } },
    permissions: { onRemoved: { addListener() {} }, getAll: async () => ({}) }, extension: { getViews: () => [] }, runtime: { onUpdateAvailable: { addListener() {} }, onInstalled: { addListener() {} }, getURL: () => 'moz-extension://me/', onMessage: event('message') }, menus: { create() {}, onClicked: { addListener() {} } }, commands: { onCommand: { addListener() {} } },
    browserAction: { onClicked: event('click'), setBadgeText() {} },
    webRequest: { onBeforeRequest: event('request'), onBeforeSendHeaders: event('headers'), filterResponseData: () => browser.filter = { write(b) { this.out = b; }, close() {} } },
  };
  class PretendDate extends Date { constructor(...a) { super(...(a.length ? a : [x.t])); } static now() { return x.t; } }
  load(FILES, ['ready'], {
    console: { error: (...a) => errors.push(a.map(String).join(' ')) }, browser, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, structuredClone, Date: PretendDate, AbortSignal: { timeout: () => undefined },
    fetch: async (url, o = {}) => { if (!alive) return new Promise(() => {}); if (url.includes('x-posed') && o.credentials !== 'omit') throw new Error('cookies sent'); return x.answer(url, o.method ?? 'GET', o.body); },
    setTimeout: (f, ms = 0) => { timers.push({ at: x.t + ms, n: n++, f }); return n; }, clearTimeout() {},
  });
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };
  await settle();
  return {
    errors, storage, x, opened,
    async xAsks(id, handle) {   // X's own page looking up an account
      hooks.request({ requestId: '1', url: `https://x.com/i/api/graphql/${id}/AboutAccountQuery?variables=${encodeURIComponent(JSON.stringify({ screenName: handle }))}`, originUrl: 'https://x.com/X/about' });
      browser.filter.ondata({ data: new TextEncoder().encode(JSON.stringify({ data: { user_result_by_screen_name: { result: { rest_id: 'id' + handle, about_profile: { source: 'Web' } } } } })).buffer });
      await browser.filter.onstop();
    },
    async pass(ms) {
      const end = x.t + ms;
      for (;;) {
        await settle();
        let first = null;
        for (const t of timers) if (!first || t.at < first.at || (t.at === first.at && t.n < first.n)) first = t;
        if (!first || first.at > end) break;
        timers.splice(timers.indexOf(first), 1);
        x.t = Math.max(x.t, first.at);
        first.f();
      }
      x.t = end;
    },
    async feed(posts, op = 'HomeTimeline') {
      const entries = posts.map(p => ({ entryId: 'tweet-' + p.id, content: { itemContent: { tweet_results: { result: { rest_id: p.id, core: { user_results: { result: { rest_id: p.userId ?? 'id' + p.handle, core: { screen_name: p.handle }, location: { location: p.location ?? '' }, relationship_perspectives: { following: !!p.following } } } }, legacy: { full_text: p.text ?? 'x' } } } } } }));
      hooks.request({ requestId: '1', url: `https://x.com/i/api/graphql/Q/${op}`, originUrl: 'https://x.com/home' });
      const f = browser.filter;
      f.ondata({ data: new TextEncoder().encode(JSON.stringify({ data: { instructions: [{ entries }] } })).buffer });
      await f.onstop();
      return JSON.parse(new TextDecoder().decode(f.out)).data.instructions[0].entries.map(e => e.entryId.slice(6));
    },
    send: async m => { const r = await hooks.message(m); await settle(); return r; },
    closeX() { tabs = []; },
    quit() { alive = false; },
  };
}
module.exports = { pretendX, startFirefox, MINUTE, HOUR };
