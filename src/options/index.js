'use strict';

const ask = msg => browser.runtime.sendMessage(msg);
const $ = id => document.getElementById(id);
let settings;

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
function saveFile(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  el('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
const save = async changes => { settings = await ask({ type: 'set', changes }); };
const lines = text => text.split('\n').map(l => l.trim()).filter(Boolean);
const options = (pairs, value) => pairs.map(([v, text]) => el('option', { value: v, textContent: text, selected: v === value }));

// ── Places ────────────────────────────────────────────────────────

const MODES = [['off', 'Show'], ['topics', 'Hide my topics'], ['all', 'Hide everything'], ['mute', 'Hide and mute'], ['block', 'Hide and block']];

function placeSelect(name, inherits) {   // inherits: what an unset choice means, or false
  const value = settings.blocked[name] ?? (inherits ? '' : 'off');
  const s = el('select', { ariaLabel: name }, ...options(inherits ? [['', inherits], ...MODES] : MODES, value));
  const paint = () => s.classList.toggle('set', !['', 'off'].includes(s.value));
  paint();
  s.onclick = e => e.stopPropagation();
  s.onchange = async () => {
    paint();
    settings = await ask({ type: 'place', name, mode: s.value === '' || (!inherits && s.value === 'off') ? null : s.value });
  };
  return s;
}

function drawPlaces() {
  const find = $('find').value.trim().toLowerCase();
  const regions = Map.groupBy(Object.entries(COUNTRY_DATA), ([, d]) => d.region);
  const open = new Set([...document.querySelectorAll('#regions details[open]')].map(d => d.dataset.region));
  $('regions').replaceChildren(...[...regions].flatMap(([region, countries]) => {
    const wholeRegion = region.toLowerCase().includes(find);
    const list = countries.filter(([c]) => wholeRegion || c.toLowerCase().includes(find));
    if (!list.length) return [];
    const d = el('details', { open: find ? !wholeRegion : open.has(region) || countries.some(([c]) => settings.blocked[c]) },
      el('summary', {}, el('span', { textContent: region }), placeSelect(region, false)),
      ...list.map(([c, { flag }]) => el('label', { className: 'place' }, el('span', { textContent: `${flag} ${c}` }), placeSelect(c, 'Same as region'))));
    d.dataset.region = region;
    return [d];
  }));
  const areas = Object.entries(AREAS).filter(([a]) => a.toLowerCase().includes(find));
  $('broad').hidden = !areas.length;
  $('not-found').textContent = areas.length || $('regions').children.length ? '' : 'No place with that name.';
  $('areas').replaceChildren(...areas.map(([a, regions]) =>
    el('label', { className: 'place', title: regions.join(', ') }, el('span', { textContent: a }), placeSelect(a, 'If all its regions are hidden'))));
}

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

function drawTopics() {
  const change = (i, part) => save({ topics: settings.topics.map((t, n) => n === i ? { ...t, ...part } : t) });
  $('topic-list').replaceChildren(...settings.topics.map((t, i) => {
    const bad = t.words.filter(w => { const m = w.match(/^\/(.+)\/$/); return m && !usablePattern(m[1]); });
    return el('div', { className: 'topic' },
      el('div', { className: 'row' },
        el('label', {}, 'Name ', el('input', { value: t.name, onchange: e => change(i, { name: e.target.value }) })),
        el('label', {}, 'Hide from ', el('select', { onchange: e => change(i, { scope: e.target.value }) },
          ...options([['blocked', 'blocked places only'], ['everyone', 'everyone I don’t follow']], t.scope))),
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
  hideWhatsHappening: 'Hide news, trends and sports', hideWhoToFollow: 'Hide Who to follow', hidePremiumUpsell: 'Hide Premium ads',
  hideForYouTab: 'Hide For You and open Following instead', hideExploreButton: 'Hide Explore', hideComposeArea: 'Hide the post button and post box',
  hideNotificationBadge: 'Hide the notification count', hideEngagementCounts: 'Hide like, repost and reply counts',
  disableLikes: 'Turn off the like button', disableRetweets: 'Turn off the repost button', disableComments: 'Turn off the reply button',
  disableBookmarks: 'Turn off the bookmark button',
};

function drawCleanup() {
  $('cleanup').replaceChildren(...Object.entries(CLEANUP).map(([k, text]) => el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: !!settings.cleanup[k], onchange: e => save({ cleanup: { ...settings.cleanup, [k]: e.target.checked } }) }), ' ' + text)));
}

// ── Status and activity ───────────────────────────────────────────

const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const profile = h => el('a', { href: `https://x.com/${encodeURIComponent(h)}`, target: '_blank', rel: 'noreferrer', textContent: '@' + h });
const DONE = { mute: 'Muted', block: 'Blocked' };
let lastActivity = '';

// X allows 200 lookups an hour.
const wait = hours => hours < 1 ? `about ${Math.max(1, Math.ceil(hours * 60))} min` : `about ${Math.round(hours)} h`;

// Saves what eXcise knows about a hidden post, for whoever repairs it, and asks for a sentence that goes into the same file.
const notRight = id => el('button', { textContent: 'Not right', title: 'Saves a file about this post on this computer, so that the mistake can be repaired', onclick: async e => {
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
  if (fingerprint === lastActivity) return;   // leave scrolling and focus alone when nothing changed
  lastActivity = fingerprint;

  const undoing = new Set(s.actions.queue.filter(e => e.undo).map(e => e.handle));
  const undo = h => el('button', { textContent: undoing.has(h) ? 'Undoing…' : 'Undo', disabled: undoing.has(h), title: 'Undo on X and always show this account',
    onclick: async () => { await ask({ type: 'undo', handle: h }); await refresh(); drawStatus(); } });
  const acted = s.actions.log.toSorted((a, b) => b.time - a.time).map(e => el('li', {},
    el('div', {}, profile(e.handle), el('small', { textContent: `${e.status === 'failed' ? `Could not ${e.action}` : e.status === 'undone' ? 'Undone' : DONE[e.action]} · ${e.country ?? ''} · ${when(e.time)}` })),
    ...(e.status === 'done' ? [undo(e.handle)] : [])));
  $('acted').replaceChildren(...(acted.length ? acted : [el('li', { textContent: 'Nobody yet.' })]));

  const hidden = s.activity.map(a => el('li', {}, el('div', {}, profile(a.handle), ' ' + a.text,
    el('small', { textContent: `${a.verdict === 'dim' ? 'Dimmed until checked' : 'Hidden'}: ${a.reason}${a.country && !a.reason.includes(a.country) ? ` · ${a.country}` : ''} · ${when(a.time)}` })),
    el('a', { href: `https://x.com/i/status/${encodeURIComponent(a.id)}`, target: '_blank', rel: 'noreferrer', textContent: 'Open' }), notRight(a.id)));
  $('hidden-posts').replaceChildren(...(hidden.length ? hidden : [el('li', { textContent: 'Nothing yet.' })]));
}

function drawSettings() {
  for (const id of ['enabled', 'hideRagebait', 'hideSensitive', 'community']) $(id).checked = settings[id];
  for (const id of ['action', 'label', 'stopAfter', 'stopWait']) $(id).value = settings[id];
  drawPlaces(); drawWhitelist(); drawTopics(); drawMedia(); drawCleanup();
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
  // Mozilla wants Firefox itself to ask before an add-on sends anything out.
  const CONSENT = { data_collection: ['websiteContent'] };
  $('community').onchange = async e => {
    const on = e.target.checked && await browser.permissions.request(CONSENT).catch(() => false);
    if (!on) { e.target.checked = false; browser.permissions.remove(CONSENT); }
    await save({ community: on });
  };
  for (const id of ['action', 'label']) $(id).onchange = e => save({ [id]: e.target.value });
  for (const id of ['stopAfter', 'stopWait']) $(id).onchange = e => save({ [id]: Number(e.target.value) });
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
  $('find').oninput = drawPlaces;
  $('add-topic').onclick = async () => { await save({ topics: [...settings.topics, { name: 'New topic', scope: 'blocked', words: [] }] }); drawTopics(); };
  drawSettings();
  addEventListener('focus', refresh);
  await drawStatus();
  setInterval(drawStatus, 3000);
})();
