'use strict';
const test = require('node:test'), assert = require('node:assert');
const get = fetch => require('./load')(['background/feed.js', 'background/cards.js', 'background/mp4.js', 'background/combine.js'], ['loadVideo', 'shorten'], { fetch, AbortController, Blob, setInterval, clearInterval, Date, Uint8Array });
const body = (...chunks) => ({ ok: true, body: (async function* () { yield* chunks; })() });
// Sends one piece and then nothing more, until the request is given up.
const stalls = async (url, { signal }) => ({ ok: true, body: (async function* () { yield Uint8Array.of(1); await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))); })() });

test('loads a video in pieces', async () => {
  const { loadVideo } = get(async () => body(Uint8Array.of(1, 2), Uint8Array.of(3)));
  assert.deepEqual([...await loadVideo('u', () => false)], [1, 2, 3]);
});
test('a video that stops coming in is given up, so it cannot hold up the next ones', { timeout: 3000 }, async () => {
  await assert.rejects(get(stalls).loadVideo('u', () => false, 300), /stopped loading/);
});
test('stopping works while the video still loads', { timeout: 3000 }, async () => {
  let stop = false; setTimeout(() => { stop = true; }, 100);
  await assert.rejects(get(stalls).loadVideo('u', () => stop), /canceled/);
});
test('refused videos say so', async () => assert.rejects(get(async () => ({ ok: false, status: 403 })).loadVideo('u', () => false), /403/));
test('text next to a video stays short, in lines too, or the video would be tiny', () => {
  const { shorten } = get();
  assert.equal(shorten('short'), 'short');
  const long = 'A paragraph of a long post, about as wide as this one here.\n\n'.repeat(15);   // some 900 letters
  assert.equal(shorten(long), long);
  assert.ok(shorten('word '.repeat(5000)).length < 2600);
  assert.ok(shorten('x\n'.repeat(200)).split('\n').length <= 44);
  assert.match(shorten('x\n'.repeat(200)), /…$/);
});
