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
const isDark = () => { const [r, g, b, seen = 1] = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g).map(Number); return seen > 0 && r + g + b < 384; };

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
  for (const name of [a.country, a.region].filter(Boolean)) {
    const on = (settings.blocked[name] ?? 'off') !== 'off';
    items.push([on ? `Stop hiding ${name}` : `Hide everything from ${name}`, { type: 'place', name, mode: on ? 'off' : 'all' }]);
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
addEventListener('scroll', closeMenu, { passive: true });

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

function drawSave(article, p) {
  const bar = barOn(article);
  let b = article.querySelector('.excise-save');
  if (!p || p.unseen || !bar) return b?.remove();
  if (!b) {
    b = document.createElement('button');
    b.className = 'excise-save';
    b.title = b.ariaLabel = 'Save';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    path.setAttribute('d', SAVE_ICON);
    svg.append(path);
    b.append(svg);
    bar.append(b);
  }
  const sorry = e => alert(`eXcise could not save this: ${e.message}`);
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
  .excise-menu { position: fixed; box-sizing: border-box; max-height: calc(100vh - 16px); overflow: auto; z-index: 100000; display: flex; flex-direction: column; min-width: 220px; padding: 4px 0; border-radius: 12px; background: Canvas; color: CanvasText; border: 1px solid rgba(128,128,128,.35); box-shadow: 0 2px 16px rgba(0,0,0,.25); }
  .excise-menu button { all: unset; padding: 10px 16px; cursor: pointer; font: 14px system-ui, sans-serif; }
  .excise-menu button:hover, .excise-menu button:focus-visible { background: rgba(128,128,128,.2); }
  [data-excise-cut] { min-height: 0 !important; height: var(--excise-cut) !important; overflow: clip !important; }
  .excise-end { padding: 48px 16px 50vh; text-align: center; font: 15px system-ui, sans-serif; color: rgb(113,118,123); }
  .excise-end button { all: unset; margin-top: 16px; padding: 10px 20px; border: 1px solid rgb(113,118,123); border-radius: 999px; cursor: pointer; font-weight: 700; }
  .excise-end button:focus-visible { outline: 2px solid rgb(29,155,240); }
  .excise-end button:disabled { cursor: default; opacity: .6; }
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

// Cuts X's list short instead of hiding the posts after it: X would take hidden ones for an empty page and load more and more.
let countdown = 0;
const endMoved = new MutationObserver(() => redraw());   // the first post after the end moves when one above grows, as with "Show more"
const reached = new WeakMap();   // X's list -> how far down it was shown: { ids, last: the lowest post, deep: its place, atTop }
async function drawEnd() {
  if (document.hidden) return;   // a tab in the background must not use up posts; it catches up when it is looked at
  const first = here() === '/home' && settings.enabled && settings.stopAfter && allPosts().find(a => a.matches('[aria-label="Home timeline"] *, main li *'));
  const cells = first ? [...first.closest('[data-testid="cellInnerDiv"], li').parentElement.children].filter(c => c.matches('[data-testid="cellInnerDiv"], li')) : [];
  let end = document.querySelector('.excise-end');
  const cut = document.querySelector('[data-excise-cut]');
  const release = () => { endMoved.disconnect(); end?.remove(); cut?.removeAttribute('data-excise-cut'); };
  if (!cells.length) return release();
  const list = cells[0].parentElement, start = list.getBoundingClientRect().top, me = myProfile();
  const posts = [];   // neither hidden ones nor the user's own, which X adds by itself
  for (const cell of cells) {
    const article = cell.dataset.excise !== 'hide' && cell.querySelector('article[data-testid="tweet"], article:not([data-testid])'), id = article && postId(article);
    if (id && !(me && article.querySelector(`a[href^="${me}/status/${id}"]`))) posts.push({ id, cell, at: cell.getBoundingClientRect().top - start });
  }
  const r = reached.get(list) ?? { ids: new Set(), last: null, deep: -1, atTop: false };
  reached.set(list, r);
  r.deep = posts.find(p => p.id === r.last)?.at ?? r.deep;   // places change when posts above grow or come in
  if (cells[0].getBoundingClientRect().top - start < 1 && posts.length) {
    if (r.atTop && !r.ids.has(posts[0].id)) r.deep = -1;   // new posts on top were not scrolled past
    r.atTop = true;
  }
  const { stop, open, readyAt } = await ask({ type: 'portion', ids: posts.map(p => p.id), passed: posts.filter(p => p.at <= r.deep).length });
  const shown = stop ? posts.slice(0, posts.findIndex(p => p.id === stop)) : posts, lowest = shown[shown.length - 1];
  for (const p of shown) r.ids.add(p.id);
  if (lowest && lowest.at >= r.deep) { r.last = lowest.id; r.deep = lowest.at; }
  if (open) return release();
  if (stop) {
    const { cell, at } = posts[shown.length];
    list.style.setProperty('--excise-cut', `${at}px`);
    list.dataset.exciseCut = '';
    endMoved.disconnect();
    endMoved.observe(cell, { attributes: true, attributeFilter: ['style'] });
    if (end?.previousElementSibling !== list) {
      end?.remove();
      end = document.createElement('div');
      end.className = 'excise-end';
      const text = document.createElement('p'), more = document.createElement('button');
      text.textContent = 'That is all for now.';
      more.onclick = async () => { await ask({ type: 'more' }); redraw(); };
      end.append(text, more);
      list.after(end);
    }
  }
  else if (lowest && parseFloat(list.style.getPropertyValue('--excise-cut')) <= lowest.at) return release();   // what stood at the end is gone
  if (!end) return;   // the end is further down than X has drawn yet
  const seconds = Math.ceil((readyAt - Date.now()) / 1000), more = end.querySelector('button');
  const says = readyAt ? `Loading ${settings.stopAfter} more in ${Math.max(0, seconds)} s` : `Load ${settings.stopAfter} more`;
  if (more.textContent !== says) more.textContent = says;
  more.disabled = !!readyAt;
  clearTimeout(countdown);
  if (readyAt) countdown = setTimeout(() => redraw(), 500);
}

async function drawProfile() {
  const name = profileName();
  const handle = isProfile() && location.pathname.split('/')[1];
  if (!name || !handle || !settings.enabled) return name?.querySelector('.excise-label')?.remove();
  drawLabel(name, await ask({ type: 'account', handle }));
}

// No timer here: Firefox slows timers in background tabs, which left labels missing for a long time.
let busy = false, again = false, drawAll = false, lastProfile = null, lastPage = null;
async function redraw(all = false) {
  drawAll ||= all;
  again = true;
  if (busy) return;
  busy = true;
  while (again) {
    const everything = drawAll || lastPage !== here();
    lastPage = here();
    again = drawAll = false;
    try {
      cleanUp(settings);
      await drawPosts(everything);
      await drawEnd();
      const name = profileName();
      if (everything || lastProfile !== location.pathname || (name && !name.querySelector('.excise-label'))) {
        lastProfile = location.pathname;
        await drawProfile();
      }
    } catch (e) { console.error('[eXcise]', e); ask({ type: 'note', what: 'the page', detail: `${e} ${e.stack?.split('\n')[0].replace(/^.*\/(?=src\/)/, '') ?? ''}` }).catch(() => {}); }
  }
  busy = false;
}

async function start() {
  // Right after Firefox starts, the background may not be listening yet.
  while (!settings) settings = await ask({ type: 'settings' }).catch(() => new Promise(r => setTimeout(r, 500)));
  document.querySelectorAll('.excise-menu, .excise-end').forEach(e => e.remove());   // left by an earlier version, and dead
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  new MutationObserver(() => redraw()).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', () => redraw());
  browser.runtime.onMessage.addListener(async m => {
    if (m.type !== 'changed') return;
    settings = await ask({ type: 'settings' });
    redraw(true);
  });
  redraw(true);
}
start();
