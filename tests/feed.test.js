'use strict';
const test = require('node:test'), assert = require('node:assert');
const { readPosts, filterFeed, videoAlone, toPost } = require('./load')(['background/feed.js'], ['readPosts', 'filterFeed', 'videoAlone', 'toPost']);

// Shapes copied from live X on 2026-12-22.
const user = (handle, following = false) => ({ result: { __typename: 'User', rest_id: 'u-' + handle, core: { screen_name: handle }, relationship_perspectives: { following } } });
const tweet = (id, handle, text, extra = {}, legacy = {}) => ({ __typename: 'Tweet', rest_id: id, core: { user_results: user(handle, extra.following) }, legacy: { full_text: text, ...legacy }, ...extra.fields });
const item = result => ({ __typename: 'TimelineTweet', itemType: 'TimelineTweet', tweet_results: { result } });
const entry = t => ({ entryId: 'tweet-' + t.rest_id, content: { itemContent: item(t) } });
const cursor = side => ({ entryId: `cursor-${side}-1`, content: { cursorType: side } });
const home = (...entries) => ({ data: { home: { home_timeline_urt: { instructions: [{ type: 'TimelineAddEntries', entries }] } } } });
const ids = j => j.data.home.home_timeline_urt.instructions[0].entries.map(e => e.entryId);

test('reads id, handle, following and text', () => {
  const [p] = readPosts(home(entry(tweet('1', 'Ann', 'hi', { following: true }))));
  const { card, ...rest } = p;
  assert.deepEqual(rest, { id: '1', handle: 'Ann', userId: 'u-Ann', following: true, sensitive: false, location: '', replies: 0, likes: 0, text: 'hi', files: [], media: [] });
});
test('reads reply and like counts, of the original for a repost', () => {
  const orig = tweet('2', 'Bob', 'original', {}, { reply_count: 30, favorite_count: 40 });
  const posts = readPosts(home(entry(tweet('1', 'Ann', 'RT @Bob', {}, { reply_count: 0, favorite_count: 0, retweeted_status_result: { result: orig } }))));
  assert.deepEqual([posts[0].replies, posts[0].likes], [30, 40]);
});
test('a repost is judged by its original author', () => {
  const orig = tweet('2', 'Bob', 'original');
  const posts = readPosts(home(entry(tweet('1', 'Ann', 'RT @Bob', { following: true }, { retweeted_status_result: { result: orig } }))));
  assert.deepEqual(posts.map(p => [p.id, p.handle, p.following]), [['2', 'Bob', false]]);
});
test('reads which photos, videos and GIFs a post shows, also in the post it quotes', () => {
  const m = (id_str, type) => ({ id_str, type, media_url_https: 'https://x/' + id_str }), quoted = tweet('2', 'Bob', 'y', {}, { extended_entities: { media: [m('9', 'animated_gif')] } });
  const [p] = readPosts(home(entry(tweet('1', 'Ann', 'x', { fields: { quoted_status_result: { result: quoted } } }, { extended_entities: { media: [m('7', 'video'), m('8', 'photo')] } }))));
  assert.deepEqual(p.media, [{ id: '7', kind: 'video' }, { id: '8', kind: 'photo' }, { id: '9', kind: 'GIF' }]);
});
test('reads who wrote the quoted post', () => {
  const quoted = tweet('2', 'Bob', 'theirs', {}, { reply_count: 5, favorite_count: 6 });
  const [p] = readPosts(home(entry(tweet('1', 'Ann', 'mine', { following: true, fields: { quoted_status_result: { result: quoted } } }))));
  assert.equal(p.text, 'mine\ntheirs');
  assert.deepEqual([p.quoted.id, p.quoted.handle, p.quoted.userId, p.quoted.following, p.quoted.text, p.quoted.replies, p.quoted.likes], ['2', 'Bob', 'u-Bob', false, 'theirs', 5, 6]);
  assert.equal(readPosts(home(entry(quoted)))[0].quoted, undefined);
});
test('unwraps limited-visibility posts', () =>
  assert.equal(readPosts(home(entry({ ...{ rest_id: 'x' }, __typename: 'TweetWithVisibilityResults', tweet: tweet('3', 'Cat', 'hey') })))[0].handle, 'Cat'));
test('uses the full text of long posts and includes quoted text', () => {
  const long = tweet('4', 'Dee', 'short…', { fields: {
    note_tweet: { note_tweet_results: { result: { text: 'the whole long text' } } },
    quoted_status_result: { result: tweet('5', 'Eve', 'quoted words') } } });
  assert.equal(readPosts(home(entry(long)))[0].text, 'the whole long text\nquoted words');
});
test('decodes HTML entities so topics can match them', () =>
  assert.equal(readPosts(home(entry(tweet('6', 'F', 'R&amp;B &lt;3'))))[0].text, 'R&B <3'));
test('ignores deleted posts and unknown entries', () =>
  assert.deepEqual([...readPosts(home({ entryId: 'tweet-9', content: { itemContent: item(undefined) } }, { entryId: 'who-to-follow-1', content: { items: [{ item: { itemContent: { user_results: {} } } }] } }, cursor('bottom')))], []));

test('removes rejected posts and keeps cursors', () => {
  const j = home(cursor('top'), entry(tweet('1', 'A', 'x')), entry(tweet('2', 'B', 'y')), cursor('bottom'));
  assert.equal(filterFeed(j, 'HomeTimeline', p => p.handle !== 'A'), 1);
  assert.deepEqual([...ids(j)], ['cursor-top-1', 'tweet-2', 'cursor-bottom-1']);
});
// Seen live: a batch without posts makes X show "Welcome to X!" and never load more. The page script hides the one left.
test('one post stays when every post is rejected, so X keeps loading', () => {
  const j = home(cursor('top'), entry(tweet('1', 'A', 'x')), entry(tweet('2', 'B', 'y')), cursor('bottom'));
  assert.equal(filterFeed(j, 'HomeTimeline', () => false), 1);
  assert.deepEqual([...ids(j)], ['cursor-top-1', 'tweet-2', 'cursor-bottom-1']);
  const t = home({ ...thread('a', tweet('3', 'C', 'x'), tweet('4', 'C', 'y')), entryId: 'home-conversation-1' }, cursor('bottom'));
  filterFeed(t, 'HomeTimeline', () => false);
  assert.equal(readPosts(t).length, 2);
});
test('one post stays when every post arrives as a module item and all are rejected', () => {
  const j = home(cursor('bottom'));
  j.data.home.home_timeline_urt.instructions.push({ type: 'TimelineAddToModule', moduleItems: [{ item: entry(tweet('1', 'A', 'x')).content }, { item: entry(tweet('2', 'B', 'y')).content }] });
  assert.equal(filterFeed(j, 'HomeTimeline', () => false), 1);
  assert.equal(readPosts(j).length, 1);
});
const thread = (id, ...tweets) => ({ entryId: 'conversationthread-' + id, content: { items: tweets.map(t => ({ entryId: `conversationthread-${id}-tweet-${t.rest_id}`, item: { itemContent: item(t) } })) } });
const detail = (...entries) => ({ data: { threaded_conversation_with_injections_v2: { instructions: [{ type: 'TimelineClearCache' }, { type: 'TimelineAddEntries', entries }] } } });
test('in replies: the opened post stays, bad replies go, empty threads are dropped', () => {
  const j = detail(entry(tweet('1', 'Bad', 'opened')), thread('a', tweet('2', 'Bad', 'r')), thread('b', tweet('3', 'Good', 'r'), tweet('4', 'Bad', 'r')), cursor('bottom'));
  assert.equal(filterFeed(j, 'TweetDetail', p => p.handle !== 'Bad'), 2);
  const entries = j.data.threaded_conversation_with_injections_v2.instructions[1].entries;
  assert.deepEqual(entries.map(e => e.entryId), ['tweet-1', 'conversationthread-b', 'cursor-bottom-1']);
  assert.equal(entries[1].content.items.length, 1);
});
test('a "show more replies" cursor inside a thread does not keep an otherwise empty thread', () => {
  const t = thread('a', tweet('2', 'Bad', 'r'));
  t.content.items.push({ entryId: 'conversationthread-a-cursor-showmore-1', item: { itemContent: { itemType: 'TimelineTimelineCursor' } } });
  const j = detail(t);
  filterFeed(j, 'TweetDetail', () => false);
  assert.equal(j.data.threaded_conversation_with_injections_v2.instructions[1].entries.length, 0);
});
test('replies loaded by "show more" arrive as module items and are filtered too', () => {
  const t = thread('a', tweet('2', 'Bad', 'r'), tweet('3', 'Good', 'r'));
  const j = { data: { x: { instructions: [{ type: 'TimelineAddToModule', moduleItems: t.content.items }] } } };
  assert.equal(filterFeed(j, 'TweetDetail', p => p.handle !== 'Bad'), 1);
  assert.equal(j.data.x.instructions[0].moduleItems.length, 1);
});
test('data without a timeline is left alone', () => assert.equal(filterFeed({ errors: [] }, 'HomeTimeline', () => false), 0));

const mp4 = (size, bitrate) => ({ content_type: 'video/mp4', bitrate, url: `https://cdn.example/vid/avc1/${size}/x.mp4?tag=29` });
const video = (...variants) => ({ type: 'video', video_info: { duration_millis: 30_000, variants: [{ content_type: 'application/x-mpegURL', url: 'https://cdn.example/x.m3u8' }, ...variants] } });
const gif = { type: 'animated_gif', video_info: { variants: [{ content_type: 'video/mp4', bitrate: 0, url: 'https://cdn.example/tweet_video/G.mp4' }] } };
const withMedia = (id, handle, media, fields) => tweet(id, handle, 'x', { fields }, { extended_entities: { media } });
const files = t => readPosts(home(entry(t)))[0].files, alone = t => files(t).map(f => ({ ...videoAlone(f) }));

test('a video by itself is the best there is; the others are only for when the server refuses it', () =>
  assert.deepEqual(alone(withMedia('7', 'Ann', [video(mp4('480x270', 256_000), mp4('720x1280', 2_176_000))])), [
    { text: 'Video', urls: ['https://cdn.example/vid/avc1/720x1280/x.mp4?tag=29', 'https://cdn.example/vid/avc1/480x270/x.mp4?tag=29'], filename: 'Ann-7.mp4' },
  ]));
test('several videos in one post, and one in a quoted post, get names of their own', () => {
  const quoted = withMedia('5', 'Bob', [gif]);
  assert.deepEqual(alone(withMedia('9', 'Ann', [{ type: 'photo' }, gif, gif], { quoted_status_result: { result: quoted } })).map(c => [c.text, c.filename]),
    [['GIF', 'Ann-9.mp4'], ['GIF', 'Ann-9-2.mp4'], ['GIF', 'Bob-5.mp4']]);
});
test('a video is known by the name of its still, as its player on the page shows it', () => {
  const key = url => files(withMedia('1', 'A', [{ ...video(mp4('1x1', 1)), media_url_https: url }]))[0].key;
  assert.equal(key('https://pbs.twimg.com/amplify_video_thumb/2135/img/3AazZT0u9Zks_-q0.jpg'), '3AazZT0u9Zks_-q0');
  assert.equal(key('https://pbs.twimg.com/amplify_video_thumb/2135/img/3AazZT0u9Zks_-q0?format=jpg&name=small'), '3AazZT0u9Zks_-q0');
  assert.equal(key(undefined), null);
});
test('anything that is not an https MP4 link is left out', () => {
  assert.deepEqual(alone(withMedia('1', 'A', [video()])), []);
  assert.deepEqual(alone(withMedia('1', 'A', [video({ content_type: 'video/mp4', bitrate: 1, url: 'http://cdn.example/x.mp4' })])), []);
  assert.deepEqual(alone(withMedia('1', 'A', [{ type: 'video' }])), []);
});
test('finds videos that X keeps in a card instead of the post, as in ads', () => {
  const m = { type: 'video', media_url_https: 'https://pbs.twimg.com/a.jpg', video_info: { duration_millis: 5, variants: [{ content_type: 'video/mp4', bitrate: 1, url: 'https://cdn.example/a.mp4' }] } };
  const t = { rest_id: '1', core: { user_results: { result: { core: { screen_name: 'Ann' } } } }, legacy: { full_text: 'x' }, card: { legacy: { name: 'unified_card', binding_values: [{ key: 'unified_card', value: { string_value: JSON.stringify({ media_entities: { 'm1': m } }) } }] } } };
  const p = toPost({ tweet_results: { result: t } });
  assert.equal(p.files[0].versions[0].url, 'https://cdn.example/a.mp4');
  assert.equal(p.card.images.length, 1);
  t.card.legacy.binding_values[0].value.string_value = 'not json';
  assert.equal(toPost({ tweet_results: { result: t } }).files.length, 0);
});

// X's rebuilt site renames most of a post's fields. Shapes copied from it on 2026-12-22.
const fresh = (id, handle, text, more = {}) => ({ __typename: 'Tweet', rest_id: id,
  core: { user_results: { result: { __typename: 'User', rest_id: 'u-' + handle, core: { screen_name: handle, name: handle + '!' }, relationship_perspectives: { following: false }, verification: { is_blue_verified: true }, location: { location: 'Oslo' } } } },
  counts: { favorite_count: 40, reply_count: 30 }, details: { full_text: text, created_at_ms: 1797952061000, display_text_range: [0, [...text].length] },
  legacy: { possibly_sensitive: true, entities: { urls: [], media: [] } }, ...more });
const freshEntry = t => ({ entry_id: 'tweet-' + t.rest_id, content: { __typename: 'TimelineTimelineItem', itemContent: item(t) } });
const freshHome = (...entries) => ({ data: { home: { home_timeline_urt: { instructions: [{ __typename: 'TimelineAddEntries', entries }] } } } });
const film = { type: 'video', media_url_https: 'https://pbs.twimg.com/a.jpg', original_info: { width: 720, height: 405 }, video_info: { duration_millis: 1000, variants: [{ content_type: 'video/mp4', bitrate: 5, url: 'https://video.twimg.com/a.mp4' }] } };

test('new site: reads a post like the old one', () => {
  const [{ card, files, media, ...p }] = readPosts(freshHome(freshEntry(fresh('1', 'Ann', 'hi &amp; bye', { media_entities2: [film] }))));
  assert.deepEqual({ ...p }, { id: '1', handle: 'Ann', userId: 'u-Ann', following: false, sensitive: true, location: 'Oslo', replies: 30, likes: 40, text: 'hi & bye' });
  assert.equal(files[0].versions[0].url, 'https://video.twimg.com/a.mp4');
  assert.deepEqual([card.name, card.verified, card.time, card.images.length], ['Ann!', true, 1797952061000, 1]);
});
test('new site: reposts, quotes, long posts, links, replies and articles', () => {
  const quoted = fresh('5', 'Eve', 'quoted words');
  const full = fresh('2', 'Bob', 'see https://t.co/x https://t.co/pic', { quoted_tweet_results: { result: quoted }, reply_to_results: { rest_id: '9' }, reply_to_user_results: { result: { core: { screen_name: 'Zed' } } },
    url_entities: [{ url: 'https://t.co/x', display_url: 'site.org', expanded_url: 'https://site.org' }] });
  full.details.display_text_range = [0, 18];
  const [p] = readPosts(freshHome(freshEntry(fresh('1', 'Ann', 'RT', { legacy: { retweeted_status_results: { result: full } } }))));
  assert.deepEqual([p.id, p.handle, p.card.text, p.card.quote.text, p.card.replyTo, p.card.replyingTo], ['2', 'Bob', 'see site.org', 'quoted words', '9', 'Zed']);
  assert.match(p.text, /quoted words/);
  const long = fresh('3', 'Dee', 'short', { note_tweet: { note_tweet_results: { result: { text: 'the whole text' } } } });
  assert.equal(readPosts(freshHome(freshEntry(long)))[0].text, 'the whole text');
  const article = fresh('4', 'Art', 'x', { article: { article_results: { result: { title: 'T', cover_media_results: { result: { media_info: { original_img_url: 'https://pbs.twimg.com/c.jpg', original_img_width: 5, original_img_height: 4 } } } } } } });
  assert.match(readPosts(freshHome(freshEntry(article)))[0].card.attached.image.url, /c\.jpg/);
});
test('new site: removes posts, also from added modules, and "Who to follow"', () => {
  const { dropWhoToFollow } = require('./load')(['background/feed.js'], ['dropWhoToFollow']);
  const j = freshHome(freshEntry(fresh('1', 'A', 'x')), freshEntry(fresh('2', 'B', 'y')), { entry_id: 'who-to-follow-1', content: { items: [] } });
  j.data.home.home_timeline_urt.instructions.push({ __typename: 'TimelineAddToModule', module_items: [{ entry_id: 'm-1', item: { itemContent: item(fresh('3', 'A', 'z')) } }] });
  assert.equal(readPosts(j).length, 3);
  assert.equal(filterFeed(j, 'HomeTimeline', p => p.handle !== 'A'), 2);
  assert.equal(dropWhoToFollow(j), true);
  assert.deepEqual([...j.data.home.home_timeline_urt.instructions[0].entries.map(e => e.entry_id)], ['tweet-2']);
});
