'use strict';
const test = require('node:test'), assert = require('node:assert');
const { readPosts, filterFeed } = require('./load')(['background/feed.js'], ['readPosts', 'filterFeed']);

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
  assert.deepEqual({ ...p }, { id: '1', handle: 'Ann', userId: 'u-Ann', following: true, text: 'hi' });
});
test('a repost is judged by its original author', () => {
  const orig = tweet('2', 'Bob', 'original');
  const posts = readPosts(home(entry(tweet('1', 'Ann', 'RT @Bob', { following: true }, { retweeted_status_result: { result: orig } }))));
  assert.deepEqual(posts.map(p => [p.id, p.handle, p.following]), [['2', 'Bob', false]]);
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
