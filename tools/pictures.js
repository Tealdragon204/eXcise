'use strict';
// Pictures of everything eXcise draws, against the pretend X, in one go:
//   node tools/pictures.js [name]            LibreWolf, X's rebuilt site, light and dark, wide and phone; into <home>/pictures/<name>
//   node tools/pictures.js name --all        also the old site and Firefox
//   node tools/pictures.js name --only menu  only the scenes whose name holds "menu"
//   node tools/pictures.js --compare before after      what changed between two sets
// Every set gets one sheet per look, sheet-*.png, to see all at a glance.
const fs = require('node:fs'), path = require('node:path');
const { startFirefox, tempDir, wait } = require('../tests/firefox/firefox'), { pretendX } = require('../tests/firefox/pretend-x');
const { folder, program, xStyle } = require('./home'), { compare } = require('./png'), { POSTS, HIDDEN, ABOUT, SETTINGS, known } = require('./posts');

const X = 'https://x.com/home', WIDTHS = { wide: 1280, phone: 390 };
const post = id => `[data-href$="/status/${id}"][role=article], article[data-testid=tweet]:has(a[href$="/status/${id}"])`;

let ends = 0;
// Each scene brings the browser to a state and says what to photograph: nothing for the window, or a selector.
const SCENES = {
  async feed({ home }) { await home(); },
  async 'feed-lower'({ f, home }) { await home(); await f.page(() => scrollTo(0, 2600)); await wait(400); },
  async 'label-menu'({ f, home }) { await home(); await f.click(`:is(${post('1001')}) .excise-label`); },
  async 'label-menu-media'({ f, home, to }) { await home(); await to('1007'); await f.click(`:is(${post('1007')}) .excise-label`); },
  async 'quoted-menu'({ f, home, to }) { await home(); await to('1004'); await f.click(`:is(${post('1004')}) .excise-quoted`); },
  async 'video-save'({ f, home, to }) { await home(); await to('1005'); await f.hover(`:is(${post('1005')}) .excise-video`); await wait(300); },
  async 'save-menu'({ f, home, to }) { await home(); await to('1005'); await f.click(`:is(${post('1005')}) .excise-save`); },
  async 'save-menu-many'({ f, home, to }) { await home(); await to('1007'); await f.click(`:is(${post('1007')}) .excise-save`); },
  async dimmed({ f, home, set, x }) { x.posts = [...HIDDEN, ...POSTS]; await set({ action: 'dim' }); await home(); },
  // The end of the feed: only X's own loading sign, nothing of eXcise's. Another number each time, or the portion of the last scene would go on.
  async 'end-of-feed'({ f, home, set, x }) {
    const short = POSTS.filter(p => !p.media && !p.quotes && !p.card && !p.article && (p.text ?? '').length < 90);   // the endless list has rows of 300 pixels
    x.posts = Array.from({ length: 60 }, (_, i) => ({ ...short[i % short.length], id: String(3000 + i) }));
    await set({ stopAfter: 0 }); await f.open('about:blank'); await set({ stopAfter: 10 + ends++, stopWait: 300, stopAround: 0 }); await home();
    await f.page(() => { (window.wrappedJSObject ?? window).eval('endless()'); }); await wait(600);
    for (let i = 0; i < 4; i++) { await f.page(() => scrollTo(0, 1e7)); await wait(250); }
  },
  async opened({ f, x }) { x.replies = POSTS.slice(0, 4).map((p, i) => ({ ...p, id: `90${i}` })); await f.open('https://x.com/video_maker/status/1005'); await wait(1500); },
  async 'settings-top'({ settings }) { await settings(); },
  async 'settings-all-places'({ f, settings }) { await settings(); await f.page(async () => { document.querySelector('#all-places').open = true; await new Promise(r => setTimeout(r, 200)); document.querySelectorAll('#regions details')[1].open = true; }); return '#places'; },
  async 'settings-find-place'({ settings, find }) { await settings(); await find('africa'); },
  async 'settings-find-word'({ settings, find }) { await settings(); await find('crypto'); },
  async 'settings-find-setting'({ settings, find }) { await settings(); await find('for you'); },
  async 'settings-whitelist'({ settings }) { await settings(); return '#whitelisted'; },
  async 'settings-more'({ f, settings }) { await settings(); await f.page(() => document.querySelectorAll('#more details').forEach(d => { d.open = true; })); return '#more'; },
  async start({ own }) { await own('start'); },
  async panel({ f, own, home, x }) { x.posts = [...POSTS, ...HIDDEN]; await home(); await own('panel'); await f.size(352, 640); },
  async 'settings-page'({ settings }) { await settings(); return '#page'; },
  async 'settings-activity'({ settings }) { await settings(); return '#activity'; },
};

async function takeSet({ dir, browser, site, only, style, looks = ['light', 'dark'], widths = Object.keys(WIDTHS) }) {
  const x = await pretendX({ site, style, auto: true, perWindow: 200 }), f = await startFirefox({ ...x.firefox, browser: program(browser) }), made = [];
  x.about = ABOUT;
  const feedTab = await f.tab(), settingsTab = await f.tab(feedTab);   // the settings stay in a tab of their own
  const inSettings = async job => { const tab = await f.tab(settingsTab); try { return await job(); } finally { await f.tab(tab); } };
  try {
    await inSettings(() => f.ask({ type: 'set', changes: SETTINGS }));
    await inSettings(() => f.ask(known()));
    x.posts = [...POSTS, ...HIDDEN]; await f.open(X); await wait(1500);   // so that Activity has something in it
    for (const [width, w] of Object.entries(WIDTHS)) for (const look of looks) {
      if (!widths.includes(width)) continue;
      await f.dark(look === 'dark');
      await f.open('https://x.com/nothing'); await f.page(look => { document.cookie = `night_mode=${look === 'dark' ? 2 : 0}; path=/; max-age=9999`; }, look);   // how X keeps it
      for (const [scene, prepare] of Object.entries(SCENES)) {
        if (only && !scene.includes(only)) continue;
        const name = `${site}-${width}-${look}-${scene}`;
        let inOwnTab = false;
        try {
          const how = {
            f, x,
            set: changes => inSettings(() => f.ask({ type: 'set', changes })),
            async home() { await f.open(X); await f.size(w); for (let i = 0; i < 30 && await f.page(() => !document.querySelector('.excise-save, .excise-label')); i++) await wait(100); await wait(500); },
            to: id => f.page(s => { document.querySelector(s).scrollIntoView({ block: 'center' }); return new Promise(r => setTimeout(r, 250)); }, post(id)),
            async settings() { await f.openSettings(); await f.size(w); },
            find: words => f.page(w => { const i = document.querySelector('#find'); i.value = w; i.dispatchEvent(new Event('input')); }, words),
            async own(page) { await f.openSettings(); await f.page(p => { location.href = `../${p}/index.html`; }, page).catch(() => {}); await wait(700); await f.size(w); },
          };
          const what = await prepare(how);
          await wait(250);
          await still(f);
          fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from(await f.shot(what || undefined), 'base64'));
          made.push(name);
        } catch (e) { console.log(`  no picture of ${name}: ${e.message.split('\n')[0]}`); }
        if (['dimmed', 'opened', 'end-of-feed'].includes(scene)) { x.posts = POSTS; x.replies = []; await inSettings(() => f.ask({ type: 'set', changes: { action: 'hide', stopAfter: 0 } })); }
        else x.posts = POSTS;
      }
    }
    await sheets(f, dir, made, site);
  } finally { await f.stop(); x.close(); }
  return made;
}

// Two pictures of the same thing must be the same: no blinking, no clock.
const still = f => f.page(() => {
  if (!location.protocol.startsWith('moz')) return;
  for (const e of document.querySelectorAll('dd, small')) for (const n of e.childNodes) if (n.nodeType === 3) n.data = n.data.replace(/\b\w{3} \d{1,2}, 20\d\d, \d{1,2}:\d\d.[AP]M|\d{1,2} \w{3} 20\d\d, \d\d:\d\d/g, 'Dec 23, 2026, 9:00 PM').replace(/resets \d{1,2}:\d\d.[AP]M/, 'resets 9:00 PM').replace(/^\d+ of 50/, '30 of 50');
});

// All scenes of one look on one picture.
async function sheets(f, dir, made, site) {
  await f.size(1700, 1000);
  await f.open('about:blank');
  for (const width of Object.keys(WIDTHS)) for (const look of ['light', 'dark']) {
    const mine = made.filter(n => n.startsWith(`${site}-${width}-${look}-`));
    if (!mine.length) continue;
    const pictures = mine.map(n => [n.split('-').slice(3).join('-'), fs.readFileSync(path.join(dir, `${n}.png`)).toString('base64')]);
    await f.page(async (pictures, w) => {
      document.body.innerHTML = ''; document.body.style.cssText = `margin:0; padding:12px; background:#888; display:grid; grid-template-columns:repeat(${w}, 1fr); gap:12px; font:700 16px sans-serif; align-items:start`;
      for (const [name, data] of pictures) { const b = document.createElement('div'), i = new Image(); i.style.cssText = 'width:100%; max-height:900px; object-fit:contain; object-position:top left; display:block'; b.append(name, i); document.body.append(b); i.src = 'data:image/png;base64,' + data; await i.decode(); }
    }, pictures, width === 'wide' ? 4 : 8);
    fs.writeFileSync(path.join(dir, `sheet-${site}-${width}-${look}.png`), Buffer.from(await f.shot(undefined, true), 'base64'));
  }
}

function compareSets(before, after) {
  const [a, b] = [before, after].map(n => folder('pictures', n)), out = folder('pictures', `${before}-to-${after}`), names = d => fs.readdirSync(d).filter(n => n.endsWith('.png') && !n.startsWith('sheet-')), all = new Set([...names(a), ...names(b)]);
  let same = 0;
  for (const n of [...all].sort()) {
    const [p, q] = [path.join(a, n), path.join(b, n)];
    if (!fs.existsSync(p) || !fs.existsSync(q)) { console.log(`${n}: only ${fs.existsSync(p) ? 'before' : 'after'}`); continue; }
    const c = compare(fs.readFileSync(p), fs.readFileSync(q));
    if (c.changed < 20) { same++; continue; }
    fs.writeFileSync(path.join(out, n), c.picture());
    console.log(`${n}: ${(c.share * 100).toFixed(2)} % changed${c.sameSize ? '' : ', another size'} -> ${path.join(out, n)}`);
  }
  console.log(`${same} of ${all.size} pictures are the same.`);
}

module.exports = { takeSet, compareSets, SCENES };
if (require.main === module) (async () => {
  const args = process.argv.slice(2), only = args.includes('--only') ? args.splice(args.indexOf('--only'), 2)[1] : null, all = args.includes('--all'), names = args.filter(a => !a.startsWith('--'));
  if (args.includes('--compare')) return compareSets(...names);
  const name = names[0] ?? 'now', style = await xStyle(), start = Date.now();
  let n = 0;
  for (const browser of all ? ['librewolf', 'firefox'] : ['librewolf']) {
    const dir = folder('pictures', browser === 'librewolf' ? name : `${name}-firefox`);
    n += (await Promise.all((all ? ['new', 'old'] : ['new']).map(site => takeSet({ dir, browser, site, only, style })))).flat().length;
    console.log(dir);
  }
  console.log(`${n} pictures in ${Math.round((Date.now() - start) / 1000)} s`);
  process.exit();
})();
