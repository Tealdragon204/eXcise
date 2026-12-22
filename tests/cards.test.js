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
  time: Date.UTC(2026, 11, 18, 17, 17, 12), text: 'hi', images: [], replyTo: null, replyingTo: null, quote: null,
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
test('photos and video stills with their shape', () => {
  const media = type => ({ type, media_url_https: `https://pbs.twimg.com/media/${type}.jpg`, original_info: { width: 800, height: 600 } });
  assert.deepEqual(plain(toCard(raw('x', { extended_entities: { media: [media('photo'), media('video')] } })).images), [
    { url: 'https://pbs.twimg.com/media/photo.jpg?name=medium', width: 800, height: 600, video: false },
    { url: 'https://pbs.twimg.com/media/video.jpg?name=medium', width: 800, height: 600, video: true },
  ]);
});
test('a quoted post comes along once, and the link to it goes', () => {
  const q = raw('inner', {}, { rest_id: '5', quoted_status_result: { result: raw('deeper') } });
  const c = toCard(raw('look https://t.co/q', { entities: { urls: [{ url: 'https://t.co/q', display_url: 'x.com/i/status/5', expanded_url: 'https://x.com/i/status/5' }] } }, { quoted_status_result: { result: q } }));
  assert.equal(c.text, 'look');
  assert.equal(c.quote.text, 'inner');
  assert.equal(c.quote.quote, null);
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

const { cardWithHole, versionFor } = require('./load')(['background/combine.js'], ['cardWithHole', 'versionFor']);
test('the video takes the place of its own still, in the post or the quoted one', () => {
  const card = { id: '1', images: ['a', 'b', 'c'].map(url => ({ url })), quote: { id: '2', images: [{ url: 'q' }], quote: null } };
  assert.deepEqual(plain(cardWithHole(card, { id: '1', media: 1 })).images, [{ url: 'b', hole: true }]);
  const q = plain(cardWithHole(card, { id: '2', media: 0 }));
  assert.deepEqual([q.images.length, q.quote.images], [3, [{ url: 'q', hole: true }]]);
});
test('picks the best version up to 720p, or the smallest there is', () => {
  const file = (...sizes) => ({ versions: sizes.map(s => ({ url: `https://x/${s}/v.mp4` })) });
  assert.match(versionFor(file('1920x1080', '720x1280', '320x568')).url, /720x1280/);
  assert.match(versionFor(file('3840x2160', '1920x1080')).url, /1920x1080/);
  assert.equal(versionFor({ versions: [{ url: 'https://x/G.mp4' }] }).url, 'https://x/G.mp4');
});

test('threads are split into pictures of a readable height, whole posts only', () => {
  const { pagesOf } = require('./load')(['background/cards.js'], ['pagesOf']);
  assert.deepEqual(plain(pagesOf([500, 900, 700, 5000, 100, 100])), [[0, 1], [2], [3], [4, 5]]);
  assert.deepEqual(plain(pagesOf([100])), [[0]]);
});
test('long text is cut in videos', () => {
  const { shorten } = require('./load')(['background/combine.js'], ['shorten']);
  assert.equal(shorten('short'), 'short');
  const s = shorten('word '.repeat(300));
  assert.ok(s.length <= 501 && s.endsWith('word…'), s.slice(-10));
});
test('a card says whom it answers, and copes with links and dates that look different', () => {
  const t = { rest_id: '1', core: { user_results: { result: { rest_id: 'u', core: { screen_name: 'Ann' } } } }, legacy: { full_text: 'a https://t.co/q https://t.co/x', in_reply_to_status_id_str: '9', in_reply_to_screen_name: 'Bob',
    entities: { urls: [{ url: 'https://t.co/q', expanded_url: 'https://x.com/Z/status/2?s=20' }, { url: 'https://t.co/x', display_url: 'a.b/$&' }] } },
    quoted_status_result: { result: { rest_id: '2', core: { user_results: { result: { rest_id: 'z', core: { screen_name: 'Z' } } } }, legacy: { full_text: 'q' } } } };
  const card = toCard(t);
  assert.deepEqual([card.text, card.replyingTo, card.time], ['a  a.b/$&', 'Bob', null]);
});
