'use strict';
const test = require('node:test'), assert = require('node:assert');
const plainLoad = require('./load');
const load = (files, names, globals) => plainLoad(files, names, { MutationObserver: class { observe() {} disconnect() {} }, ...globals });

test('the page script keeps asking when the background is not up yet', async () => {
  let asked = 0, observing = false;
  const sendMessage = async () => { if (++asked < 3) throw new Error('Receiving end does not exist'); return { enabled: true, cleanup: {} }; };
  const stub = { addEventListener() {}, createElement: () => ({}), head: { append() {} }, body: {}, querySelector: () => null, querySelectorAll: () => [] };
  load(['content/feed.js'], ['start'], {
    browser: { runtime: { sendMessage, onMessage: { addListener() {} } } }, document: stub, location: { pathname: '/home' },
    addEventListener() {}, cleanUp() {}, setTimeout: f => setTimeout(f, 1), MutationObserver: class { observe() { observing = true; } disconnect() {} },
  });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(observing, true);
});

test('posts are hidden on the feed, search and replies only', () => {
  const location = {};
  const { hidesHere } = load(['content/feed.js'], ['hidesHere'], { browser: { runtime: { sendMessage: () => new Promise(() => {}) } }, addEventListener() {}, location });
  const at = p => { location.pathname = p; return hidesHere(); };
  for (const p of ['/home', '/search', '/hashtag/cats', '/Ann/status/123']) assert.equal(at(p), true, p);
  // The composer and the photo viewer lie over a page, so the page behind them counts.
  const over = (page, overlay) => { at(page); return at(overlay); };
  assert.deepEqual([over('/home', '/compose/post'), over('/Ann', '/compose/post'), over('/Ann', '/Ann/status/1/photo/1'), over('/home', '/Ann/status/1/video/1')], [true, false, false, true]);
  for (const p of ['/i/bookmarks', '/i/lists/5', '/Ann', '/Ann/likes', '/searchlight', '/homer']) assert.equal(at(p), false, p);
});

test('hiding For You leaves the toolbar of the post box alone: X marks that as a list of tabs too', () => {
  const { cleanupCss } = load(['content/cleanup.js'], ['cleanupCss']);
  assert.match(cleanupCss({ hideForYouTab: true }), /:first-child:has\(\[role="tab"\]\) \{ display: none/);
});

test('in a conversation, what the opened post answers stays', () => {
  const location = { pathname: '/Ann/status/3' };
  const { spared } = load(['content/feed.js'], ['spared'], { browser: { runtime: { sendMessage: () => new Promise(() => {}) } }, addEventListener() {}, location });
  assert.deepEqual(['1', '3', '4'].map(id => spared(id, ['1', '3', '4'])), [true, true, false]);
  assert.equal(spared('4', ['4']), false);   // scrolled down
  location.pathname = '/home';
  assert.equal(spared('1', ['1', '3']), false);
  assert.equal(spared('1', ['1', undefined, '3']), false);   // an ad without a time
  location.pathname = '/Ann/status/3/photo/1';   // a photo opened over the feed
  assert.equal(spared('1', ['1', '3']), false);
});
