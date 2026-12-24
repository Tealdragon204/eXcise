'use strict';
const test = require('node:test'), assert = require('node:assert'), { strip } = require('../tools/report'), { postData } = require('./firefox/pretend-x');

test('a report kept as a test says nothing about anybody', () => {
  const post = { id: '2135391832578126157', handle: 'Real_Person', name: 'Really Me', verified: true, text: 'My secret words about London', replies: 1234, media: ['video'], quotes: { id: '2135391832578126158', handle: 'Other_One', name: 'Other', text: 'more words' } };
  const x = { site: 'new', follows: new Set() }, about = { known: true, source: 'India App Store', basedIn: 'India', country: 'India', region: 'South Asia' };
  const kept = strip({ said: 'about Real_Person', post: { id: post.id }, accounts: { Real_Person: about, Other_One: about }, fromX: { op: 'HomeTimeline', item: { tweet_results: { result: postData(post, x) } } }, notes: [{ what: 'x', detail: 'Real_Person' }],
    settings: { action: 'hide', blocked: { India: 'all', Kenya: 'mute' }, whitelist: ['Other_One'], whitelisted: 9, hiddenMedia: [], topics: [{ name: 'My own', scope: 'everyone', words: ['private matter'] }] } });
  assert.doesNotMatch(JSON.stringify(kept), /real_person|really|other_one|secret|London|2135391832578126|Kenya|private|My own|1234/i);
  const t = kept.fromX.item.tweet_results.result;
  assert.deepEqual([t.rest_id, t.core.user_results.result.core.screen_name, kept.settings.whitelist[0], kept.settings.blocked], [kept.post.id, 'person1', t.quoted_tweet_results.result.core.user_results.result.core.screen_name, { India: 'all' }]);
  assert.equal(t.counts.reply_count, 1200);
});
