'use strict';
const test = require('node:test'), assert = require('node:assert');
const { usablePattern, resolveCountry, blockMode, compileTopics, judge, DEFAULT_SETTINGS, X_SAYS, WIDE, wideKey, REGIONS_LIST } = require('./load')(
  ['shared/countries.js', 'shared/rules.js'], ['usablePattern', 'resolveCountry', 'blockMode', 'compileTopics', 'judge', 'DEFAULT_SETTINGS', 'X_SAYS', 'WIDE', 'wideKey', 'REGIONS_LIST: [...REGIONS]']);

const about = (source, account_based_in, location_accurate = true) => ({ source, account_based_in, location_accurate });
const where = a => { const { country, region, via, sure } = resolveCountry(a); return [country, region, via, sure]; };

test('app store country beats the stated location', () =>
  assert.deepEqual(where(about('Brazil App Store', 'United States')), ['Brazil', 'Latin America', 'store', true]));
test('app store country is trusted even when the location is unsure', () =>
  assert.deepEqual(where(about('India Android App', 'United States', false)), ['India', 'South Asia', 'store', true]));
test('"Web" falls back to the location', () =>
  assert.deepEqual(where(about('Web', 'Pakistan')), ['Pakistan', 'South Asia', 'location', true]));
test('an unsure location is reported as unsure', () =>
  assert.deepEqual(where(about('Web', 'Pakistan', false)), ['Pakistan', 'South Asia', 'location', false]));
test('Niger is not mistaken for Nigeria, nor Guinea for Guinea-Bissau', () => {
  assert.equal(resolveCountry(about('Nigeria App Store')).country, 'Nigeria');
  assert.equal(resolveCountry(about('Niger App Store')).country, 'Niger');
  assert.equal(resolveCountry(about('Guinea-Bissau App Store')).country, 'Guinea-Bissau');
});
test('other spellings map to our names', () => {
  assert.equal(resolveCountry(about('Türkiye App Store')).country, 'Turkey');
  assert.equal(resolveCountry(about('Web', 'Czechia')).country, 'Czech Republic');
  assert.equal(resolveCountry(about('Web', 'Viet Nam')).region, 'Southeast Asia');
});
test('a region name counts as that region', () =>
  assert.deepEqual(where(about('Web', 'South Asia')), [null, 'South Asia', 'location', true]));
test('no country listed', () => {
  assert.deepEqual(where({}), [null, null, null, false]);
  assert.deepEqual(where(null), [null, null, null, false]);
});
test('an unlisted place is still named for the label', () =>
  assert.deepEqual(where(about('Web', 'Atlantis')), ['Atlantis', null, 'location', true]));

const topics = compileTopics([
  { name: 'Politics', scope: 'blocked', words: ['election', 'far right', '/dem(ocrat)?s/', '/broken(/'] },
  { name: 'Crypto', scope: 'everyone', words: ['airdrop', 'c++'] },
]);
const hit = text => topics.filter(t => t.test(text)).map(t => t.name).join();
test('topics match whole words, any case, any spacing', () => {
  assert.equal(hit('The ELECTION is here'), 'Politics');
  assert.equal(hit('reelection'), '');
  assert.equal(hit('the far\nright did it'), 'Politics');
  assert.equal(hit('#airdrop!'), 'Crypto');
  assert.equal(hit('learn C++ now'), 'Crypto');
});
test('a broken regex is skipped and the rest still work', () => {
  assert.equal(hit('the Dems said'), 'Politics');
  assert.equal(hit('broken('), '');
});
test('an empty topic matches nothing', () =>
  assert.equal(compileTopics([{ name: 'x', scope: 'everyone', words: ['', '  '] }])[0].test('anything'), false));

const IN = about('India App Store'), US = about('United States App Store');
const settings = over => ({ ...DEFAULT_SETTINGS, blocked: { India: 'all' }, whitelist: ['friend'], ...over });
const post = over => ({ id: '1', handle: 'Someone', following: false, self: false, text: 'nice cat', ...over });
const run = (p, a, s) => { const r = judge(post(p), a, settings(s), topics); return [r.verdict, r.lookup]; };

test('followed, own and whitelisted accounts are always shown; followed ones are looked up last', () => {
  assert.deepEqual(run({ following: true }, undefined), ['show', 4]);
  for (const p of [{ following: true }, { self: true }, { handle: 'Friend' }])
    assert.deepEqual(run({ ...p, text: 'election airdrop' }, IN), ['show', 0]);
});
test('a video the user hid is hidden from every stranger, not from people they follow', () => {
  const over = { hiddenMedia: [{ id: '7', kind: 'video' }] }, media = [{ id: '6', kind: 'photo' }, { id: '7', kind: 'video' }];
  assert.deepEqual(run({ media }, US, over), ['hide', 0]);
  assert.equal(judge(post({ media }), US, settings(over), topics).reason, 'A video you hid');
  assert.deepEqual(run({ media: [media[0]] }, US, over), ['show', 0]);
  assert.deepEqual(run({ media, following: true }, US, over), ['show', 0]);
});
test('blocked country hides everything', () => assert.deepEqual(run({}, IN), ['hide', 0]));
test('muting or blocking a place also hides it; a broad area gets the mildest of its regions', () => {
  for (const mode of ['mute', 'block']) assert.deepEqual(run({}, IN, { blocked: { India: mode } }), ['hide', 0]);
  const area = blocked => blockMode({ country: null, region: 'Europe', sure: true }, { blocked });
  assert.equal(area({ 'Western Europe': 'block', 'Eastern Europe': 'mute' }), 'mute');
  assert.equal(area({ 'Western Europe': 'block', 'Eastern Europe': 'all' }), 'all');
  assert.equal(area({ 'Western Europe': 'block', 'Eastern Europe': 'topics' }), 'topics');
  assert.equal(area({ 'Western Europe': 'block' }), undefined);
  assert.equal(area({ 'Western Europe': 'block', 'Eastern Europe': 'block', France: 'off' }), undefined);
});
test('other countries are shown', () => assert.deepEqual(run({ text: 'election' }, US), ['show', 0]));
test('blocked region covers its countries', () =>
  assert.deepEqual(run({}, IN, { blocked: { 'South Asia': 'all' } }), ['hide', 0]));
test('a country setting beats its region setting', () => {
  const blocked = { 'South Asia': 'all', India: 'topics' };
  assert.deepEqual(run({}, IN, { blocked }), ['show', 0]);
  assert.deepEqual(run({ text: 'election' }, IN, { blocked }), ['hide', 0]);
});
test('a country can be allowed inside a blocked region', () =>
  assert.deepEqual(run({}, IN, { blocked: { 'South Asia': 'all', India: 'off' } }), ['show', 0]));
test('an "everyone" topic hides from anyone, and unknown accounts get a priority lookup', () => {
  assert.deepEqual(run({ text: 'airdrop' }, US), ['hide', 0]);
  assert.deepEqual(run({ text: 'airdrop' }, undefined), ['hide', 2]);
});
test('an "everyone" topic comes before the country', () =>
  assert.deepEqual(run({ text: 'airdrop' }, IN), ['hide', 0]));
test('unknown account on a topic is dimmed and looked up first', () =>
  assert.deepEqual(run({ text: 'election' }, undefined), ['dim', 1]));
test('unknown account off topic is shown and looked up later', () =>
  assert.deepEqual(run({}, undefined), ['show', 3]));
test('unsure or missing countries are let through', () => {
  assert.deepEqual(run({ text: 'election' }, about('Web', 'India', false)), ['show', 0]);
  assert.deepEqual(run({ text: 'election' }, {}), ['show', 0]);
});
test('nothing is dimmed when no place is blocked', () =>
  assert.deepEqual(run({ text: 'election' }, undefined, { blocked: {} }), ['show', 3]));
test('switched off means everything is shown', () =>
  assert.deepEqual(run({ text: 'airdrop' }, IN, { enabled: false }), ['show', 0]));
test('the reason names the place or topic', () => {
  assert.equal(judge(post(), IN, settings(), topics).reason, 'India');
  assert.equal(judge(post({ text: 'election' }), IN, settings({ blocked: { India: 'topics' } }), topics).reason, 'Politics, from India');
  assert.equal(judge(post({ text: 'airdrop' }), US, settings(), topics).reason, 'Crypto');
});

// X often names only a broad area; seen live: Africa, Europe, West Asia, South Asia, North America.
const inArea = (blocked, a = about('Africa App Store', 'Africa')) => run({}, a, { blocked })[0];
const AFRICA = ['West Africa', 'East Africa', 'North Africa', 'Southern Africa', 'Central Africa'];
test('a broad area is hidden once all of its regions are', () => {
  assert.equal(inArea(Object.fromEntries(AFRICA.map(r => [r, 'all']))), 'hide');
  assert.equal(inArea(Object.fromEntries(AFRICA.slice(1).map(r => [r, 'all']))), 'show');
});
test('a mix of "all" and "topics" counts as "topics"', () => {
  const blocked = { ...Object.fromEntries(AFRICA.map(r => [r, 'all'])), 'West Africa': 'topics' };
  assert.equal(inArea(blocked), 'show');
  assert.equal(run({ text: 'election' }, about('Africa App Store'), { blocked })[0], 'hide');
});
test('a broad area can be set by itself, and that wins', () => {
  assert.equal(inArea({ Africa: 'all' }), 'hide');
  assert.equal(inArea({ ...Object.fromEntries(AFRICA.map(r => [r, 'all'])), Africa: 'off' }), 'show');
});
// The user, Dec 24: "Africa" without a country may go, North Africa stays.
test('a wide area without a country is a place of its own, apart from the regions in it', () => {
  const blocked = { ...Object.fromEntries(AFRICA.filter(r => r !== 'North Africa').map(r => [r, 'all'])) };
  assert.equal(inArea(blocked), 'show', 'nothing chosen for it: shown, as one of its regions is');
  assert.equal(inArea({ ...blocked, Africa: 'all' }), 'hide');
  assert.equal(inArea({ ...blocked, Africa: 'all' }, about('Egypt App Store')), 'show');
  assert.equal(inArea({ ...blocked, Africa: 'all' }, about('Web', 'North Africa')), 'show', 'X may say no more than "North Africa"');
  assert.equal(inArea({ Africa: 'all' }, about('Nigeria App Store')), 'show', 'and it says nothing about the countries');
});
test('so is a region X names without a country', () => {
  const key = 'South Asia, country not given';
  assert.equal(inArea({ [key]: 'all' }, about('Web', 'South Asia')), 'hide');
  assert.equal(inArea({ [key]: 'all' }, IN), 'show');
  assert.equal(inArea({ 'South Asia': 'all', [key]: 'off' }, about('Web', 'South Asia')), 'show');
  assert.equal(inArea({ 'South Asia': 'all', [key]: 'off' }, IN), 'hide');
  assert.equal(inArea({ 'South Asia': 'all', India: 'off', [key]: 'all' }, about('Web', 'South Asia')), 'hide');
  assert.equal(inArea({ 'Middle East, country not given': 'all' }, about('West Asia App Store')), 'hide', "X's own word for it");
});
test('every wide name X gives can be chosen, and does nothing by itself unless all around there is hidden', () => {
  const names = X_SAYS.map(n => [n, resolveCountry(about('Web', n))]), everywhere = Object.fromEntries(REGIONS_LIST.map(r => [r, 'block']));
  assert.equal(names.length, 17);
  for (const [n, r] of names) {
    assert.deepEqual([r.country, !!r.region, r.sure], [null, true, true], n);
    assert.ok(WIDE[wideKey(r.region)].includes(n), n);
    assert.equal(blockMode(r, { blocked: {} }), undefined, n);
    for (const mode of ['topics', 'all', 'mute', 'block', 'off']) assert.equal(blockMode(r, { blocked: { ...everywhere, [wideKey(r.region)]: mode } }), mode, n);
    // As before there was a choice: these three were not known, and always shown.
    assert.equal(blockMode(r, { blocked: everywhere }), /Pacific|Non-EU|Union/.test(n) ? undefined : 'block', n);
    assert.equal(blockMode({ ...r, sure: false }, { blocked: { [wideKey(r.region)]: 'mute' } }), undefined, 'never on an unsure one');
  }
});
test('the reason says that no country was given', () => {
  assert.equal(judge(post(), about('Africa App Store'), settings({ blocked: { Africa: 'all' } }), topics).reason, 'Africa, country not given');
  assert.equal(judge(post(), about('Web', 'West Asia'), settings({ blocked: { 'Middle East': 'all' } }), topics).reason, 'Middle East, country not given');
});
test('other names for our regions are understood', () => {
  assert.equal(resolveCountry(about('West Asia Android App')).region, 'Middle East');
  assert.equal(resolveCountry(about('Web', 'South America')).region, 'Latin America');
});
test('a claimed US account on a Turkish phone app counts as Turkey', () =>
  assert.equal(resolveCountry(about('Turkey Android App', 'United States')).country, 'Turkey'));

test('an app store country we do not know still beats the stated location', () => {
  const r = resolveCountry(about('Atlantis App Store', 'India'));
  assert.equal(r.country, 'Atlantis');
  assert.equal(run({}, about('Atlantis App Store', 'India'), { blocked: { India: 'all' } })[0], 'show');
});
test('every country X could name has a region', () => {
  for (const c of ['Georgia', 'Armenia', 'Azerbaijan', 'Belize', 'Guyana', 'Suriname', 'Barbados', 'Bahamas', 'Samoa', 'Monaco', 'Puerto Rico'])
    assert.ok(resolveCountry(about(c + ' App Store')).region, c);
});
test('UAE and United Arab Emirates are one place', () =>
  assert.equal(resolveCountry(about('UAE App Store')).country, 'United Arab Emirates'));
test('an allowed country keeps accounts from only "somewhere around there" visible', () => {
  const all = Object.fromEntries(AFRICA.map(r => [r, 'all']));
  assert.equal(inArea({ ...all, Kenya: 'off' }), 'show');
  assert.equal(inArea({ ...all, Kenya: 'topics' }), 'show');
  assert.equal(inArea({ ...all, Kenya: 'all' }), 'hide');
  const southAsia = about('South Asia Android App');
  assert.equal(inArea({ 'South Asia': 'all', India: 'off' }, southAsia), 'show');
  assert.equal(inArea({ 'South Asia': 'all' }, southAsia), 'hide');
});
test('a post is shown when X does not say whether the user follows its author', () =>
  assert.equal(run({ following: undefined }, about('India App Store'), { blocked: { India: 'all' } })[0], 'show'));

test('patterns that would freeze the feed are refused, quickly', () => {
  const t = performance.now();
  for (const slow of ['(\\w+\\s?)+!$', '(a+)+$', '(a|a)*b', '(x+x+)+y', '(\\d+)*!x', 'make (\\w+ ?)+!', '(ha|haha)+!', '((a+)b?)*c', 'lorem.*a.*b.*c.*d.*z', '(?:[a-z]+|x){2,}y']) assert.equal(usablePattern(slow), null, slow);
  assert.ok(performance.now() - t < 5000);
  for (const fine of ['libs?', '\\bmen (are|do)\\b', '.*trump.*', '\\p{Lu}{8,}', '(?:men|women) (?:are|do) \\w+', '\\(a+\\)+', '[(+]+x']) assert.ok(usablePattern(fine), fine);
  assert.equal(usablePattern('broken('), null);
  assert.equal(compileTopics([{ name: 'T', scope: 'everyone', words: ['/(a+)+$/', 'cat'] }])[0].test('my cat aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!'), true);
});

test('a profile that names a blocked place is looked up sooner, but never hidden for it', () => {
  const at = (location, blocked = { India: 'all', 'Southeast Asia': 'all' }) => run({ location }, undefined, { blocked });
  for (const l of ['Mumbai, India', 'INDIA', '\u{1F1EE}\u{1F1F3}', 'Hanoi, Vietnam', 'London / \u{1F1F5}\u{1F1ED}']) assert.deepEqual(at(l), ['show', 2], l);
  for (const l of ['', undefined, 'Canada', 'Indiana, USA', 'constructor']) assert.deepEqual(at(l), ['show', 3], String(l));
  assert.deepEqual(at('India', {}), ['show', 3]);
});

test('patterns only see the start of very long posts, plain words see all of it', () => {
  const [t] = compileTopics([{ name: 'T', scope: 'everyone', words: ['/zebra+/', 'cat'] }]), long = 'x '.repeat(5000);
  assert.deepEqual([t.test('zebra ' + long), t.test(long + 'zebra'), t.test(long + 'cat')], [true, false, true]);
});

// Ragebait: many replies per like, and about a group of people. Made-up posts, in the style of real ones.
const bait = (text, replies, likes, more = {}, settings = {}) => judge({ id: '1', handle: 'x', userId: '1', following: false, text, replies, likes, ...more },
  undefined, { ...DEFAULT_SETTINGS, ...settings }, compileTopics(DEFAULT_SETTINGS.topics)).reason;
test('an argument about a group of people is ragebait', () => {
  for (const text of ['White people, are you offended???', 'Why do men in their 30s think women in their 30s are too old?', 'Boomers ruined everything',
    'Why is every democrat like this', 'Immigrants should be grateful', 'Tourists are welcome, foreigners are not']) assert.equal(bait(text, 400, 1000), 'Ragebait', text);
});
test('many replies alone are not: giveaways, questions, support threads', () => {
  for (const text of ['Comment below to win a graphics card!', 'What album did you play the most this year?', 'We are aware of trouble signing in.',
    'Can you guys recommend a laptop?', 'my boyfriend made me soup', 'Husband applications are open']) assert.equal(bait(text, 9000, 1000), null, text);
});
test('bait that many people also like is still bait', () =>
  assert.equal(bait('White people: stop doing this', 700, 11500), 'Ragebait'));
test('nor are the words alone, when people simply like the post', () =>
  assert.equal(bait('the women in my family all bake this', 40, 9000), null));
test('a few replies prove nothing', () => assert.equal(bait('men are odd', 5, 2), null));
test('posts without counts are left alone', () => assert.equal(bait('men are odd', undefined, undefined), null));
test('ragebait from people the user follows or whitelisted stays, and the switch turns it off', () => {
  assert.equal(bait('men are odd', 400, 100, { following: true }), null);
  assert.equal(bait('men are odd', 400, 100, {}, { whitelist: ['X'] }), null);
  assert.equal(bait('men are odd', 400, 100, {}, { hideRagebait: false }), null);
});
test('ragebait hides the post but gives no reason to mute', () => {
  const j = judge({ id: '1', handle: 'x', userId: '1', following: false, text: 'White people, are you offended???', replies: 400, likes: 100 }, about('Canada App Store'), DEFAULT_SETTINGS, []);
  assert.deepEqual([j.verdict, j.reason, j.topic, j.lookup], ['hide', 'Ragebait', false, 0]);
});

test('hidden posts do not send their authors to the back of the lookups', () => {
  const settings = { ...DEFAULT_SETTINGS, enabled: true, blocked: { India: 'all' }, hideSensitive: true };
  const lookup = more => judge({ handle: 'a', text: 'x', following: false, location: 'Mumbai, India', replies: 0, likes: 0, ...more }, undefined, settings, []).lookup;
  assert.equal(lookup({}), 2);
  assert.equal(lookup({ sensitive: true }), 2);
});
