'use strict';

// What the settings page, the panel under the toolbar button and the first page share.

const ask = msg => browser.runtime.sendMessage(msg);
const $ = id => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const options = (pairs, value) => pairs.map(([v, text]) => el('option', { value: v, textContent: text, selected: v === value }));

// ── Places ────────────────────────────────────────────────────────

const MODES = [['off', 'Show'], ['topics', 'Hide only my topics'], ['all', 'Hide everything'], ['mute', 'Hide and mute'], ['block', 'Hide and block']];
const isStrict = mode => STRICT.includes(mode);
const titled = key => `${COUNTRY_DATA[key]?.flag ?? ''} ${placeName(key)}`.trim();

// What becomes of a place nobody chose anything for. null: it is shown.
function unchosen(key, { blocked }) {
  const { [key]: _, ...others } = blocked;
  const mode = WIDE[key] ? blockMode({ country: null, region: key.replace(NO_COUNTRY, ''), sure: true }, { blocked: others }) : others[COUNTRY_DATA[key]?.region];
  return isStrict(mode) ? mode : null;
}

// One click hides a place that is shown; one that is hidden, or follows from another, has a list. saved(settings) hears of the change.
function placeControl(key, settings, saved) {
  const choose = async mode => saved(await ask({ type: 'place', name: key, mode }), key);
  const auto = unchosen(key, settings), value = settings.blocked[key] ?? '';
  if (!value && !auto) return el('button', { textContent: 'Hide', ariaLabel: `Hide ${placeName(key)}`, onclick: e => { e.preventDefault(); choose('all'); } });
  const does = MODES.find(([mode]) => mode === (auto ?? 'off'))[1].toLowerCase(), unset = WIDE[key] ? [['', `Automatic: ${does}`]] : auto ? [['', `Like ${COUNTRY_DATA[key].region}`]] : [];
  return el('select', { ariaLabel: placeName(key), className: isStrict(value) ? 'set' : '', onclick: e => e.stopPropagation(), onchange: e => choose(e.target.value || null) }, ...options([...unset, ...MODES], value));
}

// ── The community list ────────────────────────────────────────────

// Mozilla wants Firefox itself to ask before an add-on sends anything out. That only works right in the click, so nothing may be waited for before it.
const CONSENT = { data_collection: ['websiteContent'] };
async function useCommunity(wanted) {
  const on = wanted && await browser.permissions.request(CONSENT).catch(() => false);
  if (!on) browser.permissions.remove(CONSENT);
  await ask({ type: 'set', changes: { community: on } });
  return on;
}
