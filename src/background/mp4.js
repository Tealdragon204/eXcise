'use strict';

// Reads the tracks of an MP4 file and writes a new one. Only what X's files need: H.264 pictures, any sound, not fragmented.

// ── Reading ───────────────────────────────────────────────────────

function readMp4(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = at => String.fromCharCode(...bytes.subarray(at, at + 4));

  // Direct children of a stretch of the file: { type, at, end }, `at` past the header.
  function children(at, end) {
    const out = [];
    while (at + 8 <= end) {
      let size = v.getUint32(at), head = 8;
      if (size === 1) { size = Number(v.getBigUint64(at + 8)); head = 16; }
      if (size === 0) size = end - at;
      if (size < head || at + size > end) break;
      out.push({ type: type(at + 4), at: at + head, end: at + size });
      at += size;
    }
    return out;
  }
  const find = (box, path) => path.split('/').reduce((b, t) => b && children(b.at, b.end).find(c => c.type === t), box);
  // A table: version and flags, the number of rows, then rows of `width` 32-bit numbers.
  const table = (box, width) => box ? Array.from({ length: v.getUint32(box.at + 4) }, (_, i) =>
    Array.from({ length: width }, (_, n) => v.getUint32(box.at + 8 + (i * width + n) * 4))) : [];

  const movie = find({ at: 0, end: bytes.length }, 'moov');
  if (!movie) throw new Error('this is not a video file eXcise can read');
  const movieScale = (box => v.getUint32(box.at + (v.getUint8(box.at) ? 20 : 12)))(find(movie, 'mvhd'));

  function readTrack(trak) {
    const mdhd = find(trak, 'mdia/mdhd'), scale = v.getUint32(mdhd.at + (v.getUint8(mdhd.at) ? 20 : 12));
    const stbl = find(trak, 'mdia/minf/stbl'), get = (t, width) => table(find(stbl, t), width);

    // The edit list says when the track starts (an empty edit) and how much of its beginning to skip.
    let start = 0;
    const elst = find(trak, 'edts/elst');
    if (elst) {
      const long = v.getUint8(elst.at) === 1;
      for (let i = 0, at = elst.at + 8; i < v.getUint32(elst.at + 4); i++, at += long ? 20 : 12) {
        const skip = long ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4);
        if (skip >= 0) { start -= skip / scale; break; }
        start += (long ? Number(v.getBigUint64(at)) : v.getUint32(at)) / movieScale;
      }
    }

    const durations = get('stts', 2).flatMap(([n, d]) => Array(n).fill(d));
    const shifts = get('ctts', 2).flatMap(([n, d]) => Array(n).fill(d | 0));
    const keys = find(stbl, 'stss') && new Set(get('stss', 1).flat());
    const stsz = find(stbl, 'stsz'), same = v.getUint32(stsz.at + 4);
    const sizeOf = i => same || v.getUint32(stsz.at + 12 + i * 4);
    const co64 = find(stbl, 'co64');
    const chunks = co64 ? table(co64, 2).map(([high, low]) => high * 2 ** 32 + low) : get('stco', 1).flat();
    const runs = get('stsc', 3);   // [first chunk, samples in each, …]

    const samples = [];
    let clock = 0, run = 0;
    chunks.forEach((at, c) => {
      while (runs[run + 1]?.[0] <= c + 1) run++;
      for (let k = 0; k < runs[run][1]; k++) {
        const i = samples.length, size = sizeOf(i);
        if (at + size > bytes.length) throw new Error('the video file is incomplete');
        samples.push({ data: bytes.subarray(at, at + size), key: !keys || keys.has(i + 1), ticks: durations[i],   // ticks: the track's own units
          duration: Math.round(durations[i] / scale * 1e6), time: Math.round(((clock + (shifts[i] ?? 0)) / scale + start) * 1e6) });   // microseconds
        clock += durations[i];
        at += size;
      }
    });
    return { scale, start, samples, stsd: find(stbl, 'stsd') };
  }

  const tracks = Object.fromEntries(children(movie.at, movie.end).filter(b => b.type === 'trak')
    .map(b => [type(find(b, 'mdia/hdlr').at + 8), b]).reverse());   // the first of each kind wins
  if (!tracks.vide) throw new Error('this is not a video file eXcise can read');

  const { stsd, samples } = readTrack(tracks.vide);
  const entry = children(stsd.at + 8, stsd.end)[0];
  const avcC = entry?.type === 'avc1' && children(entry.at + 78, entry.end).find(b => b.type === 'avcC');
  if (!avcC) throw new Error(`this video uses a format eXcise can't read (${entry?.type})`);
  const description = bytes.slice(avcC.at, avcC.end);

  const sound = tracks.soun && readTrack(tracks.soun);
  if (!samples.length || [...samples, ...sound?.samples ?? []].some(s => !s.data.length)) throw new Error('the video file is incomplete');
  return {
    video: {
      width: v.getUint16(entry.at + 24), height: v.getUint16(entry.at + 26), description,
      codec: 'avc1.' + [...description.subarray(1, 4)].map(b => b.toString(16).padStart(2, '0')).join(''), samples,
    },
    audio: sound?.samples.length ? { scale: sound.scale, start: sound.start, samples: sound.samples, format: bytes.slice(sound.stsd.at, sound.stsd.end) } : null,
  };
}

// ── Writing ───────────────────────────────────────────────────────

const VIDEO_SCALE = 90_000;   // a second, in the video track's own units
const MOVIE_SCALE = 1000;

const u16 = (...n) => new Uint8Array(n.flatMap(x => [x >> 8 & 255, x & 255]));
const u32 = (...n) => new Uint8Array(n.flatMap(x => [x >>> 24, x >> 16 & 255, x >> 8 & 255, x & 255]));
function box(type, ...parts) {
  const size = parts.reduce((n, p) => n + p.length, 8), out = new Uint8Array(size);
  out.set(u32(size));
  out.set(new TextEncoder().encode(type), 4);
  let at = 8;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

function runLengths(values) {
  const runs = [];
  for (const x of values) runs.at(-1)?.[1] === x ? runs.at(-1)[0]++ : runs.push([1, x]);
  return runs;
}

// frames: [{ data, time (microseconds), duration (microseconds), key }], in order. audio: as readMp4 gives it, or null.
// Returns the pieces of the file, for a Blob.
function writeMp4({ width, height, description, frames, audio }) {
  const units = us => Math.round(us * VIDEO_SCALE / 1e6);
  const times = frames.map((f, i) => i ? units(f.time) : 0), last = frames.at(-1);
  times.push(units(last.time + last.duration));
  const entry = box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', description));

  const tracks = [{
    kind: 'vide', scale: VIDEO_SCALE, samples: frames, durations: frames.map((_, i) => times[i + 1] - times[i]), skip: 0, delay: 0,
    head: box('vmhd', u32(1, 0, 0)), format: box('stsd', u32(0, 1), entry), size: [width << 16, height << 16],
  }];
  if (audio) tracks.push({
    kind: 'soun', scale: audio.scale, samples: audio.samples, durations: audio.samples.map(s => s.ticks),
    skip: Math.max(0, Math.round(-audio.start * audio.scale)), delay: Math.max(0, Math.round(audio.start * MOVIE_SCALE)),
    head: box('smhd', u32(0, 0)), format: box('stsd', audio.format), size: [0, 0],
  });

  // Sound and pictures take turns, a second each, so players need not jump around in the file.
  const chunks = [];
  tracks.forEach((t, track) => {
    t.length = t.durations.reduce((a, b) => a + b, 0);
    let clock = 0, second = -1;
    t.samples.forEach((s, i) => {
      if (Math.floor(clock / t.scale) !== second) chunks.push({ track, second: second = Math.floor(clock / t.scale), samples: [], bytes: 0 });
      chunks.at(-1).samples.push(s);
      chunks.at(-1).bytes += s.data.length;
      clock += t.durations[i];
    });
  });
  chunks.sort((a, b) => a.second - b.second || a.track - b.track);

  const shown = t => Math.round((t.length - t.skip) / t.scale * MOVIE_SCALE);
  const length = Math.max(...tracks.map(t => shown(t) + t.delay));

  function moov(offset) {
    for (const c of chunks) { c.at = offset; offset += c.bytes; }
    return box('moov',
      box('mvhd', u32(0, 0, 0, MOVIE_SCALE, length, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(tracks.length + 1)),
      ...tracks.map((t, n) => {
        const mine = chunks.filter(c => c.track === n), keys = t.samples.flatMap((s, i) => s.key ? [i + 1] : []), runs = runLengths(t.durations);
        const edits = [...(t.delay ? [u32(t.delay, 0xffffffff, 0x10000)] : []), u32(shown(t), t.skip, 0x10000)];
        return box('trak',
          box('tkhd', u32(3, 0, 0, n + 1, 0, shown(t) + t.delay, 0, 0), u16(0, 0, t.kind === 'soun' ? 0x100 : 0, 0), MATRIX, u32(...t.size)),
          box('edts', box('elst', u32(0, edits.length), ...edits)),
          box('mdia',
            box('mdhd', u32(0, 0, 0, t.scale, t.length), u16(0x55c4, 0)),
            box('hdlr', u32(0, 0), new TextEncoder().encode(t.kind), new Uint8Array(13)),
            box('minf', t.head, box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
              box('stbl', t.format,
                box('stts', u32(0, runs.length, ...runs.flat())),
                ...(keys.length < t.samples.length ? [box('stss', u32(0, keys.length, ...keys))] : []),
                box('stsc', u32(0, mine.length, ...mine.flatMap((c, i) => [i + 1, c.samples.length, 1]))),
                box('stsz', u32(0, 0, t.samples.length, ...t.samples.map(s => s.data.length))),
                box('stco', u32(0, mine.length, ...mine.map(c => c.at)))))));
      }));
  }

  const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(0x200), new TextEncoder().encode('isomiso2avc1mp41'));
  const start = ftyp.length + moov(0).length + 8;   // its size does not depend on the offsets in it
  return [ftyp, moov(start), u32(8 + chunks.reduce((n, c) => n + c.bytes, 0)), new TextEncoder().encode('mdat'), ...chunks.flatMap(c => c.samples.map(s => s.data))];
}
