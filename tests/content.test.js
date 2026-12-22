'use strict';
const test = require('node:test'), assert = require('node:assert');
const load = require('./load');

test('the page script keeps asking when the background is not up yet', async () => {
  let asked = 0, observing = false;
  const sendMessage = async () => { if (++asked < 3) throw new Error('Receiving end does not exist'); return { enabled: true, cleanup: {} }; };
  const stub = { createElement: () => ({}), head: { append() {} }, body: {}, querySelector: () => null, querySelectorAll: () => [] };
  load(['content/feed.js'], ['start'], {
    browser: { runtime: { sendMessage, onMessage: { addListener() {} } } }, document: stub, location: { pathname: '/home' },
    addEventListener() {}, cleanUp() {}, setTimeout: f => setTimeout(f, 1), MutationObserver: class { observe() { observing = true; } },
  });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(observing, true);
});

test('posts are hidden on the feed, search and replies only', () => {
  const location = {};
  const { hidesHere } = load(['content/feed.js'], ['hidesHere'], { browser: { runtime: { sendMessage: () => new Promise(() => {}) } }, addEventListener() {}, location });
  const at = p => { location.pathname = p; return hidesHere(); };
  for (const p of ['/home', '/search', '/hashtag/cats', '/Ann/status/123']) assert.equal(at(p), true, p);
  for (const p of ['/i/bookmarks', '/i/lists/5', '/Ann', '/Ann/likes', '/searchlight', '/homer']) assert.equal(at(p), false, p);
});
