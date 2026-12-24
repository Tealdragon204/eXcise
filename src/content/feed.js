'use strict';

// Labels accounts with their country and dims or hides posts already on screen.
// The background decides; this only asks and draws.

const ask = msg => browser.runtime.sendMessage(msg);
let settings = null;

const isProfile = () => !/^\/(home|search|explore|notifications|messages|settings|i|compose|hashtag)(\/|$)/.test(location.pathname) && /^\/\w{1,15}(\/|$)/.test(location.pathname) && !/\/status\//.test(location.pathname);
// Not on profiles, bookmarks or lists: there the user went looking for these posts.
// The composer and the photo viewer change the address too, but lie over a page: that page counts.
let page = null;
const here = () => page && /^\/(compose|i\/flow)\/|\/(photo|video)\/\d+/.test(location.pathname) ? page : page = location.pathname;
const hidesHere = () => /^\/(home|search|hashtag\/[^/]+|\w+\/status\/\d+)(\/|$)/.test(here());
const openedPost = () => here().match(/\/status\/(\d+)/)?.[1];
// In a conversation: the opened post and those above it, which it answers. ids: the posts on the page, from the top.
const spared = (id, ids) => !!openedPost() && ids.indexOf(id) <= ids.indexOf(openedPost());

// ── Finding things on the page ────────────────────────────────────

// X is moving people from its old site to a rebuilt one, country by country. The old one marks things with data-testid,
// the new one hardly marks anything; what is used here was seen on its public pages on 2026-12-22.
const isNew = article => !article.dataset.testid;
const allPosts = () => [...document.querySelectorAll('article[data-testid="tweet"], article:not([data-testid])')].filter(a => !a.parentElement.closest('article'));   // a quoted post is an article inside another
// The address of the post, "/handle/status/id". The opened post on the new site has no mark of its own.
function postPath(article) {
  if (!isNew(article)) return article.querySelector('a[href*="/status/"] time')?.closest('a').getAttribute('href');
  return article.parentElement.closest('[data-href*="/status/"]')?.dataset.href ?? article.querySelector('a[id$="-time"][href*="/status/"]')?.getAttribute('href')
    ?? (article.getAttribute('role') !== 'none' && openedPost() ? article.querySelector(`a[href*="/status/${openedPost()}"]`)?.getAttribute('href') : undefined);
}
const postId = article => postPath(article)?.match(/\/status\/(\d+)/)?.[1];
const handleOn = article => postPath(article)?.match(/^\/(\w+)\/status\//)?.[1];
const atName = e => [...e.querySelectorAll('span[dir="ltr"]')].find(s => /^@\w+$/.test(s.textContent.trim()));
const nameOn = article => isNew(article) ? atName(article)?.closest('a')?.parentElement ?? article.querySelector('[id$="-author"]') : article.querySelector('[data-testid="User-Name"]');
// The name in the post this one quotes.
function quotedName(article) {
  // By its address: in a repost, the post itself may be an article inside another too.
  const quote = isNew(article) && [...article.querySelectorAll('article')].find(q => { const id = q.parentElement.closest('[data-href*="/status/"]')?.dataset.href.match(/\/status\/(\d+)/)?.[1]; return id && id !== postId(article); });
  return isNew(article) ? quote && atName(quote) || null : [...article.querySelectorAll('[role="link"] [data-testid="User-Name"]')].find(n => n !== nameOn(article)) ?? null;
}
// Its label goes under the line that also holds the picture and the time. The new site has several boxes around that line; it belongs in
// the first one that puts things below each other, as the margins are on one further out.
function quotedHead(article, name) {
  if (!isNew(article)) return name;
  const quote = name.closest('article'), time = quote.querySelector('[data-base-ui-tooltip-trigger]');
  const sideways = box => { const s = getComputedStyle(box); return s.display.endsWith('flex') && s.flexDirection.startsWith('row'); };
  let e = name;
  while (e.parentElement !== quote && (!e.contains(time) || sideways(e.parentElement))) e = e.parentElement;
  return e;
}
// The line with the name, the time and the "More" button. None for the opened post, whose name already has lines below it.
function headOn(article, name) {
  if (postId(article) === openedPost()) return null;
  let e = name;
  while (e && e !== article && !e.querySelector('[aria-haspopup="menu"]')) e = e.parentElement;
  return e && e !== article && !e.contains(barOn(article)) ? e : null;
}
const barOn = article => article.querySelector('[data-testid="reply"], [data-engagement-action="reply"]')?.closest('[role="group"]');
// The row a post has in X's list; hiding it leaves no line behind.
function rowOf(article) {
  const row = article.closest('[data-testid="cellInnerDiv"], li');
  return row && [...row.querySelectorAll('article')].filter(a => !a.parentElement.closest('article')).length === 1 ? row : isNew(article) ? article.parentElement : article;
}
function profileName() {
  const old = document.querySelector('[data-testid="primaryColumn"] [data-testid="UserName"]'), top = !old && isProfile() && document.querySelector('main h1')?.parentElement.parentElement;
  return old ?? (top ? atName(top)?.parentElement : null) ?? null;
}
const myProfile = () => document.querySelector('a[data-testid="AppTabBar_Profile_Link"], a[aria-label="Profile"]')?.getAttribute('href');

// ── Labels ────────────────────────────────────────────────────────

function labelText(a) {
  if (!a.known) return a.whitelisted ? 'On your whitelist' : 'Country not known yet';   // those are not asked about
  if (!a.country && !a.region) return 'No country listed';
  const flag = COUNTRY_DATA[a.country]?.flag ?? '';
  const place = settings.label === 'region' ? a.region ?? a.country
    : settings.label === 'country' || !a.region || !a.country ? a.country ?? a.region
    : `${a.country} · ${a.region}`;
  return `${flag} ${place}${a.sure ? '' : ' (unsure)'}`.trim();
}

function labelTitle(a) {
  return [
    !a.known && !a.whitelisted && 'eXcise has not asked X about this account yet',
    a.basedIn && `Based in: ${a.basedIn}`,
    a.source && `Connected via: ${a.source}`,
    a.renamed && `Changed username ${a.renamed} times`,
    a.shared && 'From the community list, not checked with X',
    a.whitelisted && 'Whitelisted',
    'Click for options',
  ].filter(Boolean).join('\n');
}

// below: the line to put it under, otherwise it goes last in `parent`. old: the label to use again.
function drawLabel(parent, a, below, old = (parent.closest('article') ?? parent).querySelector('.excise-label'), kind = 'excise-label') {
  let el = old;
  if (!el) {
    el = document.createElement('button');
    el.className = kind;
  }
  if (below ? below.nextElementSibling !== el : el.parentElement !== parent) { if (below) below.after(el); else parent.append(el); }
  el.classList.toggle('excise-line', !!below);
  const text = labelText(a);
  if (el.textContent !== text) el.textContent = text;
  el.title = labelTitle(a);
  el.classList.toggle('excise-ok', a.whitelisted);
  el.onclick = e => { e.preventDefault(); e.stopPropagation(); openMenu(el, a); };
}

// ── Click menu ────────────────────────────────────────────────────

// X's page says for itself whether it is dark. The browser's word for it is another matter: LibreWolf always says "light".
const isDark = (color = getComputedStyle(document.body).backgroundColor) => {
  const [a, b, c, seen = 1] = color.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
  // rgb() goes to 255 each. The newer ways to write a colour stay as they were written: lightness first, to 1 or 100, or three parts to 1.
  return seen > 0 && (/^ok/.test(color) ? a < .5 : /^l/.test(color) ? a < 50 : /^color/.test(color) ? a + b + c < 1.5 : a + b + c < 384);
};

let menu = null, menuFor = null;
const closeMenu = () => { menu?.remove(); menu = null; };

// items: [text, action]
function showMenu(anchor, items) {
  closeMenu();
  menuFor = anchor;
  menu = document.createElement('div');
  menu.className = 'excise-menu';
  menu.role = 'menu';
  menu.style.colorScheme = isDark() ? 'dark' : 'light';
  for (const [text, action] of items) {
    const b = document.createElement('button');
    b.textContent = text;
    b.role = 'menuitem';
    b.onclick = e => { e.stopPropagation(); closeMenu(); action(); };
    menu.append(b);
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.querySelector('button').focus();
}

function openMenu(anchor, a) {
  const items = [[a.whitelisted ? `Remove @${a.handle} from whitelist` : `Always show @${a.handle}`, { type: 'whitelist', [a.whitelisted ? 'remove' : 'add']: [a.handle] }]];
  for (const { key, name } of a.places) {
    const on = (settings.blocked[key] ?? 'off') !== 'off';
    items.push([on ? `Stop hiding ${name}` : `Hide everything from ${name}`, { type: 'place', name: key, mode: on ? 'off' : 'all' }]);
  }
  const all = a.media ?? [];
  for (const { id, kind } of all) {
    const same = all.filter(m => m.kind === kind), what = same.length > 1 ? `${kind} ${same.findIndex(m => m.id === id) + 1}` : `this ${kind}`;
    const hidden = settings.hiddenMedia.some(h => h.id === id);
    items.push([hidden ? `Stop hiding ${what}` : `Hide ${what} everywhere`, { type: 'media', ...(hidden ? { remove: id } : { add: { id, kind, handle: a.handle, post: a.id } }) }]);
  }
  showMenu(anchor, items.map(([text, msg]) => [text, () => ask(msg)]));
}
addEventListener('click', e => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
addEventListener('keydown', e => {
  if (!menu) return;
  if (e.key === 'Escape') { closeMenu(); menuFor.focus(); }
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...menu.children];
  if (!step) return;
  e.preventDefault(); e.stopImmediatePropagation();   // X scrolls the page on these, which would close the menu
  all.at((all.indexOf(document.activeElement) + step) % all.length).focus();
}, true);
addEventListener('scroll', () => { closeMenu(); sayEnd(); }, { passive: true });

// ── Right-clicking a photo ────────────────────────────────────────

// X makes its photos deaf to clicks, lays a link over them and shows a menu of its own, so that Firefox's "Copy Image" and "Save Image" are missing.
// For one right-click, eXcise undoes that. Videos keep X's menu, which has the address of the video.
let steppedAside = [], photo = null;
function photoAt(x, y) {
  const on = e => { const r = e.getBoundingClientRect(); return x >= r.left && x < r.right && y >= r.top && y < r.bottom; };
  for (const e of document.elementsFromPoint(x, y)) {
    const found = [e, ...e.querySelectorAll('img[src*="pbs.twimg.com/media/"], video')].filter(m => m.matches('img[src*="pbs.twimg.com/media/"], video') && on(m));
    if (found.length) return found.some(m => m.matches('video')) ? null : found[0];
  }
  return null;
}
function putBack() {
  for (const undo of steppedAside) undo();
  steppedAside = []; photo = null;
}
addEventListener('mousedown', e => {
  putBack();
  if (e.button !== 2 || !settings?.enabled || !(photo = photoAt(e.clientX, e.clientY))) return;
  const set = (el, value) => {
    const old = [el.style.getPropertyValue('pointer-events'), el.style.getPropertyPriority('pointer-events')];
    steppedAside.push(() => el.style.setProperty('pointer-events', ...old));
    el.style.setProperty('pointer-events', value, 'important');
  };
  const reached = () => document.elementFromPoint(e.clientX, e.clientY) === photo;
  for (let deaf; (deaf = photo.closest('[inert]')); deaf.inert = false) { const el = deaf; steppedAside.push(() => { el.inert = true; }); }
  set(photo, 'auto');
  for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
    if (reached()) return;
    if (el !== photo) set(el, 'none');
  }
  if (!reached()) putBack();
}, true);
addEventListener('contextmenu', e => {
  if (photo && e.target === photo) e.stopImmediatePropagation();   // X does not hear of it
  setTimeout(putBack);
}, true);

// ── Save button ───────────────────────────────────────────────────

const SAVE_ICON = 'M11 3h2v9.6l3.3-3.3 1.4 1.4L12 16.4l-5.7-5.7 1.4-1.4 3.3 3.3V3zM4 15h2v4h12v-4h2v6H4v-6z';

function saveIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  path.setAttribute('d', SAVE_ICON);
  svg.append(path);
  return svg;
}
const sorry = e => alert(/^Only /.test(e.message) ? e.message : `eXcise could not save this: ${e.message}`);

function drawSave(article, p) {
  const bar = barOn(article);
  let b = article.querySelector('.excise-save');
  if (!p || p.unseen || !p.canSave || !bar) return b?.remove();
  if (!b) {
    b = document.createElement('button');
    b.className = 'excise-save';
    b.title = b.ariaLabel = 'Save';
    b.append(saveIcon());
    bar.append(b);
  }
  const save = (text, n) => ask({ type: 'save', id: p.id, n, text, dark: isDark() }).catch(sorry);
  b.onclick = async e => {
    e.preventDefault();
    e.stopPropagation();
    const saves = await ask({ type: 'saves', id: p.id }).catch(sorry);
    if (!saves) return;
    if (saves.length === 1) save(saves[0], 0);
    else showMenu(b, saves.map((text, n) => [text, () => save(text, n)]));
  };
}

// On each video, wherever X plays one: in posts, quotes and its viewer. In the upper corner, as X keeps its own buttons along the bottom.
// A player and X's data for it share the name of the still.
const stillOf = video => video.poster?.match(/\/([\w-]+)(?:\.\w+)?(?:[?:].*)?$/)?.[1] ?? null;
const playerOf = video => video.closest('[data-testid="videoComponent"], [data-testid="videoPlayer"], [role="group"]') ?? video.parentElement;
let looked = new WeakMap();   // video -> { key: the name last asked about, known, time }
async function drawVideoSaves() {
  if (!settings.enabled) { looked = new WeakMap(); return document.querySelectorAll('.excise-video').forEach(b => b.remove()); }
  // One the background did not know is asked about again: X's data for it may come later. So is one that X moved to another player, without its button.
  const fresh = [...document.querySelectorAll('video')].filter(v => { const l = looked.get(v); return l?.key !== stillOf(v) || (l.known ? !playerOf(v)?.querySelector('.excise-video') : Date.now() - l.time > 3000); });
  if (!fresh.length) return;
  const known = new Set(await ask({ type: 'videos', keys: [...new Set(fresh.map(stillOf).filter(Boolean))] }));
  for (const video of fresh) {
    const key = stillOf(video), player = playerOf(video);
    if (!player) continue;   // X took it away meanwhile
    looked.set(video, { key, known: known.has(key), time: Date.now() });
    let b = player.querySelector('.excise-video');
    if (!known.has(key)) { b?.remove(); continue; }
    if (b) continue;
    b = document.createElement('button');
    b.className = 'excise-video';
    b.type = 'button';
    b.title = b.ariaLabel = 'Save this video';
    b.append(saveIcon());
    // X would take these for the video or the post: play, stop, open.
    for (const what of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick']) b.addEventListener(what, e => e.stopPropagation());
    for (const what of ['keydown', 'keyup']) b.addEventListener(what, e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ask({ type: 'saveVideo', key: stillOf(player.querySelector('video')) }).catch(sorry); });   // the one that is there now
    if (getComputedStyle(player).position === 'static') player.style.position = 'relative';
    player.append(b);
  }
}

// ── Drawing ───────────────────────────────────────────────────────

const CSS = `
  .excise-label, .excise-quoted { all: unset; align-self: flex-start; width: fit-content; margin-left: 4px; white-space: nowrap; cursor: pointer; font: 13px/1.5 system-ui, sans-serif; color: rgb(113,118,123); }
  .excise-line { margin-left: 0; }
  :is(.excise-label, .excise-quoted):is(:hover, :focus-visible) { text-decoration: underline; }
  .excise-ok { color: rgb(0,150,100); }
  .excise-save { all: unset; display: flex; flex: none; align-items: center; justify-content: center; width: 36px; height: 36px; margin: -8px 0; border-radius: 99px; cursor: pointer; }
  :is(.excise-label, .excise-quoted, .excise-save):focus-visible { outline: 2px solid rgb(29,155,240); outline-offset: 1px; }
  .excise-save svg { width: 18.75px; height: 18.75px; fill: rgb(113,118,123); }
  .excise-save:hover svg, .excise-save:focus-visible svg { fill: rgb(29,155,240); }
  .excise-video { all: unset; position: absolute; top: 8px; inset-inline-end: 8px; z-index: 5; display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 99px; background: rgba(15,20,25,.65); cursor: pointer; opacity: 0; transition: opacity .15s; }
  .excise-video svg { width: 20px; height: 20px; fill: #fff; }
  .excise-video:hover { background: rgba(39,44,48,.9); }
  :hover > .excise-video, .excise-video:focus-visible { opacity: 1; }
  .excise-video:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
  @media (hover: none) { .excise-video { opacity: 1; } }
  .excise-menu { position: fixed; box-sizing: border-box; max-height: calc(100vh - 16px); overflow: auto; z-index: 100000; display: flex; flex-direction: column; min-width: 220px; padding: 4px 0; border-radius: 12px; background: Canvas; color: CanvasText; border: 1px solid rgba(128,128,128,.35); box-shadow: 0 2px 16px rgba(0,0,0,.25); }
  .excise-menu button { all: unset; padding: 10px 16px; cursor: pointer; font: 14px system-ui, sans-serif; }
  .excise-menu button:hover, .excise-menu button:focus-visible { background: rgba(128,128,128,.2); }
  [data-excise="hide"]:not(li[data-index]) { display: none !important; }
  /* X's new list takes rows without a height for not measured yet, and would leave a gap. */
  li[data-index][data-excise="hide"] { height: 1px !important; overflow: hidden !important; }
  li[data-index][data-excise="hide"] > * { display: none !important; }
  [data-excise="dim"] { opacity: .2 !important; }
  [data-excise="dim"]:hover { opacity: .6 !important; }
`;

function mark(article, verdict) {
  const cell = rowOf(article);
  if (verdict === 'show') cell.removeAttribute('data-excise');
  else if (cell.dataset.excise !== verdict) cell.dataset.excise = verdict;
}

const drawn = new WeakMap();   // article -> post id last drawn, and whether its quote was there; X reuses articles for other posts
const drawnAs = (article, id) => id + (quotedName(article) ? ' with quote' : '');

async function drawPosts(all) {
  const todo = new Map(), ids = [], handles = {};
  for (const article of allPosts()) {
    const id = postId(article);
    ids.push(id);
    if (id && (all || drawn.get(article) !== drawnAs(article, id) || !article.querySelector('.excise-label'))) { todo.set(article, id); handles[id] = handleOn(article); }
  }
  if (!todo.size) return;
  const info = new Map((await ask({ type: 'posts', ids: [...new Set(todo.values())], handles })).map(p => [p.id, p]));
  for (const [article, id] of todo) {
    if (postId(article) !== id) continue;   // changed while we were asking
    drawn.set(article, drawnAs(article, id));
    const p = info.get(id);
    [...article.querySelectorAll('.excise-label')].slice(1).forEach(l => l.remove());
    const name = nameOn(article), quoted = p?.quoted && settings.enabled && quotedName(article), old = article.querySelector('.excise-quoted');
    if (quoted) drawLabel(quoted, p.quoted, quotedHead(article, quoted), old, 'excise-quoted'); else old?.remove();
    if (!p || !settings.enabled) { mark(article, 'show'); article.querySelector('.excise-label')?.remove(); drawSave(article, null); continue; }
    mark(article, !hidesHere() || spared(id, ids) || !p.inFeed ? 'show' : p.verdict);
    const head = name && headOn(article, name);
    if (name) drawLabel(name, p, head);
    drawSave(article, p);
  }
}

// ── End of the feed ───────────────────────────────────────────────

// The background lets X load more only slowly after a number of posts (portions.js), and starts the clock once the reader is there.
// X draws posts well below the screen; so if the lowest one ends on it, there is nothing further down but X's loading sign.
let saidEnd = false;
function sayEnd(again = false) {
  if (here() !== '/home' || !settings?.enabled || !settings.stopAfter) return;
  const rest = document.documentElement.scrollHeight - scrollY - innerHeight;
  const is = rest < innerHeight && Math.max(0, ...allPosts().map(a => rowOf(a).getBoundingClientRect().bottom)) <= innerHeight + 60;
  if (is === saidEnd && !(is && again)) return;
  saidEnd = is;
  ask({ type: 'atEnd', is }).catch(() => {});
}

async function drawProfile() {
  const name = profileName();
  const handle = isProfile() && location.pathname.split('/')[1];
  if (!name || !handle || !settings.enabled) return name?.querySelector('.excise-label')?.remove();
  drawLabel(name, await ask({ type: 'account', handle }));
}

// No timer here: Firefox slows timers in background tabs, which left labels missing for a long time.
let drawing = null, again = false, drawAll = false, lastProfile = null, lastPage = null;
// Resolves once all is drawn, also what was asked for meanwhile.
function redraw(all = false) {
  drawAll ||= all;
  again = true;
  return drawing ??= draw();
}
async function draw() {
  while (again) {
    const everything = drawAll || lastPage !== here();
    lastPage = here();
    again = drawAll = false;
    try {
      if (everything) document.documentElement.dataset.excisePatient = settings.enabled && settings.stopAfter ? 'yes' : 'no';   // for patient.js
      cleanUp(settings);
      await drawPosts(everything);
      await drawVideoSaves();
      sayEnd(true);
      const name = profileName();
      if (everything || lastProfile !== location.pathname || (name && !name.querySelector('.excise-label'))) {
        lastProfile = location.pathname;
        await drawProfile();
      }
    } catch (e) { console.error('[eXcise]', e); ask({ type: 'note', what: 'the page', detail: `${e} ${e.stack?.split('\n')[0].replace(/^.*\/(?=src\/)/, '') ?? ''}` }).catch(() => {}); }
  }
  drawing = null;
}

// Resolves once the page is as the settings are now.
async function update() {
  settings = await ask({ type: 'settings' });
  await redraw(true);
}

async function start() {
  // Right after Firefox starts, the background may not be listening yet.
  while (!settings) settings = await ask({ type: 'settings' }).catch(() => new Promise(r => setTimeout(r, 500)));
  document.querySelectorAll('.excise-menu, .excise-end').forEach(e => e.remove());   // left by an earlier version, and dead
  document.querySelectorAll('[data-excise-cut]').forEach(e => e.removeAttribute('data-excise-cut'));   // until 2.7.2 the feed was cut off at its end
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  new MutationObserver(() => redraw()).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', () => redraw());
  document.addEventListener('loadedmetadata', () => redraw(), true);   // X put another video into the same player
  browser.runtime.onMessage.addListener(m => { if (m.type === 'changed') update(); });   // not async, or its empty answer would come before those of others
  redraw(true);
}
start();
