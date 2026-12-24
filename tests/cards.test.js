'use strict';
const test = require('node:test'), assert = require('node:assert');
const { toCard, threadOf } = require('./load')(['background/feed.js', 'background/cards.js'], ['toCard', 'threadOf']);
const plain = x => JSON.parse(JSON.stringify(x));

// Shapes copied from live X on 2026-12-22.
const raw = (text, legacy = {}, extra = {}) => ({
  rest_id: '10',
  core: { user_results: { result: { core: { name: 'Ann & co', screen_name: 'Ann' }, avatar: { image_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' }, is_blue_verified: true } } },
  legacy: { full_text: text, created_at: 'Fri Dec 18 17:17:12 +0000 2026', display_text_range: [0, [...text].length], entities: {}, ...legacy }, ...extra,
});

test('takes what a card shows', () => assert.deepEqual(plain(toCard(raw('hi'))), {
  id: '10', handle: 'Ann', name: 'Ann & co', verified: true, avatar: 'https://pbs.twimg.com/profile_images/1/a_200x200.jpg',
  time: Date.UTC(2026, 11, 18, 17, 17, 12), text: 'hi', whole: false, images: [], replyTo: null, replyingTo: null, attached: null, quote: null,
}));
test('links read as on X; media links, reply names and HTML codes are cleaned up', () => {
  const t = raw('@Bob 👍 R&amp;B https://t.co/aa https://t.co/pic', {
    display_text_range: [5, 30], in_reply_to_status_id_str: '9',
    entities: { urls: [{ url: 'https://t.co/aa', display_url: 'example.com/x…' }], media: [{ url: 'https://t.co/pic' }] },
  });
  const c = toCard(t);
  assert.equal(c.text, '👍 R&B example.com/x…');
  assert.equal(c.replyTo, '9');
});
test('long posts use their full text', () => {
  const note = { note_tweet_results: { result: { text: 'long https://t.co/b text', entity_set: { urls: [{ url: 'https://t.co/b', display_url: 'b.com' }] } } } };
  assert.equal(toCard(raw('long…', {}, { note_tweet: note })).text, 'long b.com text');
});
test('photos and video stills with their shape, videos with their length', () => {
  const media = (type, more) => ({ type, media_url_https: `https://pbs.twimg.com/media/${type}.jpg`, original_info: { width: 800, height: 600 }, ...more });
  assert.deepEqual(plain(toCard(raw('x', { extended_entities: { media: [media('photo'), media('video', { video_info: { duration_millis: 61_400 } }), media('animated_gif', { video_info: {} })] } })).images), [
    { url: 'https://pbs.twimg.com/media/photo.jpg?name=large', width: 800, height: 600, video: false },
    { url: 'https://pbs.twimg.com/media/video.jpg', width: 800, height: 600, video: true, ms: 61_400 },
    { url: 'https://pbs.twimg.com/media/animated_gif.jpg', width: 800, height: 600, video: true },
  ]);
});
test('a length reads as on a clock', () => {
  const { clock } = require('./load')(['background/cards.js'], ['clock']);
  assert.deepEqual([400, 9_000, 61_400, 600_000, 3_725_000].map(clock), ['0:00', '0:09', '1:01', '10:00', '1:02:05']);
});
test('a quoted post comes along once, and the link to it goes', () => {
  const q = raw('inner', {}, { rest_id: '5', quoted_status_result: { result: raw('deeper') } });
  const c = toCard(raw('look https://t.co/q', { entities: { urls: [{ url: 'https://t.co/q', display_url: 'x.com/i/status/5', expanded_url: 'https://x.com/i/status/5' }] } }, { quoted_status_result: { result: q } }));
  assert.equal(c.text, 'look');
  assert.equal(c.quote.text, 'inner');
  assert.equal(c.quote.quote, null);
});

// X keeps these apart from the text. Without them a picture of the post is just a name and a link.
const linked = (url, expanded) => ({ entities: { urls: [{ url, display_url: 'shown…', expanded_url: expanded ?? url }] } });
const preview = (name, values) => ({ card: { legacy: { name, binding_values: Object.entries(values).map(([key, v]) => ({ key, value: typeof v === 'string' ? { string_value: v } : { image_value: v } })) } } });
const pic = { url: 'https://pbs.twimg.com/card_img/1/a?format=jpg&name=800x419', width: 800, height: 419 };
test('an article brings its title, first lines and cover', () => {
  const article = { article_results: { result: { title: 'How', preview_text: 'It began', cover_media: { media_info: { original_img_url: 'https://pbs.twimg.com/media/c.jpg', original_img_width: 2250, original_img_height: 900 } } } } };
  const c = toCard(raw('https://t.co/a', linked('https://t.co/a', 'http://x.com/i/article/5'), { article }));
  assert.equal(c.text, '');
  assert.deepEqual(plain(c.attached), { title: 'How', text: 'It began', site: 'Article on X', video: false, image: { url: 'https://pbs.twimg.com/media/c.jpg?name=medium', width: 2250, height: 900 } });
});
test('a link brings its preview, and goes from the end of the text only', () => {
  const card = preview('summary_large_image', { title: 'News', description: 'About it', vanity_url: 'example.com', card_url: 'https://t.co/a', photo_image_full_size_large: pic });
  const c = toCard(raw('read https://t.co/a', linked('https://t.co/a'), card));
  assert.equal(c.text, 'read');
  assert.deepEqual(plain(c.attached), { title: 'News', text: 'About it', site: 'example.com', video: false, image: pic });
  assert.equal(toCard(raw('https://t.co/a is odd', linked('https://t.co/a'), card)).text, 'shown… is odd');
});
test('live and outside videos show their still with a play button', () => {
  const live = toCard(raw('x', {}, preview('745291183405076480:broadcast', { broadcast_title: 'Flight', broadcast_thumbnail_large: pic }))).attached;
  assert.deepEqual([live.title, live.video, live.site], ['Flight', true, 'Live video on X']);
  assert.equal(toCard(raw('x', {}, preview('player', { title: 'Song', player_image_large: pic, vanity_url: 'youtube.com' }))).attached.video, true);
});
test('a poll brings its choices', () => {
  const poll = (a, b) => toCard(raw('x', {}, preview('poll2choice_text_only', { choice1_label: 'Yes', choice2_label: 'No', choice1_count: a, choice2_count: b }))).attached.text;
  assert.equal(poll('30', '10'), 'Yes: 75%\nNo: 25%');
  assert.equal(poll('0', '0'), 'Yes\nNo');
});
test('unknown previews are left out, and never break the post', () => {
  assert.equal(toCard(raw('x', {}, preview('something_new', { a: 'b' }))).attached, null);
  assert.equal(toCard(raw('x', {}, { card: { legacy: { name: 'x', binding_values: {} } } })).attached, null);
});

test('a very long text is spread over parts that can be read, losing nothing', () => {
  const { splitLong } = require('./load')(['background/feed.js', 'background/cards.js'], ['splitLong']);
  const card = text => ({ id: '1', text, images: ['photo'], quote: 'q', attached: null });
  assert.equal(splitLong(card('short')).length, 1);
  for (const text of ['word '.repeat(5000).trim(), 'x\n'.repeat(3000).trim(), '漢'.repeat(9000)]) {
    const parts = splitLong(card(text));
    assert.ok(parts.length > 3 && parts.length < 80, String(parts.length));
    assert.equal(parts.map(p => p.text).join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
    assert.deepEqual(parts.map(p => p.images.length + (p.quote ? 1 : 0)), [...Array(parts.length - 1).fill(0), 2]);   // they come last, as on X
  }
});
test('an image that never answers or fails once does not hold up the picture', async () => {
  let n = 0, signals = 0;
  const { inline } = require('./load')(['background/feed.js', 'background/cards.js'], ['inline'], {
    AbortSignal: { timeout: ms => { assert.ok(ms <= 20_000); signals++; return {}; } },
    fetch: async () => { if (!n++) throw new Error('timed out'); return { ok: true, blob: async () => 'B' }; },
    FileReader: class { readAsDataURL(b) { this.result = 'data:' + b; setTimeout(() => this.onload()); } },
  });
  assert.equal(await inline('https://pbs.twimg.com/a.jpg'), 'data:B');
  assert.deepEqual([n, signals], [2, 2]);
  assert.equal(await inline(null), null);
});

const posts = list => new Map(list.map(([id, handle, replyTo]) => [id, { id, handle, card: { id, handle, replyTo } }]));
const thread = (all, id) => threadOf(all.get(id), all).map(c => c.id).join();
test('a thread is what came before, the post, and the author\'s own follow-ups', () => {
  const all = posts([['1', 'Ann', null], ['2', 'Bob', '1'], ['3', 'Cy', '2'], ['4', 'Dee', '3'], ['5', 'Cy', '3'], ['6', 'cy', '5'], ['7', 'Bob', '6']]);
  assert.equal(thread(all, '3'), '1,2,3,5,6');
  assert.equal(thread(all, '1'), '1');
});
test('a missing or circular reply link just ends the thread', () => {
  assert.equal(thread(posts([['2', 'Bob', '1']]), '2'), '2');
  assert.equal(thread(posts([['1', 'Bob', '2'], ['2', 'Bob', '1']]), '2').split(',').length, 2);
});
test('threads stop at 20 posts each way', () => {
  const all = posts(Array.from({ length: 100 }, (_, i) => [String(i), 'Ann', i ? String(i - 1) : null]));
  assert.equal(threadOf(all.get('50'), all).length, 41);
});

const { versionFor, photoRows } = require('./load')(['background/feed.js', 'background/cards.js', 'background/combine.js'], ['versionFor', 'photoRows']);
test('picks the best version up to 1080p, or the smallest there is', () => {
  const file = (...sizes) => ({ versions: sizes.map(s => ({ url: `https://x/${s}/v.mp4` })) });
  assert.match(versionFor(file('3840x2160', '1920x1080', '1280x720')).url, /1920x1080/);
  assert.match(versionFor(file('1080x1920', '320x568')).url, /1080x1920/);
  assert.match(versionFor(file('3840x2160', '2560x1440')).url, /2560x1440/);
  assert.equal(versionFor({ versions: [{ url: 'https://x/G.mp4' }] }).url, 'https://x/G.mp4');
});
test('photos are laid out whole, in the order of the post, so that the smallest is as large as can be', () => {
  const rows = (...ratios) => plain(photoRows(ratios));
  assert.deepEqual(rows(1.5), [[0]]);
  assert.deepEqual(rows(16 / 9, 16 / 9), [[0], [1]], 'wide ones below each other');
  assert.deepEqual(rows(.5, .5), [[0, 1]], 'tall ones beside each other');
  for (const four of [[.75, 1.33, 1, 1.78], [.46, .46, .46, .46], [3, 3, 3, 3]]) assert.deepEqual(rows(...four).flat(), [0, 1, 2, 3]);
});

test('threads are split into pictures of a readable height, whole posts only', () => {
  const { pagesOf } = require('./load')(['background/cards.js'], ['pagesOf']);
  assert.deepEqual(plain(pagesOf([500, 900, 700, 5000, 100, 100])), [[0, 1], [2], [3], [4, 5]]);
  assert.deepEqual(plain(pagesOf([100])), [[0]]);
});
test('a card says whom it answers, and copes with links and dates that look different', () => {
  const t = { rest_id: '1', core: { user_results: { result: { rest_id: 'u', core: { screen_name: 'Ann' } } } }, legacy: { full_text: 'a https://t.co/q https://t.co/x', in_reply_to_status_id_str: '9', in_reply_to_screen_name: 'Bob',
    entities: { urls: [{ url: 'https://t.co/q', expanded_url: 'https://x.com/Z/status/2?s=20' }, { url: 'https://t.co/x', display_url: 'a.b/$&' }] } },
    quoted_status_result: { result: { rest_id: '2', core: { user_results: { result: { rest_id: 'z', core: { screen_name: 'Z' } } } }, legacy: { full_text: 'q' } } } };
  const card = toCard(t);
  assert.deepEqual([card.text, card.replyingTo, card.time], ['a  a.b/$&', 'Bob', null]);
});

test('all images of a post load at the same time', async () => {
  let now = 0, most = 0;
  const node = () => ({ style: {}, append() {}, prepend() {} });
  const { cardBody } = require('./load')(['background/feed.js', 'background/cards.js'], ['cardBody'], {
    AbortSignal: { timeout() {} }, document: { createElement: node },
    fetch: async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 10)); now--; return { ok: false }; },
  });
  const card = quote => ({ handle: 'a', name: 'A', avatar: 'a', text: '', images: [{ url: 'b' }, { url: 'c' }], attached: { image: { url: 'd' } }, quote });
  await cardBody(card(card(null)), false);
  assert.equal(most, 8);
});
