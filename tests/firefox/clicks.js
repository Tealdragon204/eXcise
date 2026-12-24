'use strict';
// Real clicks through everything eXcise offers, on odd posts and with an X that answers badly. Run by run.js.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), { startFirefox, tempDir, wait } = require('./firefox'), { pretendX } = require('./pretend-x');
const { POSTS, HIDDEN, ABOUT, SETTINGS, known } = require('../../tools/posts'), { xStyle } = require('../../tools/home'), NEW = process.env.SITE === 'new';
const HOME = 'https://x.com/home', postAt = id => NEW ? `[role=article][data-href$="/status/${id}"]` : `article[data-testid=tweet]:has(.o-head a[href$="/status/${id}"])`;

// A browser with the feed in one tab and the settings in another.
async function both({ knows = true } = {}) {
  const x = await pretendX({ perWindow: 200, style: NEW ? await xStyle() : null }), files = tempDir('files');
  const f = await startFirefox({ ...x.firefox, prefs: { ...x.firefox.prefs, 'browser.download.folderList': 2, 'browser.download.dir': files } });
  const feed = await f.tab(), settings = await f.tab(feed);
  x.about = ABOUT; x.posts = POSTS;
  if (knows) { await f.tab(settings); await f.ask(known()); await f.tab(feed); }
  const until = async (what, test, ...args) => { for (let i = 0; i < 200; i++) { const got = await test(...args); if (got) return got; await wait(100); } throw new Error(`waited in vain for ${what}`); };
  return {
    x, f, files, until,
    inSettings: async job => { await f.tab(settings); try { return await job(); } finally { await f.tab(feed); } },
    set: changes => f.tab(settings).then(() => f.ask({ type: 'set', changes })).finally(() => f.tab(feed)),
    async home() {   // until every country on the page is known
      await f.open(HOME); const r = await f.page(() => (window.wrappedJSObject ?? window).load());
      await wait(600);
      const open = () => f.page(() => [...document.querySelectorAll('.excise-label, .excise-quoted')].filter(l => /not known/.test(l.textContent)).map(l => l.closest('article').textContent.slice(0, 30)));
      await until('the countries', async () => !(await open()).length).catch(async e => { throw new Error(`${e.message}: ${await open()}`); });
      return r;
    },
    buttons: () => f.page(() => [...document.querySelectorAll('.excise-menu button')].map(b => b.textContent)),
    async choose(text) {   // clicks an entry of the open menu with the mouse
      await f.page(text => { const b = [...document.querySelectorAll('.excise-menu button')].find(b => b.textContent === text); if (!b) throw new Error(`no "${text}" in the menu`); b.id = 'chosen'; }, text);
      await f.click('#chosen'); await wait(400);
    },
  };
}

// Every control of the settings page is used with the mouse or keys, does what it says, and is still so after opening the page anew.
// A control this does not know fails the test, so a new one cannot come without its test.
async function settings() {
  const { x, f, files, inSettings, home, until } = await both(), used = new Set();
  const saved = () => f.page(async () => { const w = window.wrappedJSObject ?? window; return JSON.stringify(await w.browser.runtime.sendMessage(w.JSON.parse('{"type":"settings"}'))); }).then(JSON.parse);
  const choose = async (id, value) => { used.add(id); await f.page((id, v) => { const s = document.getElementById(id); s.focus(); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, id, value); await wait(150); };
  const tick = async id => { used.add(id); await f.click('#' + id); await wait(150); };
  try {
    await home();
    await inSettings(async () => {
      await f.openSettings();
      for (const [id, values] of Object.entries({ action: ['dim', 'hide'], label: ['country', 'region', 'both'], stopAfter: ['10', '100'] })) for (const v of values) { await choose(id, v); assert.equal(String((await saved())[id]), v, `${id} ${v}`); }
      const pause = async (...typed) => { for (const [id, v] of typed) { used.add(id); await f.page(id => document.getElementById(id).scrollIntoView({ block: 'center' }), id); await f.click('#' + id); await f.keys('Ctrl+a', v, 'Tab'); await wait(200); } const s = await saved(); return [s.stopWait, s.stopAround]; };
      assert.deepEqual(await pause(['stopWait', '40'], ['stopAround', '15']), [40, 15]);
      assert.deepEqual(await pause(['stopAround', '0']), [40, 0]);
      assert.deepEqual(await pause(['stopWait', '99999'], ['stopAround', '20']), [600, 20], 'not endless');
      assert.deepEqual(await pause(['stopWait', '5']), [5, 5], 'never off by more than itself');
      assert.deepEqual(await pause(['stopWait', '30']), [30, 5]);
      for (const id of ['hideRagebait', 'hideSensitive', 'enabled']) { const was = (await saved())[id]; await tick(id); assert.equal((await saved())[id], !was, id); await tick(id); assert.equal((await saved())[id], was, `${id} back`); }
      // "X page": each habit switches what it names, each switch under More one thing.
      const boxes = where => f.page(where => [...document.querySelectorAll(`${where} input`)].map(b => b.checked), where), HABITS = [['hideWhatsHappening', 'hideWhoToFollow', 'hidePremiumUpsell'], ['hideForYouTab', 'hideExploreButton'], ['hideEngagementCounts', 'hideNotificationBadge'], ['hideComposeArea', 'disableLikes', 'disableRetweets', 'disableComments', 'disableBookmarks']];
      for (const [i, keys] of HABITS.entries()) {
        const was = (await boxes('#cleanup'))[i];
        await f.click(`#cleanup label:nth-child(${i + 1}) input`); await wait(150);
        for (const k of keys) assert.equal(!!(await saved()).cleanup[k], !was, k);
        assert.equal((await boxes('#cleanup'))[i], !was);
      }
      await f.page(() => document.querySelectorAll('#more > details').forEach(d => { d.open = true; }));
      for (const k of HABITS.flat()) { const was = !!(await saved()).cleanup[k]; await f.click(`[data-key=${k}]`); await wait(150); assert.equal(!!(await saved()).cleanup[k], !was, `${k} by itself`); }
      // Places: found by typing, hidden with one click, changed, and back to nothing.
      const type = async text => { await f.click('#find'); await f.keys('Ctrl+a', 'Backspace', ...(text ? [text] : [])); await wait(250); }, control = (name, where = '#found') => `${where} [data-place="${name}"] :is(button, select):not(.except)`;
      const pick = async (name, mode, where) => { await f.page((s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('change')); }, control(name, where), mode); await wait(200); };
      await type('turk'); used.add('find');
      assert.deepEqual(await f.page(() => [...document.querySelectorAll('#found .place > span')].map(s => s.textContent)), ['🇹🇲 Turkmenistan', '🇹🇷 Turkey']);
      await f.click(control('Turkey')); await wait(200);
      assert.equal((await saved()).blocked.Turkey, 'all', 'one click');
      assert.equal(await f.page(() => document.activeElement.ariaLabel), 'Turkey', 'the keyboard stays there');
      await f.keys('Escape'); await wait(150);
      assert.deepEqual(await f.page(() => [document.querySelector('#find').value, document.activeElement.ariaLabel]), ['turk', 'Turkey'], 'Escape in a list only closes the list');
      for (const mode of ['topics', 'mute', 'block', 'all', 'off']) { await pick('Turkey', mode); assert.equal((await saved()).blocked.Turkey, mode === 'off' ? undefined : mode, `Turkey ${mode}`); }
      // From the list, without knowing a name: a region, a country in it that stays, the accounts without a country.
      await type(''); await f.click('#all-places > summary'); await wait(200);
      await f.click(control('South Asia', '#regions')); await wait(200);
      await f.click('#regions summary[data-place="South Asia"] span'); await wait(200);
      await pick('India', 'off', '#regions'); await f.click(control('South Asia, country not given', '#regions')); await wait(200); await pick('South Asia, country not given', 'topics', '#regions');
      assert.deepEqual((await saved()).blocked, { 'South Asia': 'all', India: 'off', 'South Asia, country not given': 'topics' });
      await f.page(() => { const s = document.querySelector('#chosen .except'); s.value = 'Nepal'; s.dispatchEvent(new Event('change')); }); await wait(200);
      assert.equal((await saved()).blocked.Nepal, 'off', '"Except" keeps a country'); await pick('Nepal', '', '#chosen');
      await pick('India', '', '#regions'); await pick('South Asia, country not given', '', '#chosen'); await pick('South Asia', 'off', '#chosen');
      assert.deepEqual((await saved()).blocked, {});
      // A single word, from the page and from the search.
      await f.click('#word'); await f.keys('giveaway', 'Enter'); await wait(250); used.add('word');
      await type('crypto coin');
      assert.deepEqual(await f.page(() => [...document.querySelectorAll('#offer button')].map(b => b.textContent)), ['Hide posts with “crypto coin”']);
      await f.click('#offer button'); await wait(250);
      assert.deepEqual((await saved()).topics[0], { name: 'My words', scope: 'everyone', words: ['giveaway', 'crypto coin'] });
      await type('@some_one'); await f.click('#offer button'); await wait(250);
      assert.ok((await saved()).whitelist.includes('some_one'));
      await f.keys('Escape'); await wait(150);
      assert.deepEqual(await f.page(() => [document.querySelector('#find').value, document.querySelectorAll('.miss').length]), ['', 0], 'Escape ends the search');
      await f.page(() => document.querySelectorAll('#more > details').forEach(d => { d.open = true; }));
      // Topics: a new one, its name, for whom, its words, a pattern that is no good, and away with it.
      const before = (await saved()).topics.length;
      await tick('add-topic');
      await f.page(() => { const t = [...document.querySelectorAll('.topic')].at(-1); t.querySelector('input').id = 't-name'; t.querySelector('select').id = 't-who'; t.querySelector('textarea').id = 't-words'; t.querySelector('button').id = 't-delete'; });
      await f.page(() => document.querySelector('#t-name').focus()); await f.keys('Ctrl+a', 'Sports'); await f.keys('Tab'); await wait(200); used.add('t-name');
      await choose('t-who', 'everyone');
      await f.click('#t-words'); await f.keys('football', 'Enter', '/(a+)+/', 'Enter', '/libs?/', 'Tab'); await wait(300); used.add('t-words');
      assert.deepEqual((await saved()).topics.at(-1), { name: 'Sports', scope: 'everyone', words: ['football', '/(a+)+/', '/libs?/'] });
      assert.match(await f.page(() => [...document.querySelectorAll('.topic')].at(-1).innerText), /Skipped.*\(a\+\)\+/, 'says which pattern is no good');
      // Files: save the accounts, change one, load them again.
      await tick('save-accounts');
      const file = await until('the accounts file', () => fs.readdirSync(files).find(n => /^excise-accounts.*json$/.test(n)));
      await wait(300);
      const accounts = JSON.parse(fs.readFileSync(path.join(files, file), 'utf8')).accounts;
      assert.ok(accounts.maple_ann?.source === 'Canada App Store' && !Object.hasOwn(accounts.maple_ann, 'feed'), 'with the answer, without marks');
      const load = async text => { used.add('load-accounts'); await f.page(text => { const d = new DataTransfer(), i = document.querySelector('#load-accounts'); d.items.add(new File([text], 'a.json')); i.files = d.files; i.dispatchEvent(new Event('change')); }, text); await wait(400); return f.page(() => document.querySelector('#accounts-result').textContent); };
      assert.match(await load(JSON.stringify({ accounts: { brand_new: { source: 'Italy App Store', at: Date.now() - 1000 }, 'bad name!': { at: 1 } } })), /Learned 1 /);
      assert.match(await load('no json'), /could not read/);
      await tick('save-report');
      await until('the report', () => fs.readdirSync(files).some(n => n.startsWith('excise-report-')));
      used.add('community').add('whitelist-name');   // in `consent`, which answers Firefox's question too
      const unknown = await f.page(used => [...document.querySelectorAll('select[id], input[id], button[id], textarea[id]')].map(e => e.id).filter(id => !used.includes(id)), [...used]);
      assert.deepEqual(unknown, [], 'a control without a test');
      // Opened anew: all as left.
      const left = await saved();
      await f.openSettings();
      assert.deepEqual(await f.page(() => [document.querySelector('#stopWait').value, document.querySelectorAll('.topic').length, [...document.querySelectorAll('#cleanup-each input')].filter(b => b.checked).length]), ['30', before + 1, Object.values(left.cleanup).filter(Boolean).length]);
      assert.deepEqual(await saved(), left);
      assert.deepEqual(await f.page(() => [...document.querySelectorAll('nav a')].filter(a => !document.querySelector(a.getAttribute('href'))).length), 0, 'every link at the top leads somewhere');
    });
  } finally { await f.stop(); }
}

// Each switch under "X page" takes away what it names, nothing else, and gives it back. (Of the rebuilt site's own page only the sidebar was seen live.)
async function tidy() {
  const { f, set, home } = await both();
  const OF = NEW ? { hideWhatsHappening: 'section:has(a[href="/explore"])', hideWhoToFollow: 'section:has(a[href="/i/connect_people"])', hidePremiumUpsell: 'section:has(a[href*=premium_sign_up])', hideForYouTab: '[data-pinned-timeline=for-you]', hideExploreButton: 'nav a[href="/explore"]', hideComposeArea: 'nav a[href="/compose/post"]', hideEngagementCounts: '.x-animated-count-visual' }
    : { hideWhatsHappening: '[data-testid=sidebarColumn] section', hideWhoToFollow: 'aside[aria-label="Who to follow"]', hidePremiumUpsell: 'aside[aria-label="Subscribe to Premium"]', hideForYouTab: '[role=tab]', hideExploreButton: '[data-testid=AppTabBar_Explore_Link]', hideComposeArea: '[data-testid=SideNav_NewTweet_Button]', hideNotificationBadge: '[aria-live]', hideEngagementCounts: '[data-testid=like] [data-testid=app-text-transition-container]' };
  const DEAD = NEW ? { disableLikes: '[data-engagement-action=like]', disableRetweets: '[data-engagement-action=retweet]', disableComments: '[data-engagement-action=reply]', disableBookmarks: '[data-engagement-action=bookmark]' } : { disableLikes: '[data-testid=like]', disableRetweets: '[data-testid=retweet]', disableComments: '[data-testid=reply]', disableBookmarks: '[data-testid=bookmark]' };
  const all = Object.keys({ ...OF, ...DEAD }), none = Object.fromEntries([...all, 'hideNotificationBadge'].map(k => [k, false]));
  const look = () => f.page((OF, DEAD) => [...Object.entries(OF).filter(([, s]) => !document.querySelector(s).checkVisibility()).map(([k]) => k), ...Object.entries(DEAD).filter(([, s]) => { const e = document.querySelector(s); return getComputedStyle(e).pointerEvents === 'none'; }).map(([k]) => k)].sort(), OF, DEAD);
  try {
    await f.size(1400);
    await set({ cleanup: none }); await home();
    assert.deepEqual(await look(), [], 'nothing is hidden');
    assert.match(await f.page(() => document.title), /^\(3\)/);
    for (const k of all) { await set({ cleanup: { ...none, [k]: true } }); await wait(250); assert.deepEqual(await look(), [k], k); }
    await set({ cleanup: { ...none, hideNotificationBadge: true } }); await wait(300);
    assert.doesNotMatch(await f.page(() => document.title), /\(3\)/);
    await set({ cleanup: none }); await wait(300);
    assert.deepEqual(await look(), [], 'all is back');
  } finally { await f.stop(); }
}

// The menu under a name: each entry with a real click, by keyboard, and closing it in each way.
async function menus() {
  const { x, f, set, home, buttons, choose, inSettings } = await both();
  const open = async (id, what = '.excise-label') => { await f.page(s => document.querySelector(s).scrollIntoView({ block: 'center' }), `${postAt(id)} ${what}`); await wait(200); await f.click(`${postAt(id)} ${what}`); await wait(150); };
  const saved = () => inSettings(() => f.ask({ type: 'settings' }));
  try {
    await home();
    await open('1001');
    assert.deepEqual(await buttons(), ['Always show @maple_ann', 'Hide everything from Canada', 'Hide everything from North America']);
    assert.ok(await f.page(() => document.activeElement.closest('.excise-menu')), 'the first entry has the focus');
    await f.keys('Escape'); await wait(100);
    assert.deepEqual(await buttons(), []);
    assert.equal(await f.page(() => document.activeElement.className.split(' ')[0]), 'excise-label', 'the focus goes back');
    await f.keys('Enter'); await wait(150); assert.equal((await buttons()).length, 3, 'opens with Enter');
    await f.keys('Down'); assert.equal(await f.page(() => document.activeElement.textContent), 'Hide everything from Canada', 'arrow keys');
    await f.keys('Up', 'Up'); assert.equal(await f.page(() => document.activeElement.textContent), 'Hide everything from North America', 'around the end');
    await f.click('[role=tablist]'); await wait(100); assert.deepEqual(await buttons(), [], 'a click elsewhere closes it');
    await open('1001'); await f.page(() => scrollBy(0, 40)); await wait(200); assert.deepEqual(await buttons(), [], 'so does scrolling');

    await open('1001'); await choose('Always show @maple_ann');
    assert.ok((await saved()).whitelist.includes('maple_ann'));
    await open('1001'); await choose('Remove @maple_ann from whitelist');
    assert.ok(!(await saved()).whitelist.includes('maple_ann'));
    await open('1001'); await choose('Hide everything from Canada');
    assert.equal((await saved()).blocked.Canada, 'all');
    assert.equal(await f.page(s => document.querySelector(s).closest('[data-excise=hide]') !== null, postAt('1001')), true, 'gone at once');
    await set({ blocked: {} }); await wait(400);
    await open('1001'); await choose('Hide everything from North America');
    assert.equal(await f.page(s => document.querySelector(s).closest('[data-excise=hide]') !== null, postAt('1003')), true, 'the United States too');
    await set({ blocked: {} }); await wait(400);
    await open('1004', '.excise-quoted');
    assert.equal((await buttons())[0], 'Always show @quoted_person');
    await choose('Hide everything from United Kingdom');
    assert.equal(await f.page(s => document.querySelector(s).closest('[data-excise=hide]') !== null, postAt('1004')), true, 'a post quoting it goes too');
    await set({ blocked: {} }); await wait(400);
    await open('1006');
    assert.equal((await buttons()).length, 7, JSON.stringify([await buttons(), await f.page(() => scrollY)]));
    assert.deepEqual((await buttons()).slice(3), ['Hide photo 1 everywhere', 'Hide photo 2 everywhere', 'Hide photo 3 everywhere', 'Hide photo 4 everywhere']);
    await choose('Hide photo 3 everywhere');
    assert.deepEqual((await saved()).hiddenMedia.map(m => [m.kind, m.handle, m.post]), [['photo', 'four_photos', '1006']]);
    for (const id of ['1014', '1015', '1016']) { await open(id); assert.ok((await buttons()).length >= 1, `a menu for ${id}`); await f.keys('Escape'); }

    // The menu belongs to the page: dark on a dark X, whatever the browser says about the system. LibreWolf always says "light".
    for (const [theme, isDark] of [[2, true], [0, false]]) {
      await f.page(n => { document.cookie = `night_mode=${n}; path=/`; }, theme); await home(); await open('1001');
      const [r] = await f.page(() => getComputedStyle(document.querySelector('.excise-menu')).backgroundColor.match(/\d+/g).map(Number));
      assert.ok(isDark ? r < 90 : r > 200, `${isDark ? 'dark' : 'light'} X, menu ${r}, page ${await f.page(() => getComputedStyle(document.body).backgroundColor + document.documentElement.dataset.theme + document.cookie)}`);
    }
  } finally { await f.stop(); }
}

// Saving each kind of thing from the odd posts: every entry of every menu gives a file of the right kind.
async function savesAll() {
  const { x, f, files, home, buttons, choose, until, set } = await both(), KINDS = { mp4: b => b.toString('latin1', 4, 8) === 'ftyp', gif: b => b.toString('latin1', 0, 4) === 'GIF8', png: b => b.toString('latin1', 1, 4) === 'PNG', jpg: b => b[0] === 0xff && b[1] === 0xd8 };
  const done = new Set(), next = () => until('a file', () => fs.readdirSync(files).find(n => !done.has(n) && !n.endsWith('.part') && fs.statSync(path.join(files, n)).size > 0));
  try {
    await home();
    await f.page(() => { window.wrappedJSObject ? window.wrappedJSObject.alert = exportFunction(t => { window.said = t; }, window) : window.alert = t => { window.said = t; }; });
    let n = 0; const sets = [];
    for (const { id } of POSTS) {
      const button = `${postAt(id)} .excise-save`, open = async () => { await f.page(s => document.querySelector(s).scrollIntoView({ block: 'center' }), postAt(id)); await wait(150); await f.click(button); await wait(250); };
      await open();
      const all = await buttons();   // none: the only thing to save is saved at once
      if (!all.length) all.push(null);
      for (const [i, text] of all.entries()) {
        if (i) await open();
        if (text) await choose(text);
        // A post with several videos, or photos and a video, gives its picture and then each video.
        for (let left = 1, first = true; left; left--, first = false) {
          const name = await next().catch(e => { throw new Error(`${id} "${text}": ${e.message}`); }), data = await until('its end', async () => { const b = fs.readFileSync(path.join(files, name)); await wait(150); return b.length === fs.statSync(path.join(files, name)).size && b; });
          assert.ok(KINDS[name.split('.').at(-1)]?.(data), `${id} "${text}" gave ${name}`);
          if (first && / 1 post\./.test(name)) { left += Number(text.match(/^\d+/)?.[0] ?? 1); sets.push([id, left]); }
          done.add(name); n++;
        }
      }
      // The buttons on the videos themselves. A mouse over the video shows them.
      const count = await f.page(s => document.querySelectorAll(`${s} .excise-video`).length, postAt(id)), videos = await f.page(s => document.querySelectorAll(`${s} video`).length, postAt(id));
      assert.equal(count, videos, `${id}: a button on every video`);
      for (let i = 0; i < count; i++) {
        await f.page((s, i) => { document.querySelector('#now')?.removeAttribute('id'); const b = document.querySelectorAll(`${s} .excise-video`)[i]; b.id = 'now'; b.scrollIntoView({ block: 'center' }); }, postAt(id), i); await wait(300);
        assert.equal(await f.page(() => getComputedStyle(document.querySelector('#now')).opacity), '0', 'not in the way');
        await f.hover('#now'); await until(`the button of ${id}, video ${i}`, () => f.page(() => getComputedStyle(document.querySelector('#now')).opacity === '1'));
        const at = await f.page(() => location.pathname); await f.click('#now');
        const name = await next().catch(e => { throw new Error(`${id} video ${i}: ${e.message}`); }), data = await until('its end', async () => { const b = fs.readFileSync(path.join(files, name)); await wait(150); return b.length === fs.statSync(path.join(files, name)).size && b; });
        assert.ok(KINDS[name.split('.').at(-1)]?.(data), `${id} video ${i} gave ${name}`); assert.equal(await f.page(() => location.pathname), at, 'the post stays closed');
        done.add(name); n++;
      }
    }
    assert.ok(sets.length, 'a post saved as a picture with its videos'); assert.deepEqual([...done].filter(n => / 1 post/.test(n)).length, sets.length);
    // By keyboard: it can be seen when it has the focus, and Enter saves without X hearing of it.
    await f.page(s => { window.heard = 0; document.addEventListener('keydown', e => { if (e.key === 'Enter') window.heard++; }); const b = document.querySelector(`${s} .excise-video`); b.scrollIntoView({ block: 'center' }); const before = document.createElement('button'); before.id = 'before'; b.before(before); before.focus(); }, postAt('1005'));
    await f.keys('Tab'); await until('the focused button', () => f.page(() => document.activeElement.className === 'excise-video' && getComputedStyle(document.activeElement).opacity === '1'));
    await f.keys('Enter'); done.add(await next()); n++;
    assert.equal(await f.page(() => window.heard), 0);
    // X may put another video into the same player: the button saves the one that is there.
    await f.page((s, other) => { const v = document.querySelector(`${s} video`), w = v.cloneNode(true); w.poster = document.querySelector(`${other} video`).poster; v.replaceWith(w); document.querySelector('#before').focus(); }, postAt('1005'), postAt('1018')); await wait(300);
    await f.keys('Tab', 'Enter'); const swapped = await next(); done.add(swapped); n++;
    assert.match(swapped, /1018/);
    // Switched off and on again, every button is back.
    const shown = () => f.page(() => document.querySelectorAll('.excise-video').length), all = await shown();
    // X moves a video that is playing into another player: the button comes along.
    await f.page(() => { const old = document.querySelector('.excise-video').parentElement, copy = document.createElement('div'); copy.dataset.testid = 'videoPlayer'; old.after(copy); copy.append(old.querySelector('video')); old.querySelector('.excise-video').remove(); });
    await until('the button on the moved video', async () => await shown() === all);
    await set({ enabled: false }); await until('no buttons', async () => !(await shown()));
    await set({ enabled: true }); await until('all buttons again', async () => (await shown()) === all);
    assert.equal(await f.page(() => window.said ?? null), null, 'no error message');
    console.log(`  ${sets.map(([id, n]) => `${n} together for ${id}`).join(', ')}\n  ${n} files from ${POSTS.length} posts`);
  } finally { await f.stop(); }
}

// Every odd post: one label with the right words, a save button, and nothing sticking out or on top of something else.
async function odd() {
  const { x, f, set, home, inSettings } = await both();
  const WORDS = { 1001: '🇨🇦 Canada · North America', 1002: '🇩🇪 Germany · Western Europe', 1014: 'No country listed', 1015: '🇰🇪 Kenya · East Africa (unsure)', 1016: 'Middle East', 1018: '🇧🇦 Bosnia and Herzegovina · Eastern Europe' };
  const check = () => f.page(() => [...document.querySelectorAll('article')].filter(a => !a.parentElement.closest('article') && a.checkVisibility()).flatMap(a => {
    const at = e => e.getBoundingClientRect(), box = at(a), labels = a.querySelectorAll('.excise-label'), save = a.querySelector('.excise-save'), who = a.querySelector('[href*="/status/"]').getAttribute('href'), wrong = [];
    if (labels.length !== 1) wrong.push(`${labels.length} labels`);
    if (!save) wrong.push('no save button');
    for (const e of a.querySelectorAll('.excise-label, .excise-quoted, .excise-save')) { const r = at(e); if (r.left < box.left - 1 || r.right > box.right + 9 || !r.width) wrong.push(`${e.className} sticks out: ${Math.round(r.left - box.left)} to ${Math.round(r.right - box.left)} of ${Math.round(box.width)}`); }
    const over = (p, q) => { const a = at(p), b = at(q); return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; };
    for (const l of a.querySelectorAll('.excise-label, .excise-quoted')) for (const t of a.querySelectorAll('.text, img')) if (over(l, t)) wrong.push(`${l.className} lies over ${t.className || t.alt}`);
    for (const b of a.querySelector('[role=group]').querySelectorAll('button')) if (b !== save && save && over(b, save)) wrong.push('the save button lies over another');
    return wrong.map(w => `${who}: ${w}`);
  }));
  try {
    await inSettings(() => f.ask({ type: 'set', changes: SETTINGS }));
    x.posts = [...POSTS, ...HIDDEN];
    await home();
    x.posts = [...HIDDEN.slice(0, 2), ...POSTS, ...HIDDEN.slice(2)];
    const shown = await home();
    assert.deepEqual(shown.handles.filter(h => HIDDEN.some(p => p.handle === h)), [], 'the hidden ones never reach the page');
    assert.equal(shown.handles.length, POSTS.length);
    for (const width of [1280, 600, 390]) { await f.size(width); await wait(300); { const wrong = await check(); assert.deepEqual(wrong, [], `at ${width}: ${wrong.join("; ")}`); }; }
    const words = await f.page(ids => Object.fromEntries(ids.map(id => [id, [...document.querySelectorAll('article')].find(a => a.closest(`[data-href$="/${id}"]`) || a.querySelector(`a[href$="/status/${id}"]`))?.querySelector('.excise-label').textContent])), Object.keys(WORDS));
    assert.deepEqual(words, WORDS);
    await set({ label: 'country' }); await wait(400);
    assert.equal(await f.page(() => document.querySelector('.excise-label').textContent), '🇨🇦 Canada');
    await set({ label: 'both', action: 'dim' });
    const dim = await home();
    assert.equal(dim.handles.length, POSTS.length + HIDDEN.length, 'dimmed ones stay');
    assert.equal(await f.page(() => document.querySelectorAll('[data-excise=dim]').length), HIDDEN.length);
    // An opened post, its answers, and a profile.
    await set({ action: 'hide' });
    x.replies = [...POSTS.slice(0, 2), HIDDEN[0]].map((p, i) => ({ ...p, id: `90${i}` }));
    await f.open('https://x.com/from_place/status/3001'); x.posts = HIDDEN; await f.page(() => (window.wrappedJSObject ?? window).load()); await wait(800);
    const conversation = await f.page(() => [...document.querySelectorAll('article')].filter(a => !a.parentElement.closest('article')).map(a => a.closest('[data-excise=hide]') ? 'hidden' : 'shown'));
    assert.deepEqual(conversation, ['shown', 'shown', 'shown'], `the opened post stays, a hidden answer never came: ${conversation}`);
    await f.open('https://x.com/from_place'); await f.page(() => (window.wrappedJSObject ?? window).load()); await wait(800);
    assert.deepEqual(await f.page(() => [document.querySelector('#profile .excise-label')?.textContent, document.querySelectorAll('[data-excise=hide]').length]), ['🇹🇷 Turkey · Middle East', 0], 'a profile shows its posts');
    await set({ enabled: false }); x.posts = [...POSTS, ...HIDDEN];
    assert.equal((await home()).handles.length, POSTS.length + HIDDEN.length, 'switched off: all of it');
    assert.equal(await f.page(() => document.querySelectorAll('.excise-label, .excise-quoted, .excise-save, .excise-menu, [data-excise]').length), 0, 'and no trace');
  } finally { await f.stop(); }
}

// X slow, down, or talking nonsense: the page gets exactly what X said, and eXcise goes on afterwards.
async function badAnswers() {
  const { x, f, home } = await both();
  const raw = () => f.page(async url => { const q = new XMLHttpRequest(); q.open('GET', url); return new Promise(done => { q.onloadend = () => done([q.status, q.responseText.slice(0, 40)]); q.send(); }); }, NEW ? 'https://api.x.com/graphql/AAA/HomeTimeline' : '/i/api/graphql/AAA/HomeTimeline');
  try {
    await f.open(HOME);
    x.broken = 'status'; assert.deepEqual(await raw(), [503, '{"errors":[{"message":"Over capacity"}]}']);
    x.broken = 'text'; assert.deepEqual(await raw(), [200, '<html>Something went wrong']);
    x.broken = null; x.slow = 3000; const slow = await home(); assert.equal(slow.handles.length, POSTS.length);
    x.slow = 0; x.posts = []; assert.deepEqual((await home()).handles, []);
    // Posts with parts missing or of another kind than expected.
    const { postData } = require('./pretend-x');
    x.posts = POSTS.slice(0, 6);
    const cut = POSTS.slice(0, 6).map(p => postData(p, x));
    delete cut[1].legacy; delete cut[1].details; cut[2].core.user_results.result.core.name = null; cut[3].card = { legacy: { binding_values: 'none' } }; cut[4].note_tweet = {}; delete cut[5].counts;
    x.raw = Object.fromEntries(cut.map(p => [p.rest_id, p]));
    assert.equal((await home()).handles.length, 6);
    x.raw = null; x.posts = POSTS;
    assert.equal((await home()).handles.length, POSTS.length);
    await wait(1500);
    assert.equal(await f.page(() => document.querySelectorAll('.excise-label').length), POSTS.length, 'and works on');
  } finally { await f.stop(); }
}

// Muting and blocking from the setting to X and back, as the user sees it under Activity.
async function acting() {
  const { x, f, inSettings, home, until } = await both({ knows: false });
  try {
    await inSettings(() => f.ask({ type: 'set', changes: { blocked: { Turkey: 'mute', Italy: 'block' } } }));
    x.posts = [...POSTS.slice(0, 2), ...HIDDEN.slice(0, 2)];
    await home();
    await until('the mute', () => x.mutes.length);
    await until('the block', () => x.sent.some(([p]) => p.endsWith('blocks/create.json')));
    assert.deepEqual(x.mutes, ['from_place']);
    await inSettings(async () => {
      await f.openSettings(); await wait(500);
      const list = () => f.page(() => [...document.querySelectorAll('#acted li')].map(l => l.innerText.replace(/\s+/g, ' ').replace(/ · [^·]*\d{4}.*?(?= Undo|$)/, '')));
      assert.deepEqual((await list()).sort(), ['@from_place Muted · Turkey Undo', '@topic_one Blocked · Italy Undo']);
      await f.page(() => { [...document.querySelectorAll('#acted li')].find(l => /from_place/.test(l.innerText)).querySelector('button').id = 'undo'; });
      await f.click('#undo');
      await until('the undo', () => x.sent.find(([p, body]) => p.endsWith('mutes/users/destroy.json') && /from_place/.test(body)));
      await until('the list', async () => (await list()).some(t => /from_place Undone/.test(t)));
      assert.ok((await f.ask({ type: 'settings' })).whitelist.includes('from_place'), 'and is always shown from then on');
    });
  } finally { await f.stop(); }
}

// "Something is wrong here": right-click or key, one sentence, and a file with all that is needed and nothing that is private.
async function wrong() {
  const { x, f, files, inSettings, home, until } = await both(), dir = path.join(files, 'eXcise');
  const reports = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort() : [], read = n => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; } };
  const said = (n, text) => until(`"${text}" in the file`, () => read(n)?.said === text);
  try {
    await inSettings(() => f.ask({ type: 'set', changes: { ...SETTINGS, whitelist: ['whitelisted', 'somebody_private', 'maple_ann'] } }));
    x.posts = [...HIDDEN, ...POSTS];
    await home();
    await f.page(() => { const w = window.wrappedJSObject ?? window; w.eval('heard = []; for (const t of ["keydown", "keyup"]) document.addEventListener(t, e => heard.push(e.key));'); });
    await f.chooseInMenu(`${postAt('1001')} .text`, 'Something is wrong here');
    const [first] = await until('a report', () => reports().length && reports());
    await until('the box', () => f.page(() => document.activeElement !== document.body && !document.activeElement.className));
    await f.keys('The flag is wrong');
    await said(first, 'The flag is wrong');   // without Enter
    const r = read(first), text = JSON.stringify(r);
    assert.deepEqual([r.post.id, r.post.handle, r.post.verdict, r.accounts.maple_ann.source, r.settings.blocked.Turkey, r.page.site], ['1001', 'maple_ann', 'show', 'Canada App Store', 'all', NEW ? 'new' : 'old']);
    assert.deepEqual([r.settings.whitelist, r.settings.whitelisted], [['maple_ann'], 3]);
    assert.equal(r.fromX.item.tweet_results.result.rest_id, '1001');
    assert.match(r.page.markup, /Good morning!/);
    for (const [what, never] of Object.entries({ 'a login': /ct0|twid|abc(?=[;"])|csrf|bearer/i, 'the whitelist': /somebody_private/, "somebody else's post": /follows\. Their country|video_maker/ })) assert.doesNotMatch(text.replace(r.picture, ''), never, what);
    const png = Buffer.from(r.picture.split(',')[1], 'base64');
    assert.ok(r.picture.startsWith('data:image/png') && png.readUInt32BE(16) > 300 && png.readUInt32BE(20) < 400, `a picture of the post only: ${png.readUInt32BE(16)} x ${png.readUInt32BE(20)}`);
    assert.deepEqual(await f.page(() => [...(window.wrappedJSObject ?? window).heard]), [], 'X hears nothing of what is typed');
    await f.keys('Escape'); await wait(200);
    // By key, on a post further down, and thrown away again.
    await f.page(s => document.querySelector(s).scrollIntoView({ block: 'center' }), `${postAt('1005')} .text`); await wait(300);
    await f.hover(`${postAt('1005')} .text`);
    await f.shortcut('Alt', 'w');
    const second = await until('a second report', () => reports().find(n => n !== first));
    assert.match(second, /-1005\.json$/);
    await wait(400);
    await f.keys('Tab', 'Tab', 'Enter');   // "Throw away"
    await until('it to be gone', () => reports().length === 1);
    if (process.env.KEEP_REPORTS) fs.cpSync(dir, process.env.KEEP_REPORTS, { recursive: true });
    // A post that was hidden, from the list under Activity.
    await inSettings(async () => {
      await f.openSettings(); await wait(400);
      await f.page(() => { const l = [...document.querySelectorAll('#hidden-posts li')].find(l => /topic_one/.test(l.innerText)); l.querySelector('button').id = 'not-right'; });
      await f.click('#not-right');
      const third = await until('a third report', () => reports().find(n => /3002/.test(n)));
      await f.keys('This is not politics'); await said(third, 'This is not politics');
      assert.deepEqual([read(third).post.verdict, read(third).post.reason, read(third).picture], ['hide', 'Politics, from Italy', null]);
      assert.match(read(third).fromX.item.tweet_results.result[NEW ? 'details' : 'legacy'].full_text, /election/);
    });
  } finally { await f.stop(); }
}

// Reports that became tests (tools/report.js --keep): each is judged and drawn as it should be.
async function kept() {
  const dir = path.join(__dirname, '../reports'), { replay } = require('../../tools/report');
  for (const n of fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => n.endsWith('.json')) : []) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
    if (r.site !== (NEW ? 'new' : 'old')) continue;
    const { verdict, reason, labels, saveButton } = await replay(r, { browser: process.env.FIREFOX });
    assert.deepEqual({ verdict, reason, labels, saveButton }, r.expect, n);
  }
}

// eXcise loaded again while X is open: the page goes on with the new one, and nothing is double or dead. (Without its save buttons, as what X sent is
// forgotten. An update therefore waits for X to be closed: tests/background.test.js.)
async function updated() {
  const { f, home, buttons, choose } = await both();
  try {
    await home();
    await f.click(`${postAt('1001')} .excise-label`);
    // As 2.7.2 left it, which cut the feed off at its end.
    await f.page(() => { const list = document.querySelector('article').parentElement.parentElement; list.dataset.exciseCut = ''; list.style.setProperty('--excise-cut', '300px'); const s = document.createElement('style'); s.textContent = '[data-excise-cut] { height: var(--excise-cut) !important; overflow: clip !important; }'; document.head.append(s); });
    await f.reload(); await wait(2500);
    assert.equal(await f.page(() => document.querySelector('[data-excise-cut]')), null, 'the feed goes on');
    const count = () => f.page(() => { const all = [...document.querySelectorAll('article')].filter(a => !a.parentElement.closest('article')); return [all.length, all.filter(a => a.querySelectorAll('.excise-label').length === 1).length, document.querySelectorAll('.excise-menu').length]; });
    assert.deepEqual(await count(), [POSTS.length, POSTS.length, 0]);
    await f.click(`${postAt('1001')} .excise-label`); await wait(200);
    assert.equal((await buttons()).length, 3);
    await choose('Always show @maple_ann'); await wait(300);
    assert.ok(await f.page(s => document.querySelector(s).querySelector('.excise-ok') !== null, postAt('1001')), 'and does what it says');
  } finally { await f.stop(); }
}

// The settings page fits: nothing sideways, the header leaves the page alone, everything is large enough for a finger, and a search says what it found.
async function fits() {
  const { x, f, home, set } = await both();
  try {
    await set(SETTINGS); x.posts = [...POSTS, ...HIDDEN];
    await home(); await f.openSettings();
    for (const width of [390, 1280]) {
      await f.size(width); await wait(200);
      const { header, sideways, small, cut } = await f.page(() => {
        const seen = [...document.querySelectorAll('nav a, button, select, input:not([type=checkbox]):not([type=file]), label.check, .switch, summary, li > a')].filter(e => e.checkVisibility() && e.getClientRects().length);
        const name = e => `${e.localName}#${e.id} ${(e.ariaLabel ?? e.textContent).slice(0, 25)} ${Math.round(e.getBoundingClientRect().height)}`;
        return { header: document.querySelector('header').offsetHeight, sideways: document.documentElement.scrollWidth - innerWidth,
          small: seen.filter(e => e.getBoundingClientRect().height < 32).map(name), cut: [...document.querySelectorAll('ul')].filter(u => u.scrollWidth > u.clientWidth).map(u => u.id) };
      });
      assert.ok(header <= 96, `the header takes ${header} pixels at ${width}`);
      assert.deepEqual([sideways > 0, small, cut], [false, [], []], `at ${width}: ${sideways} ${small} ${cut}`);
    }
    // Everything is found by the word a stranger would try, and nothing else is in the way.
    const find = words => f.page(w => { const i = document.querySelector('#find'); i.value = w; i.dispatchEvent(new Event('input')); return new Promise(r => setTimeout(() => r([...document.querySelectorAll('main .place, main .check, main .wide, main form, main li, main button, main summary, #search-result')].filter(e => e.checkVisibility()).map(e => e.innerText.replace(/\s+/g, ' ').trim())), 60)); }, words);
    for (const [words, wanted] of Object.entries({ africa: /^Africa, country not given If you choose nothing: shown until every region of Africa is hidden/, usa: /United States/, 'hide turkey': /Turkey/, curacao: /Curaçao/, 'west asia': /Middle East, country not given/, likes: /No numbers of likes/, 'for you': /Hide the “For you” tab/, nsfw: /sensitive/, bait: /Ragebait/, trump: /Politics/, 'x-posed': /X-Posed/,
      whitelist: /Account/, stop: /home feed slows down/, loading: /home feed slows down/, faint: /Hidden posts are/, backup: /Save to a file/, broken: /Save a report/, topic_one: /@topic_one/, muted: /undo it here/, undo: /undo it here/ })) {
      const seen = await find(words);
      assert.ok(seen.some(t => wanted.test(t)), `"${words}" finds ${seen.join(' | ')}`); assert.ok(seen.length <= 25, `"${words}" leaves ${seen.length} things`);
    }
    assert.match((await find('atlantis')).join(), /No setting, place, word or account like “atlantis”/);
    await find('');
  } finally { await f.stop(); }
}

// The user, Dec 24: "Africa" without a country goes, North Africa stays. By clicks, from the settings to the feed.
async function wide() {
  const { x, f, inSettings, home, buttons, choose } = await both({ knows: false });
  const FROM = { 5001: 'Africa App Store', 5002: 'Egypt App Store', 5003: 'North Africa Android App', 5004: 'Nigeria App Store', 5005: 'East Asia & Pacific App Store', 5006: 'West Asia App Store' };
  x.posts = Object.keys(FROM).map(id => ({ id, handle: `from_${id}` })); x.about = Object.fromEntries(Object.entries(FROM).map(([id, source]) => [`from_${id}`, { source, account_based_in: 'United States' }]));
  const left = async () => (await home()).handles.map(h => h.slice(5)).join();
  try {
    await home(); await wait(1500);
    assert.equal(await left(), '5001,5002,5003,5004,5005,5006');
    await inSettings(async () => {
      await f.openSettings(); await f.click('#find'); await f.keys('africa'); await wait(250);
      for (const place of ['West Africa', 'East Africa', 'Southern Africa', 'Central Africa']) { await f.click(`#found [data-place="${place}"] button`); await wait(200); }
      await f.page(() => { document.activeElement.id = 'in-use'; });
    });
    assert.equal(await left(), '5001,5002,5003,5005,5006', 'nothing chosen for "Africa": shown, as before');
    await inSettings(async () => {
      await wait(4000);   // posts were hidden meanwhile, so the page has drawn its lists anew
      assert.equal(await f.page(() => document.activeElement.id), 'in-use', 'not the one somebody is just using');
      await f.openSettings();
      assert.match(await f.page(() => document.querySelector('#left').textContent), /Still shown, because X names no country/);
      await f.click('#left ~ [data-place=Africa] button'); await wait(250);
    });
    assert.equal(await left(), '5002,5003,5005,5006', '"Africa" is gone; Egypt and "North Africa" stay');
    await f.click(`${postAt('5005')} .excise-label`); await wait(150);
    assert.deepEqual((await buttons()).slice(1), ['Hide everything from East Asia & Pacific, country not given']);
    await choose('Hide everything from East Asia & Pacific, country not given');
    await f.click(`${postAt('5006')} .excise-label`); await wait(150);
    assert.deepEqual((await buttons()).slice(1), ['Hide everything from Middle East', 'Hide everything from Middle East, country not given']);
    await f.keys('Escape');
    assert.equal(await left(), '5002,5003,5006');
  } finally { await f.stop(); }
}

// The panel under the toolbar button: opens there, tells what was hidden, acts on whoever is on the screen.
async function panel() {
  const { x, f, inSettings, home, set } = await both();
  const text = () => f.page(() => document.querySelector('main').innerText.replace(/\s+/g, ' ')), saved = () => f.page(async () => { const w = window.wrappedJSObject ?? window; return JSON.stringify(await w.browser.runtime.sendMessage(w.JSON.parse('{"type":"settings"}'))); }).then(JSON.parse);
  const open = async () => { const host = await f.browser(id => WebExtensionPolicy.getByID(id).mozExtensionHostname, 'excise@tealdragon204'); await f.open(`moz-extension://${host}/src/panel/index.html`); await wait(500); };
  try {
    await set(SETTINGS); x.posts = [...POSTS.slice(0, 6), ...HIDDEN]; await home();
    // The real button. What is inside is looked at in a tab of its own below, as the test protocol cannot reach into a panel.
    const popup = await f.browser(async () => {
      const w = Services.wm.getMostRecentWindow('navigator:browser'), { ExtensionParent } = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
      await ExtensionParent.apiManager.global.browserActionFor(WebExtensionPolicy.getByID('excise@tealdragon204').extension).openPopup(w, true);
      for (let i = 0; i < 50; i++) { const b = w.document.querySelector('.webextension-popup-browser'); if (b?.currentURI?.spec.includes('/panel/') && b.getBoundingClientRect().height > 100) { const r = b.getBoundingClientRect(), found = [b.currentURI.spec.replace(/.*\/src/, ''), Math.round(r.width)]; b.closest('panel').hidePopup(); return found; } await new Promise(r => w.setTimeout(r, 100)); }
      return null;
    });
    assert.equal(popup?.[0], '/panel/index.html'); assert.ok(popup[1] > 300 && popup[1] < 420, `${popup[1]} wide`);
    await inSettings(async () => {
      await open();
      assert.match(await text(), /^Hidden on this page: 5 Turkey 2 Politics, from Italy 1 Ragebait 1 Sensitive 1 See them On the screen now @maple_ann/);
      await f.click('#here .place button'); await wait(300);
      assert.equal((await saved()).blocked.Canada, 'all');
      assert.equal(await f.page(() => document.activeElement.ariaLabel), 'Canada', 'the keyboard stays there');
      assert.match(await text(), /^Hidden on this page: 6 /, 'counted at once, without opening the panel again');
      assert.match(await text(), /@maple_ann/, 'whoever was just hidden stays in the panel, with the way back');
      const pick = value => f.page(v => { const s = document.querySelector('#here select[aria-label=Canada]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, value);
      await pick(''); await wait(300);
      assert.equal((await saved()).blocked.Canada, undefined); assert.match(await text(), /^Hidden on this page: 5 /, 'undone in the panel');
      await f.click('#here .place button'); await wait(300);
      await open();
      assert.match(await text(), /^Hidden on this page: 6 /, 'also what went from the screen just now');
      await f.click('#here [data-place=Canada] select').catch(() => {});
      await f.page(async () => { const w = window.wrappedJSObject ?? window; await w.browser.runtime.sendMessage(w.JSON.parse('{"type":"place","name":"Turkey","mode":null}')); });
      await open();
      assert.match(await text(), /Reload to see 2 posts again/, 'Turkey is shown now, and so is the one quoting it');
      await f.click('#enabled'); await wait(300);
      assert.match(await text(), /^eXcise is off/); assert.equal((await saved()).enabled, false);
      await f.click('#enabled'); await wait(300);
    });
    await f.open('https://x.com/video_maker'); await wait(1200);
    await inSettings(async () => {
      await open();
      assert.match(await text(), /^Nothing hidden on this page On the screen now @video_maker/, 'a profile is about its owner');
      await f.page(() => { [...document.querySelectorAll('#here button')].find(b => /^Always/.test(b.textContent)).id = 'always'; });
      await f.click('#always'); await wait(300);
      assert.ok((await saved()).whitelist.includes('video_maker'));
      assert.match(await text(), /Stop always showing @video_maker/);
      const fits = await f.page(() => document.documentElement.scrollWidth <= innerWidth); assert.ok(fits);
    });
  } finally { await f.stop(); }
}

// After installing: one page, nothing ticked in advance, Firefox's own question, and never again.
async function start() {
  const x = await pretendX({}), f = await startFirefox({ ...x.firefox, start: true });
  const pages = () => f.browser(() => Services.wm.getMostRecentWindow('navigator:browser').gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec).filter(u => u.endsWith('/src/start/index.html')).length);
  const page = async () => { const host = await f.browser(id => WebExtensionPolicy.getByID(id).mozExtensionHostname, 'excise@tealdragon204'); await f.open(`moz-extension://${host}/src/start/index.html`); await wait(300); }, uses = async () => (await f.ask({ type: 'settings' })).community;
  try {
    for (let i = 0; i < 50 && !await pages(); i++) await wait(100);
    assert.equal(await pages(), 1, 'opens by itself');
    assert.equal(await f.browser(() => Services.wm.getMostRecentWindow('navigator:browser').gBrowser.currentURI.spec.endsWith('/src/start/index.html')), true, 'in front');
    assert.equal(await uses(), false, 'nothing is decided by itself');
    await f.tab();   // in front, or Firefox asks nothing
    await page();
    assert.equal(await f.page(() => document.querySelectorAll('input').length), 0, 'and nothing is ticked');
    // Read in five seconds: at most 40 words before "Details", all of it on a phone's screen without scrolling. The rest is folded, not lost.
    await f.size(360, 640); await wait(300);
    const at = await f.page(() => ({ words: document.querySelector('main').innerText.split(/\s+/).filter(w => /\w/.test(w)).length, room: innerHeight - document.querySelector('summary').getBoundingClientRect().bottom, sideways: document.documentElement.scrollWidth - innerWidth, folded: !document.querySelector('details').open, rest: document.querySelector('details').textContent }));
    assert.ok(at.words <= 40 && at.room >= 0 && at.sideways <= 0 && at.folded, JSON.stringify(at));
    for (const fact of [/One person runs it/, /IP address/, /Never sent/, /eXcise also adds to the list/, /wrong or old/, /X has to confirm/, /Firefox asks once more/, /change your mind/]) assert.match(at.rest, fact);
    await f.size(1280);
    await f.click('#yes'); assert.match(await f.answerPrompt(false), /website content/i); await wait(300);
    assert.match(await f.page(() => document.querySelector('#said').textContent), /off, and nothing is sent/); assert.equal(await uses(), false);
    await page(); await f.click('#yes'); await f.answerPrompt(true); await wait(300);
    assert.match(await f.page(() => document.querySelector('#said').textContent), /The list is on/); assert.equal(await uses(), true);
    await page(); assert.equal(await f.page(() => document.querySelector('#yes').textContent), 'Keep using it');
    const allowed = () => f.page(async () => JSON.stringify((await (window.wrappedJSObject ?? window).browser.permissions.getAll()).data_collection ?? []));
    assert.equal(await allowed(), '["websiteContent"]');
    await f.click('#no'); await wait(300); assert.equal(await allowed(), '[]', 'the permission is given back'); assert.equal(await uses(), false);
    const before = await pages(); await f.tab(); await f.open('https://x.com/home'); await f.reload(); await wait(1500);
    assert.ok(await pages() <= before, 'asked once');
    assert.deepEqual(x.asked, []);
  } finally { await f.stop(); }
}

module.exports = { wide, panel, start, fits, updated, kept, wrong, settings, tidy, menus, savesAll, odd, badAnswers, acting };
