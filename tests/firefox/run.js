'use strict';
// eXcise in a real Firefox against a pretend X. Takes a minute and needs Firefox and openssl, so it is not part of `node --test`:
//   node tests/firefox/run.js [names of tests]
// SITE=new runs it against X's rebuilt site.
const assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), { startFirefox, tempDir, wait } = require('./firefox'), { pretendX, countryOf } = require('./pretend-x');
const people = (n, from) => Array.from({ length: n }, (_, i) => ({ id: String(1000 + from + i), handle: `u${from + i}` }));
const load = f => f.page(() => (window.wrappedJSObject ?? window).load());

async function consent() {
  const f = await startFirefox();
  try {
    const checked = async () => { await wait(300); return f.page(() => document.querySelector('#community').checked); };
    await f.openSettings();
    await f.click('#community');
    assert.match(await f.answerPrompt(false), /website content/i);
    assert.equal(await checked(), false, 'stays off after "no"');
    await f.click('#community'); await f.answerPrompt(true);
    assert.equal(await checked(), true);
    await f.openSettings();
    assert.equal(await checked(), true, 'is remembered');
    assert.deepEqual(await f.page(() => [document.documentElement.scrollWidth <= innerWidth, document.querySelector('#status').textContent.includes('Accounts known')]), [true, true]);
    const names = () => f.page(() => document.querySelector('#whitelist').textContent), add = async text => { await f.page(t => { document.querySelector('#whitelist-name').value = t; }, text); await f.click('#whitelist-add button'); await wait(300); };
    await add('@Ann, https://x.com/Bob_1/status/5 not-a-name');
    assert.equal(await names(), '@annRemove@bob_1Remove');
    assert.match(await f.page(() => document.querySelector('#whitelist-result').textContent), /Not an X name: not-a-name/);
    await f.click('#whitelist button'); await wait(300);
    assert.equal(await names(), '@bob_1Remove');
    await f.click('#find'); await f.keys('south asia'); await wait(300); await f.click('#found [data-place="South Asia"] button'); await wait(300);
    await f.page(() => { const s = document.querySelector('#found select[aria-label="South Asia"]'); s.value = 'mute'; s.dispatchEvent(new Event('change')); }); await wait(300);
    const saved = await f.ask({ type: 'settings' });
    assert.deepEqual([saved.blocked, saved.whitelist], [{ 'South Asia': 'mute' }, ['bob_1']]);
  } finally { await f.stop(); }
}

async function list() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 50 }), f = await startFirefox(x.firefox);
  try {
    await f.ask({ type: 'set', changes: { blocked: { India: 'all' }, community: true } });
    x.posts = [...people(99, 1), { id: '5000', handle: 'u500' }];
    x.follows.add('u3');
    await f.open('https://x.com/home');
    const first = await load(f);
    assert.deepEqual(first.handles.filter(h => countryOf(h) === 'India'), ['u3'], 'only the followed one is left');
    assert.equal(first.handles.length, 68);
    assert.ok(!x.asked.includes('u3'));
    await wait(600);
    assert.deepEqual(await f.page(() => {
      const a = document.querySelector('article'), at = e => e.getBoundingClientRect(), label = at(a.querySelector('.excise-label')), name = at(a.querySelector('[data-testid="User-Name"], [id$="-author"]'));
      return [label.top >= name.bottom - 1, label.bottom <= at(a.querySelector('.text')).top + 1, Math.round(label.left - name.left)];
    }), [true, true, 0], 'the label has a line of its own, between name and text');
    assert.equal(await f.page(() => document.querySelectorAll('.excise-label').length), 68, 'one label each');
    await f.page(() => { const a = document.querySelector('article'), old = document.createElement('button'); old.className = 'excise-label'; a.querySelector('[data-testid="User-Name"], [id$="-author"]').append(old); });
    const page = await f.tab(); await f.ask({ type: 'set', changes: { label: 'region' } }); await f.tab(page); await wait(500);   // draws all again
    assert.deepEqual(await f.page(() => [...document.querySelector('article').querySelectorAll('.excise-label')].map(l => l.className)), ['excise-label excise-line'], 'one left by an earlier version goes');
    assert.ok(!x.leaked, 'no cookies and no add-on address sent');
    const media = [{ id_str: '77', type: 'video', media_url_https: 'https://x.com/77' }];
    x.posts = [{ id: '1', handle: 'u1', media }, { id: '2', handle: 'u2', media }, { id: '4', handle: 'u4' }];
    await f.open('https://x.com/home'); await load(f); await wait(500);
    await f.click('.excise-label');
    await f.page(() => [...document.querySelectorAll('.excise-menu button')].find(b => b.textContent === 'Hide this video everywhere').click());
    await wait(500);
    assert.equal(await f.page(() => document.querySelectorAll('[data-excise=hide]').length), 2, 'both posts with the video go at once');
    assert.deepEqual((await load(f)).handles, ['u4'], 'and stay away');
    const feed = await f.tab(); await f.openSettings();
    assert.match(await f.page(() => document.querySelector('#hidden-media').textContent), /A video posted by @u1.*Show again/);
    await f.page(() => { document.querySelector('#hidden-media').closest('details').open = true; }); await f.click('#hidden-media button'); await wait(300);
    assert.match(await f.page(() => document.querySelector('#hidden-media').textContent), /Nothing yet/);
    await f.tab(feed);
    assert.equal((await load(f)).handles.length, 3);
    x.posts = [{ id: '11', handle: 'u1', quotes: 'u6' }, { id: '12', handle: 'u3', quotes: 'u6' }, { id: '13', handle: 'u1', quotes: 'u2' }];   // u3 is followed
    await f.open('https://x.com/home');
    assert.deepEqual((await load(f)).handles, ['u3', 'u1'], 'a stranger quoting a blocked account is gone');
    await wait(600);
    assert.deepEqual(await f.page(() => [...document.querySelectorAll('.excise-quoted')].map(l => {
      const box = l.closest('[role="link"]'), at = e => e.getBoundingClientRect();
      return [l.textContent, at(l).top >= at((box.querySelector('[data-testid="User-Name"]') ?? box.querySelector('.by'))).bottom - 1, at(l).bottom <= at(box.querySelector('.text')).top + 1];
    })), [['🇮🇳 South Asia', true, true], ['🇨🇦 North America', true, true]], 'the quoted account has a label under its name');
    assert.equal(await f.page(() => document.querySelectorAll('.excise-label').length), 2);
    if (process.env.SITE === 'new') {   // a repost: the post itself is in a box of its own, as a quote is
      await f.page(() => { for (const post of document.querySelectorAll('li article:not(article article)')) { post.querySelectorAll('.excise-label, .excise-quoted').forEach(l => l.remove()); const inner = document.createElement('article'); inner.append(...post.childNodes); post.append(inner); } });
      await wait(700);
      assert.deepEqual(await f.page(() => [...document.querySelectorAll('.excise-quoted')].map(l => !!l.closest('[role="link"], [data-slot="embedded-tweet-frame"]'))), [true, true], "the quoted account's label stays in the quote of a repost");
    }
    x.posts = people(100, 1000); x.list = 'stalls';
    const stalled = await load(f);
    assert.equal(stalled.handles.length, 100);
    assert.ok(stalled.took < 2500, `${stalled.took} ms with a stalling list`);
    x.posts = people(100, 1);
    const known = await load(f);
    console.log(`  feed of 100 posts: ${known.took} ms once known, ${first.took} ms with the list, ${stalled.took} ms while it stalls`);
  } finally { await f.stop(); }
}

// X closed, the connection lost, Firefox restarted: it goes on, and does nothing twice.
async function unattended() {
  const x = await pretendX({ windowMs: 10_000, perWindow: 20 });
  let f = await startFirefox(x.firefox);
  try {
    await f.ask({ type: 'set', changes: { blocked: { India: 'mute' } } });
    x.follows.add('u9');
    x.posts = [...people(18, 1), { id: '7777', handle: 'u7000', text: 'White people, are you offended?', replies: 500, likes: 100 }];
    await f.open('https://x.com/home');
    assert.ok(!(await load(f)).handles.includes('u7000'), 'ragebait is gone');
    await wait(4000);
    assert.equal(await f.page(() => document.querySelectorAll('.excise-label').length), 18);
    assert.ok(await f.page(() => document.querySelectorAll('[data-excise=hide]').length > 0), 'hidden once the country is known');
    await f.open('about:blank');
    await wait(5000);
    x.cut(true); await wait(4000); x.cut(false);
    await f.stop();
    f = await startFirefox({ ...x.firefox, profile: f.profile });
    for (let i = 0; i < 45 && x.mutes.length < 5; i++) await wait(1000);
    await wait(9000);
    assert.deepEqual([...x.mutes].sort(), ['u12', 'u15', 'u18', 'u3', 'u6'], 'each once, and not the followed u9');
    assert.equal(new Set(x.lookups).size, x.lookups.length, 'nobody looked up twice');
    assert.equal(x.refused, 0);
  } finally { await f.stop(); }
}

// The end of the feed: X's own loading sign for a while, and nothing else that X would not show itself.
async function slowFeed() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 200 }), f = await startFirefox(x.firefox), other = await f.tab().then(async first => f.tab(first)), NEW = process.env.SITE === 'new';
  return {
    x, f, set: async changes => { const tab = await f.tab(other); await f.ask({ type: 'set', changes }); await f.tab(tab); await wait(300); },
    ask: async m => { const tab = await f.tab(other); try { return await f.ask(m); } finally { await f.tab(tab); } },
    open: async (how = {}) => { await f.open('https://x.com/home'); await f.page(how => { const w = window.wrappedJSObject ?? window; w.eval(`endless(${JSON.stringify(how)})`); }, how); await wait(300); },
    view: () => f.page(NEW => {
      const w = window.wrappedJSObject ?? window, all = [...document.querySelectorAll('[data-n]')], sign = document.querySelector(NEW ? '[role=status][aria-label=Loading] svg' : '[role=progressbar] svg')?.getBoundingClientRect(), says = JSON.parse(w.eval('JSON.stringify(xSays)'));
      const ids = all.map(c => [Number(c.dataset.n), (c.querySelector('[data-href]')?.dataset.href ?? c.querySelector('a[href*="/status/"]').getAttribute('href')).split('/').at(-1)]).sort((a, b) => a[0] - b[0]);
      return { y: Math.round(scrollY), high: parseFloat(document.querySelector('#feed').firstElementChild.style.minHeight), first: ids[0], last: ids.at(-1), sign: !!sign && sign.top < innerHeight && sign.bottom > 0, ...says,
        ours: [...document.querySelectorAll('[class*=excise]')].filter(e => !e.closest('article')).map(e => e.className), said: document.querySelector('#feed').lastElementChild.innerText.trim() };
    }, NEW),
    // Goes down like somebody holding End, and tells how long the loading sign stood there once the reader was at the end.
    async down() {
      for (let y = -1, i = 0; i < 30; i++) { const now = await f.page(() => { scrollTo(0, 1e7); return scrollY; }); if (now === y) break; y = now; await wait(60); }
    },
  };
}
async function end() {
  const { x, f, set, ask, open, view, down } = await slowFeed(), until = async (test, most = 80) => { for (let i = 0; i < most; i++) { const v = await view(); if (test(v)) return v; await wait(50); } throw new Error(`waited in vain: ${test} ${JSON.stringify(await view())}`); };
  try {
    x.posts = people(400, 1);
    await set({ stopAfter: 10, stopWait: 2, stopAround: 1 });
    await open();
    let v = await view();
    assert.deepEqual([v.first[0], v.count, v.said, v.ours], [0, 10, '', []], 'the first ten come at once');
    const took = [];
    for (const count of [20, 30, 40]) {
      await down();
      v = await view();
      const start = Date.now();
      assert.deepEqual([v.count, v.last[0], v.sign, v.state, v.said, v.ours], [count - 10, count - 11, true, 'loading', '', []], "X's own sign, without a word or anything of ours");
      const { y } = v; v = await until(v => v.count === count);
      took.push(Date.now() - start);
      assert.equal(v.y, y, 'the page does not jump');
    }
    assert.ok(took.every(t => t > 400 && t < 3900) && new Set(took.map(t => Math.round(t / 25))).size > 1, `never the same: ${took}`);

    // New posts while it loads: on top, with everything else still there, and the loading goes on.
    await set({ stopWait: 5, stopAround: 0 });
    await open(); v = await until(v => v.count, 150); await down(); v = await view();
    x.posts = [{ id: '9001', handle: 'u70' }, { id: '9002', handle: 'u71' }, ...x.posts];
    assert.equal(await f.page(() => (window.wrappedJSObject ?? window).eval('poll()')), 2, 'new ones are not held back');
    await f.click('#pill'); await wait(200);
    const top = await view();
    assert.deepEqual([top.first, top.state], [[0, '9001'], 'loading']);
    assert.deepEqual([top.count, top.high - v.high], [v.count + 2, 600], 'all posts stay, two are added');

    // A reload and a second tab: X's sign where the first posts come, then posts again.
    await set({ stopWait: 3 }); await until(v => v.count > top.count, 150);
    let start = Date.now();
    await open(); v = await view();
    assert.deepEqual([v.count, v.sign, v.said], [0, true, ''], 'a reload is as slow');
    v = await until(v => v.count);
    assert.ok(Date.now() - start > 2500 && v.count === 10);
    const first = await f.tab();
    await open(); assert.deepEqual([(await view()).count, (await view()).sign], [0, true], 'so is a second tab');
    await until(v => v.count);
    await f.tab(first);

    // X itself in trouble: its own error at once, and its own button works.
    await down(); v = await until(v => v.count === 20, 120);
    x.broken = 'status'; await down();
    v = await until(v => v.state === 'error');
    assert.match(v.said, /Something went wrong/);
    x.broken = null; const before = v.count; await f.click('#retry');
    v = await until(v => v.count > before, 120);
    // Far less patience than the wait: the old site gives up after nine seconds, but not here.
    await open({ impatience: 1000 }); v = await until(v => v.count, 120); await down(); await wait(2000);
    assert.equal((await view()).state, 'loading', 'no error while it waits');
    // Another time counts for the wait that is on, too.
    await set({ stopWait: 60 }); await wait(3500); assert.equal((await view()).state, 'loading', 'longer now');
    start = Date.now(); await set({ stopWait: 1 }); await until(v => v.state === ''); assert.ok(Date.now() - start < 2500, 'shorter: at once');
    // Switched off meanwhile: all there at once.
    await set({ stopWait: 60 }); await down(); await wait(300); assert.equal((await view()).state, 'loading');
    start = Date.now(); const here = (await view()).count; await set({ stopAfter: 0 });
    await until(v => v.count > here); assert.ok(Date.now() - start < 2500, 'switched off: no more waiting');
    await down(); await down(); await until(v => v.count > here + 40);
    const { portions } = await ask({ type: 'report' });
    assert.ok(portions.log.some(l => l.what === 'waited') && portions.waiting === 0);
    // eXcise switched off in Firefox itself, or renewed, with X still open: X goes on by itself.
    const turn = on => f.browser(async on => { const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'); const a = await AddonManager.getAddonByID('excise@tealdragon204'); await (on ? a.enable() : a.disable()); }, on);
    for (const renewed of [false, true]) {
      await open(); const { count } = await until(v => v.count);
      await turn(false); if (renewed) await turn(true); await wait(500);
      await down(); v = await view();
      assert.ok(v.count > count && v.state !== 'error', `${renewed ? 'renewed' : 'off'}: ${JSON.stringify([count, v.count, v.state, v.said])}`);
      if (!renewed) await turn(true);
    }
  } finally { await f.stop(); }
}

// Several rounds, reading slowly and jumping about: every post once, in order, none lost, no needless requests, and the clock starts only at the end.
async function rounds() {
  const { x, f, set, open, view, down } = await slowFeed();
  try {
    x.posts = people(300, 1).map((p, i) => ({ ...p, handle: `u${i * 3 + 1}` }));   // nobody from India here
    await set({ stopAfter: 30, stopWait: 1, stopAround: 0, blocked: { India: 'all' } });
    await open({ uneven: true });
    const seen = new Set(), look = async () => { for (const id of await f.page(() => [...document.querySelectorAll('[data-n]')].map(c => (c.querySelector('[data-href]')?.dataset.href ?? c.querySelector('a[href*="/status/"]').getAttribute('href')).split('/').at(-1)))) seen.add(id); };
    for (const end of [30, 60, 90, 120]) {
      let v;
      for (let i = 0; i < 200; i++) { await look(); const y = await f.page(() => { scrollBy(0, innerHeight * .8); return Math.round(scrollY); }); await wait(40); v = await view(); if (v.sign && v.y === y && v.state === 'loading') break; }
      await look();
      assert.equal(v.last[0], end - 1);
      const fetches = v.fetches;
      if (end === 60) {   // up and down again while it waits: nothing moves or goes
        await set({ stopWait: 3 }); const { y } = await view(); await f.page(() => scrollTo(0, 0)); await wait(200); assert.equal((await view()).first[0], 0); await f.page(y => scrollTo(0, y), y); await wait(200); assert.equal((await view()).last[0] >= end - 1, true); await set({ stopWait: 1 });
      }
      for (let i = 0; i < 100 && (await view()).last[0] < end; i++) await wait(50);
      assert.ok((await view()).fetches - fetches <= 1, 'X is not made to ask on and on');
    }
    assert.deepEqual([...seen].slice(0, 120), x.posts.slice(0, 120).map(p => p.id), 'every post, once and in order');
    // Who reads slowly does not use up the wait before getting there.
    await set({ stopWait: 2 }); await open(); await down(); await wait(100);
    for (let i = 0; i < 100 && (await view()).state === 'loading'; i++) await wait(50);
    await f.page(() => scrollBy(0, 1200)); await wait(2600);   // X has asked for more, the reader is not at the end
    if ((await view()).state === 'loading') { await down(); assert.equal((await view()).state, 'loading', 'the clock starts at the end'); await wait(2600); assert.notEqual((await view()).last[0], undefined); }
  } finally { await f.stop(); }
}

// What only a browser can do: read and write video, and draw posts.
// X lays things over its photos and shows a menu of its own. Firefox's has "Copy Image".
async function photos() {
  const x = await pretendX({}), f = await startFirefox(x.firefox);
  try {
    const other = await f.tab().then(async first => f.tab(first));
    await f.open('https://x.com/home'); await wait(1500);   // until eXcise has started on the page
    await f.page(() => {
      const src = c => `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100'><rect width='200' height='100' fill='${c}'/><!--pbs.twimg.com/media/--></svg>`;
      const box = (id, inside) => `<div id="${id}" style="position:relative; z-index:0; width:200px; height:100px; margin:8px">${inside}</div>`, over = 'position:absolute; inset:0';
      document.body.innerHTML = box('new', `<div inert><img src="${src('red')}" style="pointer-events:none"></div><a href="/ann/status/1/photo/1" style="${over}"></a>`)
        + box('old', `<a href="/ann/status/1/photo/1"><div style="${over}"><div style="${over}; background:blue"></div><img src="${src('blue')}" style="${over}; z-index:-1; opacity:0"></div></a>`)
        + box('video', `<video style="${over}; width:200px; height:100px"></video><img src="${src('green')}" style="pointer-events:none"><div style="${over}"></div>`)
        + '<p id="text">Some text</p>';
      (window.wrappedJSObject ?? window).eval(`theirs = 0; clicks = 0; document.addEventListener('contextmenu', e => { e.preventDefault(); theirs++; }); document.addEventListener('click', e => { e.preventDefault(); clicks += e.target.matches('a'); });`);
    });
    const theirs = () => f.page(() => (window.wrappedJSObject ?? window).theirs), layers = () => f.page(() => [...document.querySelectorAll('*')].map(e => getComputedStyle(e).pointerEvents + e.style.getPropertyPriority('pointer-events') + e.inert).join()), before = await layers();
    for (const id of ['new', 'old']) {
      const menu = await f.rightClick('#' + id);
      assert.deepEqual([menu?.image, /media/.test(menu?.url)], [true, true], id);
    }
    assert.equal(await theirs(), 0);
    assert.equal(await layers(), before, 'everything is put back');
    await f.click('#new a');
    assert.equal(await f.page(() => (window.wrappedJSObject ?? window).clicks), 1, 'a click still opens the photo');
    for (const id of ['video', 'text']) assert.equal(await f.rightClick('#' + id), null, id);
    assert.equal(await theirs(), 2, "X's own menus elsewhere stay");
    const tab = await f.tab(other); await f.ask({ type: 'set', changes: { enabled: false } }); await f.tab(tab); await wait(400);
    assert.equal(await f.rightClick('#new'), null, 'eXcise is off');
  } finally { await f.stop(); }
}

async function saves() {
  const files = tempDir('saved'), f = await startFirefox({ prefs: { 'browser.download.folderList': 2, 'browser.download.dir': files } });
  const server = require('node:http').createServer((q, r) => {
    r.writeHead(200, { 'content-type': 'video/mp4', 'content-length': 50_000 });
    if (q.url === '/whole') return r.end(Buffer.alloc(50_000));
    r.write(Buffer.alloc(5000)); setTimeout(() => r.destroy(), 300);   // the connection breaks
  }).listen(0, '127.0.0.1');
  try {
    const host = await f.browser(() => WebExtensionPolicy.getByID('excise@tealdragon204').mozExtensionHostname);
    await f.open(`moz-extension://${host}/_generated_background_page.html`);
    await wait(500);
    const clip = 'data:video/mp4;base64,' + fs.readFileSync(path.join(__dirname, '../fixtures/clip.mp4')).toString('base64');
    const made = await f.page(async clip => {
      const w = window.wrappedJSObject ?? window, own = x => w.JSON.parse(JSON.stringify(x)), call = g => typeof exportFunction === 'function' ? exportFunction(g, window) : g;
      const start = async b => new TextDecoder().decode(new Uint8Array(await b.slice(0, 12).arrayBuffer())).replace(/[^\w]/g, '');
      const file = { id: '1', media: 0, ms: 1000, gif: true, versions: [{ url: clip, bitrate: 0 }] };
      const card = more => ({ id: '1', handle: 'ann', name: 'Ann', avatar: null, time: 1, text: 'Hi', images: [], attached: null, quote: null, ...more });
      const none = call(() => {}), no = call(() => false);
      const gif = await w.makeGif(own(file), none, no), video = await w.combineVideo(await w.onOneCard(own(card({ images: [{ url: '', width: 640, height: 360, video: true }] })), own(file)), own(file), true, none, no);
      const long = await w.drawCards(own([card({ text: 'word '.repeat(3000) })]), true), size = await w.createImageBitmap(long[0]);
      const tall = await w.createImageBitmap((await w.drawCards(own([card({ images: [{ url: '', width: 500, height: 1000 }] })]), true))[0]);
      return { tall: tall.height / tall.width, gif: [await start(gif), gif.size > 1000], video: [await start(video), video.size > 1000], pages: long.length, width: size.width };
    }, clip);
    const left = await f.page(async clip => {
      const w = window.wrappedJSObject ?? window, own = x => w.JSON.parse(JSON.stringify(x)), call = g => typeof exportFunction === 'function' ? exportFunction(g, window) : g;
      const card = more => ({ id: '1', handle: 'ann', name: 'Ann', avatar: null, time: 1, text: 'Hi', images: [], attached: null, quote: null, ...more });
      const file = { id: '2', media: 0, ms: 1000, versions: [{ url: clip, bitrate: 0 }] }, quote = card({ id: '2', images: [{ url: '', width: 320, height: 180, video: true }] });
      const made = await w.combineVideo(await w.onOneCard(own(card({ quote })), own(file)), own(file), true, call(() => {}), call(() => false));
      const { video } = w.readMp4(new w.Uint8Array(await made.arrayBuffer())), canvas = document.createElement('canvas');
      canvas.width = video.width; canvas.height = video.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      await w.playThrough(video, call(frame => ctx.drawImage(frame, 0, 0)), call(() => false), call(() => 0));
      const { data } = ctx.getImageData(45, Math.floor(canvas.height * .6), canvas.width - 90, 20);   // across the video, below all text, inside the frame of the quoted post
      return Math.max(...data.filter((_, i) => i % 4 === 1));
    }, 'data:video/mp4;base64,' + fs.readFileSync(path.join(__dirname, '../fixtures/white-black.mp4')).toString('base64'));
    // On one card as long as all of it can be read; by itself with only what belongs to it. A still that is black gives way to a moment that shows something.
    const cards = await f.page(async (black, dark) => {
      const w = window.wrappedJSObject ?? window, own = x => w.JSON.parse(JSON.stringify(x)), call = g => typeof exportFunction === 'function' ? exportFunction(g, window) : g;
      const card = more => ({ id: '1', handle: 'ann', name: 'Ann', avatar: null, time: 1, text: 'Hi', images: [], attached: null, quote: null, ...more }), file = { id: '2', media: 1, ms: 3000, versions: [{ url: black, bitrate: 0 }] };
      const quote = more => card({ id: '2', handle: 'bob', text: 'Look', images: [{ url: '', width: 400, height: 300, video: false }, { url: dark, width: 180, height: 320, video: true, ms: 3000 }], ...more }), only = { images: [{ url: dark, width: 180, height: 320, video: true, ms: 3000 }] }, first = { ...file, media: 0 };
      const text = s => s?.post.textContent.replace(/\s+/g, ' ') ?? null, day = /Jan 1, 1970|Dec 31, 1969/g;
      const short = await w.onOneCard(own(card({ quote: quote(only) })), own(first)), long = await w.onOneCard(own(card({ text: 'word '.repeat(400), quote: quote(only) })), own(first));
      const by = await w.byItself(own(card({ quote: quote() })), own(file)), much = await w.byItself(own(card({ quote: quote({ text: 'word '.repeat(400) }) })), own(file)), mine = await w.byItself(own(card({ ...only, id: '2' })), own(first));
      const { quote: { images } } = await w.withStills(own(card({ quote: quote(only) })), own([first]), call(x => w.readVideo(x, call(() => false))));
      const look = await w.image(images[0].url, 'x');
      return { short: text(short), long: text(long), by: text(by).replace(day, ''), pictures: by.post.querySelectorAll('.image').length, much: text(much).length, large: parseFloat(much.hole.style.width), mine: text(mine).replace(day, ''), changed: images[0].url !== dark, shows: w.contrast(look), size: [look.naturalWidth, look.naturalHeight] };
    }, 'data:video/mp4;base64,' + fs.readFileSync(path.join(__dirname, '../fixtures/black-start.mp4')).toString('base64'), "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='320'><rect width='180' height='320'/></svg>");
    assert.match(cards.short, /Hi.*Bob|Hi.*bob/); assert.equal(cards.long, null, 'too long for one card');
    assert.match(cards.by, /@bob.*Look ?quoted by @ann$/); assert.equal(cards.pictures, 1, 'without the other photos');
    assert.ok(cards.much < 200 && cards.large > 200, `the video stays large: ${JSON.stringify(cards)}`); assert.doesNotMatch(cards.mine, /quoted by/);
    assert.ok(cards.changed && cards.shows > 14, JSON.stringify(cards)); assert.deepEqual(cards.size, [180, 320]);
    assert.ok(left < 20, `earlier pictures leave no line around a video: ${left}`);
    assert.ok(made.tall > 1.7, `a tall photo is whole and as wide as the text: ${made.tall}`);
    assert.match(made.gif[0], /^GIF89a/);
    assert.match(made.video[0], /ftyp/);
    assert.ok(made.gif[1] && made.video[1]);
    assert.ok(made.pages > 2);
    assert.equal(made.width, 1200, 'long posts stay readable');
    await f.page(async at => { const w = window.wrappedJSObject ?? window; await w.downloadFirst(w.JSON.parse(JSON.stringify([at + '/broken', at + '/whole'])), 'Ann-1.mp4'); }, `http://127.0.0.1:${server.address().port}`);
    assert.deepEqual(fs.readdirSync(files).map(n => [n, fs.statSync(path.join(files, n)).size]), [['Ann-1.mp4', 50_000]], 'nothing is left of a broken download');
    await f.ask({ type: 'note', what: 'a problem', detail: 'x' });
    await f.page(() => { document.querySelector('#save-report').closest('details').open = true; }); await f.click('#save-report'); await wait(700);
    const report = JSON.parse(fs.readFileSync(path.join(files, fs.readdirSync(files).find(n => n.startsWith('excise-report-'))), 'utf8'));
    assert.ok(report.version && report.notes.some(n => n.what === 'a problem'), 'the report is saved');
  } finally { server.close(); await f.stop(); }
}

// Three at a time: each is a whole Firefox, and too many at once make each other fail.
(async () => {
  const start = Date.now(), wanted = process.argv.slice(2), waiting = Object.entries({ unattended, rounds, ...require('./clicks'), consent, saves, photos, list, end }).filter(([name]) => !wanted.length || wanted.includes(name));
  let failed = 0;
  await Promise.all([1, 2, 3].map(async () => {
    for (let next; (next = waiting.shift());) {
      const [name, test] = next, start = Date.now(), took = () => `${Math.round((Date.now() - start) / 1000)} s`;
      try { await test(); console.log(`ok      ${name} (${took()})`); }
      catch (e) { failed++; console.log(`FAILED  ${name} (${took()}): ${e.message}${e.code === 'ERR_ASSERTION' ? `\n        ${JSON.stringify(e.actual)?.slice(0, 600)} instead of ${JSON.stringify(e.expected)?.slice(0, 300)} (${e.stack.match(/run\.js:\d+|clicks\.js:\d+/)?.[0]})` : ''}`); }
    }
  }));
  console.log(failed ? `${failed} FAILED` : `all passed, ${Math.round((Date.now() - start) / 1000)} s`);
  process.exit(failed ? 1 : 0);
})();
