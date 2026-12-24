'use strict';
const test = require('node:test'), assert = require('node:assert');
const get = fetch => require('./load')(['background/feed.js', 'background/cards.js', 'background/mp4.js', 'background/combine.js'], ['loadVideo', 'cut', 'quietFirst', 'secondsFor'], { fetch, AbortController, Blob, setInterval, clearInterval, Date, Uint8Array });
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
test('text around a playing video stays short, in lines too', () => {
  const { cut } = get();
  assert.equal(cut('short', 2), 'short');
  assert.ok(cut('word '.repeat(500), 2).length < 95);
  assert.equal(cut('x\n'.repeat(200), 2), 'x\nx…');
  assert.equal(cut(null, 2), '');
});
test('silence in front of the sound is sound itself, in whole pieces, and tells how long it really is', () => {
  const { quietFirst } = get();
  // As in X's files: [size]['mp4a'] … [size]['esds'] version, 03 length ES flags, 04 length (13 bytes), 05 length settings.
  const format = channels => Uint8Array.of(...Array(36).fill(0), 0, 0, 0, 39, ...Buffer.from('esds'), 0, 0, 0, 0, 3, 25, 0, 1, 0, 4, 17, 64, 21, 0, 0, 0, 0, 1, 244, 0, 0, 1, 244, 0, 5, 2, 0x12, channels << 3, 6, 1, 2);
  const sound = channels => ({ scale: 44_100, start: -.02, format: format(channels), samples: [{ data: Uint8Array.of(9), key: true, ticks: 1024 }] });
  const { audio, seconds } = quietFirst(sound(2), 3);
  assert.equal(audio.samples.length, 130); assert.equal(audio.samples.at(-1).data[0], 9);
  assert.ok(Math.abs(seconds - 129 * 1024 / 44_100) < 1e-9 && audio.start === -.02);
  assert.notDeepEqual([...quietFirst(sound(1), 3).audio.samples[0].data], [...audio.samples[0].data]);
  const six = quietFirst(sound(6), 3);
  assert.deepEqual([six.audio.samples.length, six.audio.start, six.seconds], [1, 2.98, 3], 'the file says so instead');
  assert.deepEqual([quietFirst(null, 3).audio, quietFirst(null, 3).seconds], [null, 3]);
});
test('a page stays long enough to be read, but nobody waits long', () => {
  const { secondsFor } = get();
  assert.equal(secondsFor([{ letters: 5 }]), 2.5);
  assert.equal(secondsFor([{ letters: 5000 }, { letters: 0, photo: true }]), 7);
});
