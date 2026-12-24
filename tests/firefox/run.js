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

// The feed ends after the chosen number of posts, survives a reload, and goes on after the wait.
async function end() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 50 }), f = await startFirefox(x.firefox);
  const view = () => f.page(() => {
    const list = document.querySelector('#feed'), bottom = list.getBoundingClientRect().bottom, wall = document.querySelector('.excise-end');
    return { seen: [...list.children].filter(c => c.getBoundingClientRect().top < bottom - 1).length, wall: wall?.innerText.replace(/\s+/g, ' ') ?? null, ends: getComputedStyle(list).overflowY === 'clip' };
  });
  try {
    await f.openSettings();
    await f.page(() => { const s = document.querySelector('#stopAfter'); s.value = '10'; s.dispatchEvent(new Event('change')); });
    await wait(300);
    assert.equal((await f.ask({ type: 'settings' })).stopAfter, 10);
    await f.ask({ type: 'set', changes: { stopWait: 3 } });
    x.posts = people(40, 1);
    await f.open('https://x.com/home');
    await load(f); await wait(600);
    const first = await view();
    assert.deepEqual([first.seen, first.ends], [10, true]);
    assert.match(first.wall, /Load 10 more/);
    await f.open('https://x.com/home'); x.posts = people(40, 100);
    await load(f); await wait(600);
    assert.equal((await view()).seen, 0, 'a reload brings nothing new');
    await f.click('.excise-end button'); await wait(1000);
    const waiting = await view();
    assert.equal(waiting.seen, 0);
    assert.match(waiting.wall, /in \d s/);
    await wait(3000);
    assert.equal((await view()).seen, 10);
    await f.ask({ type: 'set', changes: { stopAfter: 0 } });
    await f.open('https://x.com/home'); await load(f); await wait(600);
    assert.deepEqual(await view(), { seen: 40, wall: null, ends: false });
  } finally { await f.stop(); }
}

// Several rounds on a list that works like X's: scrolls as far as allowed, never past it, and never makes X load on and on.
async function rounds() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 50 }), f = await startFirefox(x.firefox);
  // Scrolls to the end like a person holding Page Down, and notes every post that came on the screen.
  const scroll = () => f.page(async () => {
    const w = window.wrappedJSObject ?? window, seen = new Set(), pause = ms => new Promise(r => setTimeout(r, ms));
    for (let still = 0, last = -1; still < 5; still = scrollY === last ? still + 1 : 0, last = scrollY, scrollBy(0, innerHeight * .8), await pause(60)) {
      const cut = document.querySelector('[data-excise-cut]')?.getBoundingClientRect().bottom ?? Infinity;
      for (const c of document.querySelectorAll('[data-n]')) { const r = c.getBoundingClientRect(); if (r.top < Math.min(innerHeight, cut) - 1 && r.bottom > 0) seen.add(Number(c.dataset.n)); }
    }
    return { last: Math.max(...seen), seen: seen.size, y: scrollY, fetches: w.fetches, wall: document.querySelector('.excise-end button')?.textContent ?? null };
  });
  try {
    await f.ask({ type: 'set', changes: { stopAfter: 30, stopWait: 1 } });
    x.posts = people(400, 1);
    await f.open('https://x.com/home');
    await f.page(() => (window.wrappedJSObject ?? window).endless());
    let before = null;
    for (const end of [30, 60, 90]) {
      const r = await scroll();
      assert.equal(r.last, end - 1);
      assert.equal(r.wall, 'Load 30 more');
      const idle = await f.page(async () => { const w = window.wrappedJSObject ?? window, n = w.fetches; await new Promise(r => setTimeout(r, 700)); return w.fetches - n; });
      assert.equal(idle, 0, 'nothing loads while it waits');
      await f.page(() => scrollTo(0, 0)); await wait(200);   // up to the top and back: the end stays where it is
      assert.equal((await scroll()).last, end - 1);
      // "Show more" makes a post taller: X moves those below, and the end moves along.
      const moved = await f.page(async () => {
        const cut = () => document.querySelector('[data-excise-cut]').getBoundingClientRect().height, old = cut();
        const move = by => { for (const c of document.querySelectorAll('[data-n]')) c.style.transform = `translateY(${c.dataset.n * 300 + by}px)`; };
        move(120); await new Promise(r => setTimeout(r, 300));
        const now = cut();
        move(0); await new Promise(r => setTimeout(r, 300));
        return [now - old, cut() - old];
      });
      assert.deepEqual(moved.map(Math.round), [120, 0], 'the end moves along');
      before = await f.page(() => scrollY);
      await f.click('.excise-end button'); await wait(1500);
      assert.ok(Math.abs(await f.page(() => scrollY) - before) < 2, 'the page does not jump');
    }
  } finally { await f.stop(); }
}

// The end of the feed never takes away what the user is reading, and other tabs and new posts do not get around it.
async function edges() {
  const x = await pretendX({ windowMs: 900_000, perWindow: 50 }), f = await startFirefox(x.firefox);
  const other = await f.tab().then(async first => f.tab(first));   // the settings stay in a tab of their own
  const set = async changes => { const tab = await f.tab(other); await f.ask({ type: 'set', changes }); await f.tab(tab); await wait(400); };
  const open = async uneven => { await f.open('https://x.com/home'); await f.page(u => (window.wrappedJSObject ?? window).endless(u), uneven ?? false); await wait(500); };
  const call = async (name, ...args) => { await f.page((name, args) => { (window.wrappedJSObject ?? window)[name](...args); }, name, args); await wait(500); };
  const view = () => f.page(() => {
    const bottom = Math.min(innerHeight, document.querySelector('[data-excise-cut]')?.getBoundingClientRect().bottom ?? Infinity);
    return { y: Math.round(scrollY), wall: !!document.querySelector('.excise-end'), posts: [...document.querySelectorAll('[data-n]')].filter(c => { const r = c.getBoundingClientRect(); return r.top < bottom - 1 && r.bottom > 1; }).map(c => Number(c.dataset.n)) };
  });
  const to = async y => { await f.page(y => scrollTo(0, y), y); await wait(200); return view(); };
  const by = async dy => { await f.page(dy => scrollBy(0, dy), dy); await wait(150); return view(); };
  const down = async () => { let v = await view(); for (let y = -1; y !== v.y;) { y = v.y; v = await by(500); } return v; };
  const up = async (steps, why) => { let { y } = await view(); for (let i = 0; i < steps; i++) { const v = await by(-600); assert.deepEqual([v.y, v.posts.length > 1], [y - 600, true], why); y = v.y; } };
  try {
    x.posts = people(400, 1);
    await open();
    for (let i = 0; i < 20; i++) await by(600);
    const deep = Math.max(...(await view()).posts);
    await set({ stopAfter: 10, stopWait: 1 });
    await up(8, 'switched on far down, then back up');
    assert.equal((await to(0)).posts[0], 0);
    const end = await down();
    assert.ok(end.wall && Math.max(...end.posts) >= deep, 'what was shown stays');

    await set({ stopAfter: 20 });
    await open(); await to(1e7); await to(1e7);
    await up(6, 'End key, then back up');

    // Posts far down move a lot once X knows how tall those above are.
    await set({ stopAfter: 13 });
    await open(true); for (let i = 0; i < 4; i++) await to(1e7);
    for (let i = 0, at = (await view()).posts[0]; i < 40 && at > 0; i++) {
      const [now] = (await by(-500)).posts;
      assert.ok(now <= at && now >= at - 3, `from post ${at} to ${now}`);
      at = now;
    }

    await set({ stopAfter: 11 });
    await open(); await down();
    const top = await to(0);
    await call('insert', 0, '9001', 'me');
    assert.deepEqual((await view()).posts, top.posts, 'an own post');
    await call('insert', 3, '9002', 'me');
    assert.deepEqual((await view()).posts, top.posts, 'an own reply');
    assert.ok((await down()).wall, 'the end is still there');
    await to(0);
    await call('insert', 0, '9003', 'stranger');
    assert.deepEqual((await view()).posts, [], 'new posts on top wait for the button');
    await call('drop', 0);
    assert.deepEqual((await view()).posts, top.posts, 'the feed is back when the new post is gone');

    await set({ stopAfter: 12 });
    await open();
    const a = Math.max(...(await down()).posts), first = await f.tab();
    x.posts = people(400, 1001);
    await open();
    assert.deepEqual((await view()).posts, []);
    const second = await f.tab(first);
    await f.click('.excise-end button'); await wait(1500);
    assert.equal(Math.max(...(await down()).posts), a + 12, 'a second tab takes nothing');
    await f.tab(second); await wait(400);
    assert.deepEqual((await view()).posts, [], 'and gets nothing');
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
      const gif = await w.makeGif(own(file), none, no), video = await w.combineVideo(own(card({ images: [{ url: '', width: 640, height: 360, video: true }] })), own(file), true, none, no);
      const long = await w.drawCards(own([card({ text: 'word '.repeat(3000) })]), true), size = await w.createImageBitmap(long[0]);
      return { gif: [await start(gif), gif.size > 1000], video: [await start(video), video.size > 1000], pages: long.length, width: size.width };
    }, clip);
    const left = await f.page(async clip => {
      const w = window.wrappedJSObject ?? window, own = x => w.JSON.parse(JSON.stringify(x)), call = g => typeof exportFunction === 'function' ? exportFunction(g, window) : g;
      const card = more => ({ id: '1', handle: 'ann', name: 'Ann', avatar: null, time: 1, text: 'Hi', images: [], attached: null, quote: null, ...more });
      const file = { id: '2', media: 0, ms: 1000, versions: [{ url: clip, bitrate: 0 }] }, quote = card({ id: '2', images: [{ url: '', width: 320, height: 180, video: true }] });
      const made = await w.combineVideo(own(card({ quote })), own(file), true, call(() => {}), call(() => false));
      const { video } = w.readMp4(new w.Uint8Array(await made.arrayBuffer())), canvas = document.createElement('canvas');
      canvas.width = video.width; canvas.height = video.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      await w.playThrough(video, call(frame => ctx.drawImage(frame, 0, 0)), call(() => false), call(() => 0));
      const { data } = ctx.getImageData(0, Math.floor(canvas.height * .6), canvas.width, 20);   // across the video, below all text
      return Math.max(...data.filter((_, i) => i % 4 === 1));
    }, 'data:video/mp4;base64,' + fs.readFileSync(path.join(__dirname, '../fixtures/white-black.mp4')).toString('base64'));
    assert.ok(left < 65, `earlier pictures leave no line around a video: ${left}`);   // the quote's border is 51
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
  const start = Date.now(), wanted = process.argv.slice(2), waiting = Object.entries({ unattended, edges, rounds, ...require('./clicks'), consent, saves, photos, list, end }).filter(([name]) => !wanted.length || wanted.includes(name));
  let failed = 0;
  await Promise.all([1, 2, 3].map(async () => {
    for (let next; (next = waiting.shift());) {
      const [name, test] = next, start = Date.now(), took = () => `${Math.round((Date.now() - start) / 1000)} s`;
      try { await test(); console.log(`ok      ${name} (${took()})`); }
      catch (e) { failed++; console.log(`FAILED  ${name} (${took()}): ${e.message}`); }
    }
  }));
  console.log(failed ? `${failed} FAILED` : `all passed, ${Math.round((Date.now() - start) / 1000)} s`);
  process.exit(failed ? 1 : 0);
})();
