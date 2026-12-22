'use strict';
const test = require('node:test'), assert = require('node:assert');
const { createGif } = require('./load')(['background/gif.js'], ['createGif'], { Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, Int32Array });

// Reads a GIF back the way a viewer does: returns { width, height, loops, frames: [{ delay, rgb }] }.
function read(b) {
  const u16 = at => b[at] | b[at + 1] << 8, width = u16(6), height = u16(8), out = { width, height, loops: false, frames: [] }, screen = new Uint8Array(width * height * 3);
  assert.equal(Buffer.from(b.slice(0, 6)).toString(), 'GIF89a');
  let at = 13, delay = 0, clear = -1;
  const blocks = () => { const data = []; while (b[at]) { data.push(...b.slice(at + 1, at + 1 + b[at])); at += 1 + b[at]; } at++; return data; };
  while (b[at] !== 0x3b) {
    if (b[at] === 0x21) {
      const label = b[at + 1];
      if (label === 0xf9) { delay = u16(at + 4); clear = b[at + 3] & 1 ? b[at + 6] : -1; }
      at += 2; const data = blocks();
      if (label === 0xff) out.loops = Buffer.from(data).toString('latin1').startsWith('NETSCAPE2.0');
      continue;
    }
    assert.equal(b[at], 0x2c);
    assert.deepEqual([u16(at + 1), u16(at + 3), u16(at + 5), u16(at + 7)], [0, 0, width, height]);
    const size = 2 << (b[at + 9] & 7), palette = b.slice(at + 10, at + 10 + size * 3);
    at += 10 + size * 3;
    const min = b[at++], data = blocks(), CLEAR = 1 << min, END = CLEAR + 1, pixels = [];
    let bits = min + 1, table = [], prev = null, acc = 0, have = 0;
    const reset = () => { table = Array.from({ length: CLEAR }, (_, i) => [i]); table.push(null, null); bits = min + 1; prev = null; };
    reset();
    for (const byte of data) {
      acc |= byte << have; have += 8;
      while (have >= bits) {
        const code = acc & (1 << bits) - 1; acc >>>= bits; have -= bits;
        if (code === CLEAR) { reset(); continue; }
        if (code === END) { have = 0; break; }
        const entry = table[code] ?? [...prev, prev[0]];
        for (const p of entry) pixels.push(p);
        if (prev && table.length < 4096) table.push([...prev, entry[0]]);
        if (table.length === 1 << bits && bits < 12) bits++;
        prev = entry;
      }
    }
    assert.equal(pixels.length, width * height);
    pixels.forEach((p, i) => { if (p !== clear) screen.set(palette.slice(p * 3, p * 3 + 3), i * 3); });
    out.frames.push({ delay, rgb: screen.slice() });
  }
  return out;
}
const frame = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set([...f(i % w, i / w | 0), 255], i * 4); return d; };
const worst = (rgba, rgb) => { let most = 0; for (let i = 0; i < rgb.length / 3; i++) for (let c = 0; c < 3; c++) most = Math.max(most, Math.abs(rgba[i * 4 + c] - rgb[i * 3 + c])); return most; };
const build = (w, h, list) => { const g = createGif(w, h); for (const [d, time] of list) g.add(d, time); return read(g.finish(list.at(-1)[1] + 100)); };

test('few colours come back almost exactly, and it loops', () => {
  const a = frame(30, 20, (x, y) => [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]][(x + y) % 4]), b = frame(30, 20, () => [10, 20, 30]);
  const g = build(30, 20, [[a, 0], [b, 100], [a, 250]]);
  assert.deepEqual([g.width, g.height, g.loops, g.frames.length], [30, 20, true, 3]);
  assert.deepEqual(g.frames.map(f => f.delay), [10, 15, 10]);   // hundredths of a second
  [a, b, a].forEach((f, i) => assert.ok(worst(f, g.frames[i].rgb) <= 8, `${i}: ${worst(f, g.frames[i].rgb)}`));
});
test('a photo keeps its look, with every size of code table', () => {
  const photo = t => frame(200, 150, (x, y) => [x * 1.2 + t, y * 1.6, (x * y / 60 + t) % 256]);
  const list = [[photo(0), 0], [photo(5), 40], [photo(60), 80]], g = build(200, 150, list);
  list.forEach(([f], i) => { let sum = 0; for (let p = 0; p < 30_000; p++) for (let c = 0; c < 3; c++) sum += Math.abs(f[p * 4 + c] - g.frames[i].rgb[p * 3 + c]); assert.ok(sum / 90_000 < 8, `frame ${i}: off by ${sum / 90_000}`); });
});
test('noise, which cannot be compressed, still reads back whole', () => {
  let s = 1; const rnd = () => (s = s * 16807 % 2147483647) % 256;
  const n = frame(120, 90, () => [rnd(), rnd(), rnd()]);
  assert.equal(build(120, 90, [[n, 0]]).frames.length, 1);
});
test('parts that do not move cost almost nothing', () => {
  const back = (x, y) => [x * 2, y * 2, (x ^ y) & 255], size = moves => { const g = createGif(120, 100); for (let i = 0; i < 10; i++) g.add(frame(120, 100, (x, y) => moves && x < 8 && y === i ? [255, 0, 0] : back(x, y)), i * 100); return g.finish(1000).length; };
  const one = (() => { const g = createGif(120, 100); g.add(frame(120, 100, back), 0); return g.finish(100).length; })();
  assert.ok(size(true) < one * 2.5, `${size(true)} against ${one} for one frame`);
});
test('short uneven steps add up to the right length', () => {
  const g = build(4, 4, Array.from({ length: 31 }, (_, i) => [frame(4, 4, () => [i * 8, 0, 0]), i * 1000 / 15]));
  const total = g.frames.reduce((n, f) => n + f.delay, 0);
  assert.ok(Math.abs(total - 210) <= 1, String(total));
});
