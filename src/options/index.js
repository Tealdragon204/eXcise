'use strict';

let settings;

function saveFile(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  el('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
const save = async changes => { settings = await ask({ type: 'set', changes }); };
const lines = text => text.split('\n').map(l => l.trim()).filter(Boolean);

// ── Places ────────────────────────────────────────────────────────

const REGION_LIST = [...REGIONS], countriesOf = region => Object.keys(COUNTRY_DATA).filter(c => COUNTRY_DATA[c].region === region);
// Everything there is to choose, each wide area before what lies in it.
const inRegion = region => [region, ...(WIDE[wideKey(region)] ? [wideKey(region)] : []), ...countriesOf(region)];
const PLACE_GROUPS = [...Object.entries(AREAS).map(([area, regions]) => [area, regions]), ['', REGION_LIST.filter(r => !Object.values(AREAS).flat().includes(r))]];
const ALL_PLACES = PLACE_GROUPS.flatMap(([area, regions]) => [...(area ? [area] : []), ...regions.flatMap(inRegion)]);
const MORE_NAMES = { 'United States': 'USA America', 'United Kingdom': 'UK Britain England Scotland Wales', Netherlands: 'Holland', 'United Arab Emirates': 'UAE Emirates Dubai', Myanmar: 'Burma', 'Middle East': 'Near East', 'Western Europe': 'EU', 'Eastern Europe': 'EU' };
const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const NAMES = new Map(ALL_PLACES.map(p => [p, plain([placeName(p), MORE_NAMES[p], ...(WIDE[p] ?? []), ...Object.keys(ALIASES).filter(a => ALIASES[a] === p)].join(' '))]));

// Which accounts a wide area means, and what becomes of them as long as nothing is chosen.
const noneChosen = key => AREAS[key]?.length ? `shown until every region of ${key} is hidden.` : AREAS[key] ? 'always shown.' : `goes with ${key.replace(NO_COUNTRY, '')}, but stays if you show one of its countries.`;
const wideNote = key => `X says only ${WIDE[key].map(n => `“${n}”`).join(' or ')}.${settings.blocked[key] ? '' : ` If you choose nothing: ${noneChosen(key)}`}`;
// A country to keep out of a hidden region.
function exceptFor(region) {
  const others = countriesOf(region).filter(c => settings.blocked[c] !== 'off').sort((a, b) => a.localeCompare(b));
  return el('select', { className: 'except', ariaLabel: `Show a country of ${region} all the same`, onchange: async e => placeSaved(await ask({ type: 'place', name: e.target.value, mode: 'off' }), region) },
    ...options([['', 'Except…'], ...others.map(c => [c, titled(c)])], ''));
}
function placeRow(key) {
  const row = el('div', { className: 'place' }, el('span', {}, titled(key), ...(WIDE[key] ? [el('small', { textContent: wideNote(key) })] : [])), ...(REGIONS.has(key) && isStrict(settings.blocked[key]) ? [exceptFor(key)] : []), placeControl(key, settings, placeSaved));
  row.dataset.place = key;
  return row;
}
function placeSaved(now, key) {
  settings = now;
  const list = document.activeElement?.closest('#chosen, #found, #regions')?.id ?? 'chosen';
  drawPlaces();
  const row = [...document.querySelectorAll('.place, summary')].filter(r => r.dataset.place === key);   // the keyboard stays where it was
  (row.find(r => r.closest('#' + list)) ?? row[0])?.querySelector(':is(select, button):not(.except)')?.focus();
}
// Hiding most of Africa leaves the accounts that say only "Africa". Nobody would look for that, so it is offered.
const halfHidden = key => !settings.blocked[key] && !unchosen(key, settings) && (AREAS[key] ?? [key.replace(NO_COUNTRY, '')]).some(r => isStrict(settings.blocked[r]));

function drawPlaces() {
  const chosen = ALL_PLACES.filter(p => settings.blocked[p]), left = Object.keys(WIDE).filter(halfHidden);
  $('chosen').replaceChildren(...(chosen.length ? chosen.map(placeRow) : [el('p', { textContent: 'No place is hidden.' })]),
    ...(left.length ? [el('p', { id: 'left', textContent: 'For some accounts X names no country, only a wide area. They still show. Hiding them leaves every country as it is:' }), ...left.map(key => {
      const row = placeRow(key);
      row.querySelector('small').remove();
      return row;
    })] : []));
  const open = new Set([...document.querySelectorAll('#regions details[open]')].map(d => d.firstChild.dataset.place));
  $('regions').replaceChildren(...!$('all-places').open ? [] : PLACE_GROUPS.flatMap(([area, regions]) => [...(area ? [placeRow(area)] : []), ...regions.map(region => {
    const summary = el('summary', {}, el('span', { textContent: region }), placeControl(region, settings, placeSaved));
    summary.dataset.place = region;
    return el('details', { open: open.has(region) }, summary, ...inRegion(region).slice(1).map(placeRow));
  })]));
  if (query().length) drawFoundPlaces();
}

// ── The search ────────────────────────────────────────────────────

// One field for everything. What does not match goes away for the moment; what is left works right there.
const PLACES_MAX = 12, ITEMS = 'section .check, section .wide, section form, section li, section details, section .check-row, #add-topic';
const FILLERS = /^(hide|show|block|mute|from|posts?|accounts?|people|all|everything|in|of|the)$/;   // "hide turkey" is about Turkey
const query = () => plain($('find').value).trim().split(/\s+/).filter(Boolean);
// Words count from their beginning: "ran" is not about France.
const holds = (text, words) => words.every(w => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(text));
const textOf = e => plain([e.dataset.find, e.parentElement.dataset.find, e.closest('section').querySelector('h2').textContent, e.textContent, ...[...e.querySelectorAll('input:not([type=checkbox]), textarea')].map(i => i.value)].join(' '));
let wasOpen = null;   // which parts were open before the search

function drawFoundPlaces() {
  const words = query().filter(w => !FILLERS.test(w)), found = words.length ? ALL_PLACES.filter(p => holds(NAMES.get(p), words)) : [], first = found.filter(p => NAMES.get(p).startsWith(words[0]));
  $('found').replaceChildren(...[...new Set([...first, ...found])].slice(0, PLACES_MAX).map(placeRow));
  return found;
}
function search() {
  const typed = $('find').value.trim(), on = query().length > 0;
  document.body.classList.toggle('searching', on);
  if (on) wasOpen ??= new Set([...document.querySelectorAll('main details[open]')]);
  $('found').hidden = !on;
  const items = [...document.querySelectorAll(ITEMS)].filter(e => !e.closest('#all-places')), hits = new Set();
  // Several words: best side by side, as in "for you".
  const words = [[plain(typed)], query()].find(w => on && items.some(e => holds(textOf(e), w))) ?? query();
  for (const e of items) if (on && holds(textOf(e), words)) hits.add(e);
  for (const e of items) {
    // Inside a part that opens: only what matches, or all of it if it was found by its title.
    const part = e.parentElement.closest('details'), named = hits.has(part) && !items.some(i => part !== i && part.contains(i) && hits.has(i));
    e.classList.toggle('miss', on && !hits.has(e) && !named);
    if (e.matches('details')) e.open = on ? hits.has(e) && [...e.querySelectorAll('li, .check, .wide')].length < 30 : !!wasOpen?.has(e);
  }
  if (!on) wasOpen = null;
  const found = on ? drawFoundPlaces() : [];
  for (const s of document.querySelectorAll('section')) s.classList.toggle('miss', on && ![...hits].some(h => s.contains(h)) && !(s.id === 'places' && found.length));
  $('acted-title').classList.toggle('miss', on && ![...hits].some(h => $('acted').contains(h)));
  const nothing = on && !hits.size && !found.length, more = found.length - PLACES_MAX;
  $('search-result').hidden = !nothing && !(more > 0);
  $('search-result').textContent = nothing ? `No setting, place, word or account like “${typed}”.` : more > 0 ? `${more} more places. Type a little more.` : '';
  // What was typed may be a word to hide or an account to show, which nothing here can match yet.
  const handle = typed.match(/^@?(\w{2,15})$/)?.[1], already = settings.topics.some(t => t.words.some(w => w.toLowerCase() === typed.toLowerCase()));
  $('offer').hidden = typed.length < 2 || (found.length > 0 && !typed.startsWith('@'));
  $('offer').replaceChildren(
    ...(already || typed.startsWith('@') ? [] : [el('button', { textContent: `Hide posts with “${typed}”`, onclick: async () => { await addWord(typed); search(); } })]),
    ...(handle && (nothing || typed.startsWith('@')) && !settings.whitelist.includes(handle.toLowerCase()) ? [el('button', { textContent: `Always show @${handle}`, onclick: async () => { settings = await ask({ type: 'whitelist', add: [handle] }); drawWhitelist(); search(); } })] : []));
  $('offer').hidden ||= !$('offer').childElementCount;
}
function endSearch() { if ($('find').value) { $('find').value = ''; search(); } }

// ── Whitelist ─────────────────────────────────────────────────────

function drawWhitelist() {
  const items = settings.whitelist.toSorted().map(h => el('li', {}, el('div', {}, profile(h)),
    el('button', { textContent: 'Remove', ariaLabel: `Remove @${h}`, onclick: async () => { settings = await ask({ type: 'whitelist', remove: [h] }); drawWhitelist(); } })));
  $('whitelist').replaceChildren(...(items.length ? items : [el('li', { textContent: 'Nobody yet.' })]));
}
async function addToWhitelist(e) {
  e.preventDefault();
  // One or several: "name", "@name" or the address of a profile.
  const typed = $('whitelist-name').value.split(/[\s,]+/).filter(Boolean), names = typed.map(t => t.match(/^(?:https?:\/\/)?(?:(?:www\.|mobile\.)?(?:x|twitter)\.com\/)?@?(\w{1,15})(?:[/?].*)?$/i)?.[1]);
  const wrong = typed.filter((_, i) => !names[i]), add = names.filter(Boolean);
  if (add.length) settings = await ask({ type: 'whitelist', add });
  $('whitelist-name').value = wrong.join(' ');
  $('whitelist-result').textContent = wrong.length ? `Not an X name: ${wrong.join(', ')}` : add.length ? `Added ${add.map(h => '@' + h).join(', ')}.` : '';
  drawWhitelist();
}

// ── Topics ────────────────────────────────────────────────────────

// Single words need no topic of the user's own making.
const MY_WORDS = 'My words';
async function addWord(word) {
  const { topics } = settings, mine = topics.find(t => t.name === MY_WORDS && t.scope === 'everyone');
  await save({ topics: mine ? topics.map(t => t === mine ? { ...t, words: [...new Set([...t.words, word])] } : t) : [{ name: MY_WORDS, scope: 'everyone', words: [word] }, ...topics] });
  drawTopics();
}

function drawTopics() {
  const change = (i, part) => save({ topics: settings.topics.map((t, n) => n === i ? { ...t, ...part } : t) });
  const open = new Set([...document.querySelectorAll('#topic-list details')].flatMap((d, i) => d.open ? [i] : []));
  $('topic-list').replaceChildren(...settings.topics.map((t, i) => {
    const bad = t.words.filter(w => { const m = w.match(/^\/(.+)\/$/); return m && !usablePattern(m[1]); });
    return el('details', { className: 'topic', open: open.has(i) || t.name === 'New topic' }, el('summary', {}, el('span', { textContent: t.name }), el('small', { textContent: `${t.words.length} ${t.words.length === 1 ? 'word' : 'words'}, ${t.scope === 'everyone' ? 'from everyone' : 'from places set to “Hide only my topics”'}` })),
      el('div', { className: 'row' },
        el('label', {}, 'Name ', el('input', { value: t.name, onchange: e => change(i, { name: e.target.value }) })),
        el('label', {}, 'Hide from ', el('select', { onchange: e => change(i, { scope: e.target.value }) },
          ...options([['blocked', 'places set to “Hide only my topics”'], ['everyone', 'everyone I don’t follow']], t.scope))),
        el('button', { textContent: 'Delete', onclick: async () => {
          if (!confirm(`Delete the topic "${t.name}" and its ${t.words.length} words?`)) return;
          await save({ topics: settings.topics.filter((_, n) => n !== i) });
          drawTopics();
        } })),
      el('textarea', { rows: 6, spellcheck: false, ariaLabel: `Words for ${t.name}`, value: t.words.join('\n'),
        onchange: async e => { await change(i, { words: lines(e.target.value) }); drawTopics(); } }),
      ...(bad.length ? [el('small', { textContent: `Skipped, not valid or far too slow: ${bad.join(', ')}` })] : []));
  }));
}

function drawMedia() {
  const items = settings.hiddenMedia.map(m => el('li', {},
    el('div', {}, `A ${m.kind} posted by `, profile(m.handle), el('small', { textContent: when(m.time) })),
    el('a', { href: `https://x.com/i/status/${encodeURIComponent(m.post)}`, target: '_blank', rel: 'noreferrer', textContent: 'Open' }),
    el('button', { textContent: 'Show again', onclick: async () => { settings = await ask({ type: 'media', remove: m.id }); drawMedia(); } })));
  $('hidden-media').replaceChildren(...(items.length ? items : [el('li', { textContent: 'Nothing yet.' })]));
}

// ── X page ────────────────────────────────────────────────────────

const CLEANUP = {
  'No news, no “Who to follow”, no offers for Premium': ['hideWhatsHappening', 'hideWhoToFollow', 'hidePremiumUpsell'],
  'No “For you” tab, no “Explore”': ['hideForYouTab', 'hideExploreButton'],
  'No numbers of likes, replies or notifications': ['hideEngagementCounts', 'hideNotificationBadge'],
  'Only reading: no posting, liking, replying': ['hideComposeArea', 'disableLikes', 'disableRetweets', 'disableComments', 'disableBookmarks'],
};

const EACH = {
  hideWhatsHappening: 'Hide “What’s happening” and news', hideWhoToFollow: 'Hide “Who to follow”', hidePremiumUpsell: 'Hide ads for Premium',
  hideForYouTab: 'Hide the “For you” tab', hideExploreButton: 'Hide “Explore”', hideComposeArea: 'Hide the box for a new post',
  hideEngagementCounts: 'Hide the numbers of likes and replies', hideNotificationBadge: 'Hide the number of notifications',
  disableLikes: 'Switch off liking', disableRetweets: 'Switch off reposting', disableComments: 'Switch off replying', disableBookmarks: 'Switch off bookmarks',
};

function drawCleanup() {
  const change = async part => { await save({ cleanup: { ...settings.cleanup, ...part } }); drawCleanup(); };
  $('cleanup-each').replaceChildren(...Object.entries(EACH).map(([key, text]) => {
    const box = el('input', { type: 'checkbox', checked: !!settings.cleanup[key], onchange: async e => { await change({ [key]: e.target.checked }); document.querySelector(`[data-key=${key}]`).focus(); } });
    box.dataset.key = key;
    return el('label', { className: 'check' }, box, text);
  }));
  $('cleanup').replaceChildren(...Object.entries(CLEANUP).map(([text, keys], n) => {
    const on = keys.filter(k => settings.cleanup[k]).length;
    return el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: on === keys.length, indeterminate: on > 0 && on < keys.length,
      onchange: async e => { await change(Object.fromEntries(keys.map(k => [k, e.target.checked]))); document.querySelectorAll('#cleanup input')[n].focus(); } }), text);
  }));
}

// ── Status and activity ───────────────────────────────────────────

const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const profile = h => el('a', { href: `https://x.com/${encodeURIComponent(h)}`, target: '_blank', rel: 'noreferrer', textContent: '@' + h });
const DONE = { mute: 'Muted', block: 'Blocked' };
let lastActivity = '';

// X allows 200 lookups an hour.
const wait = hours => hours < 1 ? `about ${Math.max(1, Math.ceil(hours * 60))} min` : `about ${Math.round(hours)} h`;

// Saves what eXcise knows about a hidden post, for whoever repairs it, and asks for a sentence that goes into the same file.
const notRight = id => el('button', { textContent: 'Report', title: 'Saves a file about this post on this computer, so that the mistake can be repaired', onclick: async e => {
  const button = e.target, name = await ask({ type: 'wrong', id }), said = el('input', { placeholder: 'Saved. What is wrong?', ariaLabel: 'What is wrong?', maxLength: 1000 });
  let timer = 0;
  said.oninput = () => { clearTimeout(timer); timer = setTimeout(() => ask({ type: 'said', name, said: said.value }), 600); };
  button.replaceWith(said); said.focus();
} });

async function drawStatus() {
  const s = await ask({ type: 'status' });
  const left = s.lookups.remaining === null || s.lookups.reset < Date.now() ? 50 : s.lookups.remaining;
  const facts = {
    'Accounts known': s.accounts, 'Waiting for a country': s.lookups.waiting + (s.lookups.waiting ? `, done in ${wait(Math.max(s.lookups.waiting / 200, s.actions.queue.length / 400))} while Firefox stays open. X can be closed.` : ''),
    'Lookups left': `${left} of 50${left < 50 ? `, resets ${new Date(s.lookups.reset).toLocaleTimeString([], { timeStyle: 'short' })}` : ''}`,
    'Waiting to mute or block': s.actions.queue.length,
  };
  $('status').replaceChildren(...Object.entries(facts).map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));

  const problem = s.lookups.broken ? 'Country lookups stopped working. Open any account’s "About this account" page on X to fix it.'
    : s.actions.paused ? 'X refused several mutes or blocks, so eXcise waits up to an hour before it goes on. Check that you are logged in to X. ' : '';
  if ($('problem').dataset.text !== problem) {
    $('problem').dataset.text = problem;
    $('problem').hidden = !problem;
    $('problem').replaceChildren(problem, ...(s.actions.paused && !s.lookups.broken ? [el('button', { textContent: 'Go on now', onclick: async () => { await ask({ type: 'resume' }); drawStatus(); } })] : []));
  }

  const fingerprint = JSON.stringify([s.actions, s.activity.length, s.activity[0]]);
  // Scrolling and focus are left alone when nothing changed, and what somebody is choosing or writing just now is not drawn anew under their hands.
  if (fingerprint === lastActivity || document.activeElement?.matches('#found *, #hidden-posts input')) return;
  lastActivity = fingerprint;

  const undoing = new Set(s.actions.queue.filter(e => e.undo).map(e => e.handle));
  const undo = h => el('button', { textContent: undoing.has(h) ? 'Undoing…' : 'Undo', disabled: undoing.has(h), title: 'Undo on X and always show this account',
    onclick: async () => { await ask({ type: 'undo', handle: h }); await refresh(); drawStatus(); } });
  const acted = s.actions.log.toSorted((a, b) => b.time - a.time).map(e => el('li', {},
    el('div', {}, profile(e.handle), el('small', { textContent: `${e.status === 'failed' ? `Could not ${e.action}` : e.status === 'undone' ? 'Undone' : DONE[e.action]} · ${e.country ?? ''} · ${when(e.time)}` })),
    ...(e.status === 'done' ? [undo(e.handle)] : [])));
  $('acted').replaceChildren(...(acted.length ? acted : [el('li', { textContent: 'Nobody yet. Each will have a button to undo it.' })]));

  const hidden = s.activity.map(a => el('li', {}, el('div', {}, profile(a.handle), ' ' + a.text,
    el('small', { textContent: `${a.verdict === 'dim' ? 'Dimmed until checked' : 'Hidden'}: ${a.reason}${a.country && !a.reason.includes(a.country) ? ` · ${a.country}` : ''} · ${when(a.time)}` })),
    el('a', { href: `https://x.com/i/status/${encodeURIComponent(a.id)}`, target: '_blank', rel: 'noreferrer', textContent: 'Open' }), notRight(a.id)));
  $('hidden-posts').replaceChildren(...(hidden.length ? hidden : [el('li', { textContent: 'Nothing yet.' })]));
  if (query().length) search();
}

function drawSettings() {
  for (const id of ['enabled', 'hideRagebait', 'hideSensitive', 'community']) $(id).checked = settings[id];
  drawChoices();
  drawPlaces(); drawWhitelist(); drawTopics(); drawMedia(); drawCleanup();
  if (query().length) search();
}
function drawChoices() {
  for (const id of ['action', 'label', 'stopAfter', 'stopWait', 'stopAround']) $(id).value = settings[id];
  $('wait-row').hidden = !settings.stopAfter;   // nothing to wait for
}

// Picks up changes made on X since this tab was last used.
async function refresh() {
  const now = await ask({ type: 'settings' });
  if (JSON.stringify(now) === JSON.stringify(settings)) return;
  settings = now;
  drawSettings();
}

(async () => {
  settings = await ask({ type: 'settings' });
  for (const id of ['enabled', 'hideRagebait', 'hideSensitive']) $(id).onchange = e => save({ [id]: e.target.checked });
  $('community').onchange = async e => { e.target.checked = await useCommunity(e.target.checked); settings = await ask({ type: 'settings' }); };
  for (const id of ['action', 'label']) $(id).onchange = e => save({ [id]: e.target.value });
  // The wait is a middle and how far it may be off, so never more than the middle itself.
  const number = id => Math.min(600, Math.max(Number($(id).min), Math.round($(id).valueAsNumber))) || settings[id];
  for (const id of ['stopAfter', 'stopWait', 'stopAround']) $(id).onchange = async () => {
    const stopWait = number('stopWait'), around = $('stopAround').value === '0' ? 0 : number('stopAround');
    await save({ stopAfter: Number($('stopAfter').value), stopWait, stopAround: Math.min(around, stopWait) });
    drawChoices();
  };
  $('whitelist-add').onsubmit = addToWhitelist;
  $('save-accounts').onclick = async () => {
    const accounts = await ask({ type: 'exportAccounts' });
    saveFile('excise-accounts.json', { accounts });
    $('accounts-result').textContent = `Saved ${Object.keys(accounts).length} accounts.`;
  };
  $('save-report').onclick = async () => {
    const report = await ask({ type: 'report' });
    saveFile(`excise-report-${report.made.slice(0, 16).replace(/\W/g, '-')}.json`, report);
    $('report-result').textContent = `Saved, eXcise ${report.version}.`;
  };
  $('load-accounts').onchange = async e => {
    try {
      const { accounts } = JSON.parse(await e.target.files[0].text());
      $('accounts-result').textContent = `Learned ${await ask({ type: 'importAccounts', accounts })} new account(s).`;
    } catch { $('accounts-result').textContent = 'eXcise could not read that file.'; }
    e.target.value = '';   // so that the same file can be chosen again
    drawStatus();
  };
  $('find').oninput = search;
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('find').value && !e.target.closest('select')) {   // there it closes the list
      e.preventDefault(); endSearch(); $('find').focus(); }
    if (e.key === '/' && !e.target.closest('input, textarea, select')) { e.preventDefault(); $('find').focus(); }
  });
  document.querySelector('nav').onclick = endSearch;   // before the page goes there
  $('all-places').ontoggle = drawPlaces;
  $('add-word').onsubmit = async e => {
    e.preventDefault();
    const word = $('word').value.trim();
    if (!word) return;
    await addWord(word);
    $('word').value = '';
    $('word-result').textContent = `Posts with “${word}” as a whole word are hidden, in big or small letters.`;
  };
  $('add-topic').onclick = async () => { await save({ topics: [...settings.topics, { name: 'New topic', scope: 'blocked', words: [] }] }); drawTopics(); };
  drawSettings();
  if (matchMedia('(hover: hover)').matches && !location.hash) $('find').focus();   // on a phone the keyboard would cover half the page
  addEventListener('focus', refresh);
  await drawStatus();
  setInterval(drawStatus, 3000);
})();
