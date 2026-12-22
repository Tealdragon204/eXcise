'use strict';

// Turns X's "GIFs", which are silent MP4s, into real GIF files: some chats only loop those.

const GIF_SIZE = 480, GIF_GAP = 60;   // longest side; ms between frames at least. More makes files many times larger
const SAME = 8;                       // a pixel that changed less than this is left as it is, which saves most of the size

// The best 255 colors for these pixels. counts and sums are per color, rounded to 5 bits a channel.
function pickColors(counts, sums) {
  const channel = (bin, c) => bin >> (10 - 5 * c) & 31;
  const boxOf = bins => {
    let count = 0, wide = 0, axis = 0;
    for (const b of bins) count += counts[b];
    for (let c = 0; c < 3; c++) {
      let low = 31, high = 0;
      for (const b of bins) { const v = channel(b, c); if (v < low) low = v; if (v > high) high = v; }
      if (high - low > wide) { wide = high - low; axis = c; }
    }
    return { bins, count, axis, weight: count * wide };
  };
  const all = [];
  for (let b = 0; b < counts.length; b++) if (counts[b]) all.push(b);
  const boxes = [boxOf(all)];
  while (boxes.length < 255) {
    let most = 0;
    for (let i = 1; i < boxes.length; i++) if (boxes[i].weight > boxes[most].weight) most = i;
    const { bins, count, axis, weight } = boxes[most];
    if (!weight) break;   // every color has its own box
    bins.sort((a, b) => channel(a, axis) - channel(b, axis));
    let cut = 0;
    for (let sum = 0; cut < bins.length - 1 && (cut === 0 || sum + counts[bins[cut]] <= count / 2); cut++) sum += counts[bins[cut]];
    boxes.splice(most, 1, boxOf(bins.slice(0, cut)), boxOf(bins.slice(cut)));
  }
  const colors = [[0, 0, 0]], indexOf = new Uint8Array(counts.length);   // 0 is for see-through
  for (const { bins, count } of boxes) {
    if (!count) continue;
    const sum = [0, 0, 0];
    for (const b of bins) { indexOf[b] = colors.length; for (let c = 0; c < 3; c++) sum[c] += sums[b * 3 + c]; }
    colors.push(sum.map(s => Math.round(s / count)));
  }
  return { colors, indexOf };
}

const codes = new Uint16Array(4096 * 256);   // code so far and next pixel -> longer code, or 0
function lzw(pixels, min) {
  const CLEAR = 1 << min, END = CLEAR + 1, out = new Uint8Array(pixels.length * 2 + 64);
  let at = 0, block = 0, bits = min + 1, next = END + 1, acc = 0, have = 0;
  const byte = b => { if (at === block) { at++; } out[at++] = b; if (at - block === 256) { out[block] = 255; block = at; } };
  const emit = code => { acc |= code << have; have += bits; while (have >= 8) { byte(acc & 255); acc >>>= 8; have -= 8; } };
  out[at++] = min; block = at;
  codes.fill(0);
  emit(CLEAR);
  let code = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const p = pixels[i], longer = codes[code << 8 | p];
    if (longer) { code = longer; continue; }
    emit(code);
    if (next === 4096) { emit(CLEAR); codes.fill(0); next = END + 1; bits = min + 1; }
    else { if (next >= 1 << bits) bits++; codes[code << 8 | p] = next++; }
    code = p;
  }
  emit(code); emit(END);
  if (have) byte(acc & 255);
  if (at > block) { out[block] = at - block - 1; block = at; }
  out[at++] = 0;
  return out.slice(0, at);
}

function createGif(width, height) {
  const u16 = n => [n & 255, n >> 8 & 255], count = width * height;
  const parts = [Uint8Array.of(...[...'GIF89a'].map(c => c.charCodeAt()), ...u16(width), ...u16(height), 0, 0, 0,
    0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt()), 3, 1, 0, 0, 0)];   // loops for ever
  const shown = new Uint8Array(count * 3);   // what a viewer sees so far
  let head = null, since = 0;                // of the last frame, whose length is known once the next one comes
  const lasts = time => {
    const now = Math.round(time / 10);
    if (head) head.set(u16(Math.max(2, now - since)), 4);
    since = now;
  };
  return {
    // rgba: the whole picture; time in ms, rising
    add(rgba, time) {
      const first = !head, counts = new Uint32Array(32768), sums = new Uint32Array(32768 * 3), pixels = new Uint8Array(count), changed = new Uint8Array(count);
      const binOf = i => rgba[i] >> 3 << 10 | rgba[i + 1] >> 3 << 5 | rgba[i + 2] >> 3;
      for (let p = 0, i = 0, s = 0; p < count; p++, i += 4, s += 3) {
        if (!first && Math.abs(rgba[i] - shown[s]) <= SAME && Math.abs(rgba[i + 1] - shown[s + 1]) <= SAME && Math.abs(rgba[i + 2] - shown[s + 2]) <= SAME) continue;
        changed[p] = 1;
        const b = binOf(i);
        counts[b]++;
        for (let c = 0; c < 3; c++) sums[b * 3 + c] += rgba[i + c];
      }
      const { colors, indexOf } = pickColors(counts, sums);
      for (let p = 0; p < count; p++) if (changed[p]) shown.set(colors[pixels[p] = indexOf[binOf(p * 4)]], p * 3);
      const bits = Math.max(2, Math.ceil(Math.log2(colors.length))), palette = new Uint8Array(3 << bits);
      palette.set(colors.flat());
      lasts(time);
      head = Uint8Array.of(0x21, 0xf9, 4, 0b101, 0, 0, 0, 0);   // keep what is there; color 0 is see-through
      parts.push(head, Uint8Array.of(0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0x80 | bits - 1), palette, lzw(pixels, bits));
    },
    finish(time) {
      lasts(time);
      parts.push(Uint8Array.of(0x3b));
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    },
  };
}

async function makeGif(file, onProgress, stopped) {
  const { video } = await readVideo(file, stopped), scale = Math.min(1, GIF_SIZE / Math.max(video.width, video.height));
  const width = Math.max(1, Math.round(video.width * scale)), height = Math.max(1, Math.round(video.height * scale)), total = video.samples.length;
  const ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
  const gif = createGif(width, height);
  let last = -Infinity, n = 0;
  await playThrough(video, frame => {
    const time = frame.timestamp / 1000;
    if (time - last >= GIF_GAP) {
      last = time;
      ctx.drawImage(frame, 0, 0, width, height);
      gif.add(ctx.getImageData(0, 0, width, height).data, time);
    }
    onProgress(++n / total);
  }, stopped);
  if (!n) throw new Error('Firefox could not read the GIF');
  return new Blob([gif.finish(Math.max(...video.samples.map(s => s.time + s.duration)) / 1000)], { type: 'image/gif' });
}
