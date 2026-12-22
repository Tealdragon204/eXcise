'use strict';

// Decides what happens to a post. No browser or page access here, so it can be tested on its own.

const DEFAULT_SETTINGS = {
  enabled:    true,
  action:     'hide',   // hide | dim
  label:      'both',   // both | country | region
  blocked:    {},       // { [country or region]: 'all' | 'topics' | 'off' }; a country beats its region
  whitelist:  [],
  hideSensitive: false, // posts X itself marks as possibly sensitive
  autoAction: 'off',    // off | mute | block
  topics: [
    { name: 'Politics', scope: 'blocked', words: [
      'trump', 'biden', 'kamala', 'vance', 'maga', 'republican', 'republicans', 'gop', 'democrat', 'democrats',
      'liberal', 'liberals', 'leftist', 'leftists', 'conservatives', 'right wing', 'left wing', 'far right', 'far left',
      'congress', 'senate', 'election', 'elections', 'immigrant', 'immigrants', 'immigration', 'deport', 'deported',
      'deportation', 'fascist', 'fascism', 'communist', 'communism', 'socialism', 'woke', 'antifa', 'white people',
      'black people', 'the west', 'western civilization', 'islam', 'muslims', 'christians', 'jews', 'zionist', 'zionists',
      'israel', 'palestine', 'gaza', 'abortion', 'gun control', 'racist', 'racism',
    ] },
    { name: 'Gender war', scope: 'blocked', words: [
      'men are', 'all men', 'women are', 'all women', 'modern women', 'modern men', 'western women', 'western men',
      'white women', 'white men', 'feminist', 'feminists', 'feminism', 'misogyny', 'misogynist', 'misogynistic',
      'misandry', 'patriarchy', 'toxic masculinity', 'red pill', 'redpill', 'incel', 'incels', 'body count',
      'high value man', 'high value men', 'high value woman', 'high value women', 'alpha male', 'simp', 'simps',
      'gold digger', 'gold diggers', 'male loneliness', 'trad wife', 'tradwife', '50/50', 'split the bill',
    ] },
  ],
  cleanup: { hideWhatsHappening: true, hideWhoToFollow: true, hidePremiumUpsell: true },
};

const REGIONS = new Set(Object.values(COUNTRY_DATA).map(d => d.region));
const ALIASES = {
  'Türkiye': 'Turkey', 'Czechia': 'Czech Republic', 'Viet Nam': 'Vietnam', 'Korea': 'South Korea',
  'Republic of Korea': 'South Korea', 'Russian Federation': 'Russia', 'Ivory Coast': "Côte d'Ivoire",
  'West Asia': 'Middle East', 'South America': 'Latin America', 'Central America': 'Latin America', 'Caribbean': 'Latin America',
  'Australasia': 'Oceania', 'UAE': 'United Arab Emirates', 'Macao': 'Macau', 'Eswatini (Swaziland)': 'Eswatini', 'The Bahamas': 'Bahamas', 'The Gambia': 'Gambia',
  'Bosnia & Herzegovina': 'Bosnia and Herzegovina', 'Trinidad & Tobago': 'Trinidad and Tobago', 'Myanmar (Burma)': 'Myanmar',
  'Cabo Verde': 'Cape Verde', 'Democratic Republic of the Congo': 'DR Congo', 'Congo': 'Republic of the Congo',
};
// X often gives only one of these instead of a country.
const AREAS = {
  'Africa': ['West Africa', 'East Africa', 'North Africa', 'Southern Africa', 'Central Africa'],
  'Europe': ['Western Europe', 'Eastern Europe'],
  'Asia':   ['South Asia', 'Southeast Asia', 'East Asia', 'Central Asia', 'Middle East'],
};
// Longest first, so "Guinea-Bissau" is tried before "Guinea".
const PLACES = [...Object.keys(COUNTRY_DATA), ...REGIONS, ...Object.keys(AREAS), ...Object.keys(ALIASES)].sort((a, b) => b.length - a.length);

function toPlace(name) {
  name = ALIASES[name] ?? name;
  return REGIONS.has(name) || AREAS[name] ? { country: null, region: name } : { country: name, region: COUNTRY_DATA[name]?.region ?? null };
}

// The app store an account connects through is harder to fake than its location, so it wins.
function resolveCountry(about) {
  const source = about?.source ?? '';   // "Turkey App Store", "Pakistan Android App", "Web"
  const store = source.match(/^(.+) (?:App Store|Android App)$/)?.[1] ?? PLACES.find(p => source.startsWith(p + ' '));
  if (store) return { ...toPlace(store), via: 'store', sure: true };
  const place = about?.account_based_in;
  if (place) return { ...toPlace(place), via: 'location', sure: about.location_accurate !== false };
  return { country: null, region: null, via: null, sure: false };
}

function blockMode({ country, region, sure }, { blocked }) {
  if (!sure) return undefined;
  if (country) return blocked[country] ?? blocked[region];
  if (AREAS[region] && blocked[region]) return blocked[region];
  // The account is somewhere around there, so hide it only if everywhere around there is hidden.
  const regions = AREAS[region] ?? [region];
  const exceptions = Object.keys(COUNTRY_DATA).filter(c => blocked[c] && regions.includes(COUNTRY_DATA[c].region));
  const modes = [...regions, ...exceptions].map(p => blocked[p]);
  if (modes.every(m => m === 'all')) return 'all';
  return modes.every(m => m === 'all' || m === 'topics') ? 'topics' : undefined;
}

// Some patterns take minutes on an ordinary sentence and would freeze all of X. Tried on ever longer text, those
// show themselves long before that. Returns null for them, and for typos.
function usablePattern(source) {
  let re;
  try { re = new RegExp(source, 'iu'); } catch { return null; }
  const letters = new Set(['a', '1', 'a ', ...source.replace(/\\./g, '').match(/[\p{L}\p{N}]/gu) ?? []]);
  for (let n = 8; n <= 40; n += 2)
    for (const x of letters) {
      const start = Date.now();
      re.test(x.repeat(n) + '~');
      if (Date.now() - start > 30) return null;
    }
  return re;
}

function compileTopics(topics) {
  return topics.map(({ name, scope, words }) => {
    const tests = [], plain = [];
    for (const w of words.map(w => w.trim()).filter(Boolean)) {
      const re = w.match(/^\/(.+)\/$/);
      if (!re) { plain.push(w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/\s+/g, '\\s+')); continue; }
      const usable = usablePattern(re[1]);   // a bad pattern must not disable the rest of the topic
      if (usable) tests.push(usable);
    }
    if (plain.length) tests.push(new RegExp(`(?<![\\p{L}\\p{N}])(?:${plain.join('|')})(?![\\p{L}\\p{N}])`, 'iu'));
    return { name, scope, test: text => tests.some(t => t.test(text)) };
  });
}

// about is undefined when the account was never looked up. lookup: 1 is most urgent, 0 is none.
// act: the author may be muted or blocked for this post; topic: it matched one of the topics.
function judge(post, about, settings, topics) {
  const show = lookup => ({ verdict: 'show', reason: null, act: false, topic: false, lookup });
  // If X did not say whether the user follows them, assume they do.
  if (!settings.enabled || post.following !== false || post.self) return show(0);
  const handle = post.handle.toLowerCase();
  if (settings.whitelist.some(w => w.toLowerCase() === handle)) return show(0);

  const matches = topics.filter(t => t.test(post.text));
  const anywhere = matches.find(t => t.scope === 'everyone');
  const { country, region, sure } = resolveCountry(about);
  const mode = blockMode({ country, region, sure }, settings);
  const placeHit = mode === 'all' || (mode === 'topics' && matches.length > 0);

  if (anywhere) return { verdict: 'hide', reason: anywhere.name, act: placeHit, topic: true, lookup: about ? 0 : 2 };
  if (placeHit) return { verdict: 'hide', reason: country ?? region, act: true, topic: matches.length > 0, lookup: 0 };
  if (post.sensitive && settings.hideSensitive) return { verdict: 'hide', reason: 'Sensitive', act: false, topic: matches.length > 0, lookup: about ? 0 : 3 };
  if (about) return show(0);
  if (matches.length && Object.values(settings.blocked).some(m => m !== 'off'))
    return { verdict: 'dim', reason: matches[0].name, act: false, topic: true, lookup: 1 };
  return show(3);
}
