'use strict';

// The panel under the toolbar button: on or off, what was hidden on this page, and what to do about whoever is on the screen.

const REASONS_MAX = 8;
let tab, handles;   // handles: who was on the screen when the panel opened. They stay in it, or whoever was just hidden would be gone together with the way back
// In a tab of its own, as on Android, the page meant is the X tab used last.
async function findTab() {
  const [now] = await browser.tabs.query({ active: true, currentWindow: true });
  if (now?.url !== location.href) return now?.id;
  return (await browser.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })).sort((a, b) => b.lastAccessed - a.lastAccessed)[0]?.id;
}

function account(a, i, s) {
  const always = el('button', { className: 'always', textContent: a.whitelisted ? `Stop always showing @${a.handle}` : `Always show @${a.handle}`,
    onclick: async () => { await ask({ type: 'whitelist', [a.whitelisted ? 'remove' : 'add']: [a.handle] }); await draw(); document.querySelector('#here details[open] .always')?.focus(); } });
  const place = !a.known ? 'country not known yet' : !a.places.length ? 'no country listed' : `${titled(a.places[0].key)}${a.sure ? '' : ' (unsure)'}`;
  return el('details', { name: 'account', open: i === 0 }, el('summary', {}, el('span', { textContent: '@' + a.handle }), el('small', { textContent: place })),
    ...(a.following ? [el('p', { textContent: 'You follow them, so they are always shown.' })] : a.whitelisted ? [] : a.places.map(({ key }) => el('div', { className: 'place' }, el('span', { textContent: REGIONS.has(key) ? `All of ${key}` : titled(key) }), placeControl(key, s, async () => { await draw(); document.querySelector(`#here details[open] [aria-label$="${key}"]`)?.focus(); })))),
    ...(a.following ? [] : [el('div', { className: 'row' }, always)]));
}

async function draw() {
  const { settings: s, reasons, back, front, dark, broken, paused } = await ask({ type: 'panel', tab, handles }), openOne = [...document.querySelectorAll('#here details')].findIndex(d => d.open);
  handles ??= front?.map(a => a.handle);
  if (dark !== undefined) document.documentElement.style.colorScheme = dark ? 'dark' : 'light';   // as X is: LibreWolf always says "light"
  $('enabled').checked = s.enabled;
  $('problem').hidden = !broken && !paused;
  $('problem').textContent = broken || paused ? 'Stuck: “All settings” says what to do.' : '';
  if (!front) return $('here').replaceChildren(el('p', { textContent: 'Open X in this tab to see what is hidden there.' }));
  const every = Object.entries(reasons).sort(([, a], [, b]) => b - a), sum = every.reduce((n, [, m]) => n + m, 0),
    all = every.length > REASONS_MAX ? [...every.slice(0, REASONS_MAX - 1), ['other reasons', every.slice(REASONS_MAX - 1).reduce((n, [, m]) => n + m, 0)]] : every;
  $('here').replaceChildren(
    el('h2', { textContent: !s.enabled ? 'eXcise is off' : sum ? `Hidden on this page: ${sum}` : 'Nothing hidden on this page' }),
    ...(s.enabled && all.length ? [el('p', { id: 'why' }, ...all.map(([why, n]) => el('span', { textContent: `${why} ${n}` }))), el('a', { href: '../options/index.html#activity', target: '_blank', textContent: 'See them', onclick: () => setTimeout(close, 100) })] : []),
    ...(back ? [el('div', { className: 'row' }, el('button', { textContent: back === 1 ? 'Reload to see 1 post again' : `Reload to see ${back} posts again`, onclick: async () => { await browser.tabs.reload(tab); close(); } }))] : []),
    ...(s.enabled && front.length ? [el('h2', { textContent: 'On the screen now' }), ...front.map((a, i) => account(a, openOne < 0 ? i : i === openOne ? 0 : 1, s))] : []));
}

(async () => {
  tab = await findTab();
  $('enabled').onchange = async e => { await ask({ type: 'set', changes: { enabled: e.target.checked } }); draw(); };
  $('settings').onclick = async () => { await browser.runtime.openOptionsPage(); close(); };
  await draw();
  document.body.dataset.ready = '';
})();
