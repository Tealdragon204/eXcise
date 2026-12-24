'use strict';

// Decides what happens to a post. No browser or page access here, so it can be tested on its own.

const DEFAULT_SETTINGS = {
  enabled:    true,
  action:     'hide',   // hide | dim
  label:      'both',   // both | country | region
  blocked:    {},       // { [country or region]: 'off' or one of STRICT }; a country beats its region
  whitelist:  [],
  hideRagebait: true,   // see isRagebait
  hiddenMedia: [],      // { id, kind, handle, post, time }: posts with this video, GIF or photo are hidden
  hideSensitive: false, // posts X itself marks as possibly sensitive
  community:  false,    // ask the X-Posed list for countries; it learns the handles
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
  stopAfter: 0, stopWait: 10, stopAround: 5,   // after so many posts (0: never) the home feed takes a while to load more: so many seconds, give or take so many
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
// X often gives only a wide area instead of a country. The names seen so far are these 16 (the public code of the X-Posed list has collected them,
// December 2026) and "European Union"; those that mean one of our regions are in REGIONS and ALIASES. Here are the others, with the regions they cover.
const AREAS = {
  'Africa': ['West Africa', 'East Africa', 'North Africa', 'Southern Africa', 'Central Africa'],
  'Europe': ['Western Europe', 'Eastern Europe'],
  'Asia':   ['South Asia', 'Southeast Asia', 'East Asia', 'Central Asia', 'Middle East'],
  // They cut across our regions, so nothing follows from what those are set to.
  'East Asia & Pacific': [], 'Eastern Europe (Non-EU)': [], 'European Union': [],
};
const X_SAYS = ['Africa', 'Asia', 'Australasia', 'Caribbean', 'Central Asia', 'East Asia', 'East Asia & Pacific', 'Eastern Europe (Non-EU)', 'Europe', 'European Union', 'North Africa', 'North America', 'Oceania', 'South America', 'South Asia', 'Southeast Asia', 'West Asia'];
// Longest first, so "Guinea-Bissau" is tried before "Guinea".
const PLACES = [...Object.keys(COUNTRY_DATA), ...REGIONS, ...Object.keys(AREAS), ...Object.keys(ALIASES)].sort((a, b) => b.length - a.length);

// Such an account has a place of its own in the settings, apart from the countries around there: "Africa" can be hidden while North Africa is shown.
// Its key in `blocked`: a region's own name already stands for all of its countries.
const NO_COUNTRY = ', country not given';
const wideKey = region => REGIONS.has(region) ? region + NO_COUNTRY : region;
const placeName = key => own(AREAS, key) ? key + NO_COUNTRY : key;
// What the user can choose for an account like this, by its keys in `blocked`: its country and region, or the wide area by itself.
const placesOf = ({ country, region }) => country ? [country, region].filter(Boolean) : region ? [...new Set([region, wideKey(region)])] : [];
// { key: what X says for it }
const WIDE = Object.groupBy(X_SAYS, name => wideKey(ALIASES[name] ?? name));

// Names come from outside, and "constructor" is something on every object.
const own = (object, name) => Object.hasOwn(object, name) ? object[name] : undefined;
function toPlace(name) {
  name = own(ALIASES, name) ?? name;
  return REGIONS.has(name) || own(AREAS, name) ? { country: null, region: name } : { country: name, region: own(COUNTRY_DATA, name)?.region ?? null };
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

// What a place can be set to besides 'off', mildest first: hide posts on a topic, hide all posts, and also mute or block who wrote them.
const STRICT = ['topics', 'all', 'mute', 'block'];
// One of these, or something else for a place that is shown.
function blockMode({ country, region, sure }, { blocked }) {
  if (!sure) return undefined;
  if (country) return own(blocked, country) ?? blocked[region];
  if (!region) return undefined;
  if (blocked[wideKey(region)]) return blocked[wideKey(region)];
  // Nothing chosen: the account is somewhere around there, so hide it only if everywhere around there is hidden.
  const regions = AREAS[region] ?? [region];
  const exceptions = Object.keys(COUNTRY_DATA).filter(c => blocked[c] && regions.includes(COUNTRY_DATA[c].region));
  return STRICT[Math.min(...[...regions, ...exceptions].map(p => STRICT.indexOf(blocked[p])))];
}

// Some patterns take minutes on an ordinary sentence and would freeze all of X. Returns null for those, and for typos.
const PATTERN_TEXT_MAX = 2000;   // custom patterns see this much of a post
function usablePattern(source) {
  let re;
  try { re = new RegExp(source, 'iu'); } catch { return null; }

  // A repeated group with a choice or another repeat inside is what blows up: (a+)+, (a|aa)*.
  let shape = source.replace(/\\[pP]\{[^}]*\}|\\./g, 'x').replace(/\[[^\]]*\]/g, 'x'), before;
  const LOOP = /[*+]|\{\d+,\}/;
  do {
    before = shape;
    shape = shape.replace(/\((?:\?(?:[:=!]|<[=!]|<\w+>))?([^()]*)\)([*+]|\{\d+,\})?/, (_, inner, loop) => {
      const risky = LOOP.test(inner) || inner.includes('|') || inner.includes('\0');
      return risky && loop ? '\x01' : risky ? '\0' : 'x' + (loop ?? '');
    });
  } while (shape !== before);
  if (shape.includes('\x01')) return null;

  // Many repeats in a row are slow too. Tried on ever longer text, that shows long before it hurts.
  const words = source.replace(/\\./g, ' ').match(/[\p{L}\p{N}]+/gu) ?? [];
  const slow = text => { const start = Date.now(); re.test(text); return Date.now() - start > 30; };
  const most = words.slice(0, -1).join(' ');   // almost a match, again and again, is the worst case
  for (let n = 8; n <= PATTERN_TEXT_MAX; n *= 2)
    for (const start of new Set(['', words[0] ?? '', most]))
      for (const x of new Set(['a', '1', 'a ', ...words, most + ' '])) {
        const text = `${start} ${x.repeat(Math.ceil(n / x.length))}~`;
        if (slow(text) && slow(text)) return null;   // twice: the computer may just have been busy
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
    const all = plain.length && new RegExp(`(?<![\\p{L}\\p{N}])(?:${plain.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
    return { name, scope, test: text => (all && all.test(text)) || tests.some(t => t.test(text.slice(0, PATTERN_TEXT_MAX))) };
  });
}

// People write anything as their location, and some pose as being from elsewhere. So this only decides who is looked up first.
const FLAGS = Object.fromEntries(Object.entries(COUNTRY_DATA).map(([name, c]) => [c.flag, name]));
const PLACE_NAMES = new Map(PLACES.map(p => [p.toLowerCase(), p]));
const PLACE_IN_TEXT = new RegExp(`(?<!\\p{L})(?:${PLACES.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\p{L})|${Object.keys(FLAGS).join('|')}`, 'giu');
const claimsBlocked = (location, settings) => (location?.match(PLACE_IN_TEXT) ?? [])
  .some(p => blockMode({ ...toPlace(FLAGS[p] ?? PLACE_NAMES.get(p.toLowerCase())), sure: true }, settings));

// Arguments get many replies per like; so do giveaways and quizzes, but those are not about groups of people.
// Checked on some 350 live posts on 2026-12-22: ordinary posts mostly have fewer than 5 replies per 100 likes. No "guys", "girls" or
// "husband": people mostly say those to or about someone they know.
const BAIT_REPLIES = 20, BAIT_RATIO = 0.05;
const GROUPS = /(?<![\p{L}\p{N}])(?:men|women|males|females|(?:white|black|brown|asian|western|jewish|muslim|christian|trans|gay|straight|young|old|poor|rich) (?:people|man|men|woman|women|folks)|whites|blacks|immigrants?|migrants?|foreigners?|refugees|muslims?|islam|christians|jews|hindus|atheists|gays|lesbians|feminis[tm]s?|liberals?|conservatives?|leftists?|democrats?|republicans?|boomers?|millennials|gen ?z|americans|europeans|africans|indians|asians|racis[tm]s?)(?![\p{L}\p{N}])/iu;
const isRagebait = (post, topic) => post.replies >= BAIT_REPLIES && post.replies >= BAIT_RATIO * post.likes && (topic || GROUPS.test(post.text));

// about is undefined when the account was never looked up. lookup: 1 is most urgent, 0 is none.
// stranger: not the user, nor followed or whitelisted; topic: the post matched one of the topics.
function judge(post, about, settings, topics) {
  const nothing = { verdict: 'show', reason: null, topic: false, lookup: 0, stranger: false };
  // If X did not say whether the user follows them, assume they do.
  if (!settings.enabled || post.self) return nothing;
  if (post.following !== false) return { ...nothing, lookup: about ? 0 : 4 };   // only for the label, after everyone else
  const handle = post.handle.toLowerCase();
  if (settings.whitelist.some(w => w.toLowerCase() === handle)) return nothing;

  const matches = topics.filter(t => t.test(post.text)), topic = matches.length > 0;
  const say = (verdict, reason, lookup) => ({ verdict, reason, topic, lookup, stranger: true });
  const anywhere = matches.find(t => t.scope === 'everyone');
  const { country, region, sure } = resolveCountry(about);
  const mode = blockMode({ country, region, sure }, settings);

  const lookup = about ? 0 : topic && Object.values(settings.blocked).some(m => m !== 'off') ? 1 : claimsBlocked(post.location, settings) ? 2 : 3;

  const media = settings.hiddenMedia.find(h => post.media?.some(m => m.id === h.id));
  if (media) return say('hide', `A ${media.kind} you hid`, lookup);
  if (anywhere) return say('hide', anywhere.name, about ? 0 : 2);
  if (mode === 'topics' ? topic : STRICT.includes(mode)) return say('hide', (mode === 'topics' ? `${matches[0].name}, from ` : '') + (country ?? placeName(wideKey(region))), 0);
  if (settings.hideRagebait && isRagebait(post, topic)) return say('hide', 'Ragebait', lookup);
  if (post.sensitive && settings.hideSensitive) return say('hide', 'Sensitive', lookup);
  return lookup === 1 ? say('dim', matches[0].name, 1) : say('show', null, lookup);
}
