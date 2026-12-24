'use strict';

// Makes one video of a post, for a phone held upright, where nobody can zoom: letters as large as in a chat, photos whole. If all of it fits on the screen
// together, the video plays in the card. If not, the post comes first, a page at a time, and then the video as large as it can be.

const OUT_WIDTH = 1080, OUT_HEIGHT_MAX = 2048;   // the most that phones of any age play (H.264 level 4.2)
const PHONE_TALL = Math.floor(OUT_HEIGHT_MAX * PHONE_WIDTH / OUT_WIDTH);
const LARGE_ENOUGH = .7;   // of the full width: a video this wide may stay next to its post
const COMBINE_MAX = 10 * 60_000;   // longer ones take many minutes and are too large for chat apps
const BITRATE_MIN = 1.5e6, BITRATE_MAX = 12e6, BITS_MAX = 3.2e9;   // a second at least and at most, and for all of it at most
const OUT_CODEC = 'avc1.42e02a';   // baseline H.264: plays everywhere, and never reorders frames, which writeMp4 counts on
let hasEncoder = false;
if (typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function')
  VideoEncoder.isConfigSupported({ codec: OUT_CODEC, width: OUT_WIDTH, height: OUT_HEIGHT_MAX }).then(r => { hasEncoder = r.supported; }, () => {});
const canCombine = file => hasEncoder && file.ms <= COMBINE_MAX;

// The best version, but none with more pixels than the video made here has. Versions come best first.
function versionFor(file) {
  const fits = v => { const s = v.url.match(/\/(\d+)x(\d+)\//); return !s || Math.min(s[1], s[2]) <= OUT_WIDTH; };
  return file.versions.find(fits) ?? file.versions.at(-1);
}

// ── The pages ─────────────────────────────────────────────────────

const PHONE_LINE = 44, PAGE_LINES = 26;   // letters on a line, lines on a page
const cut = (text, lines) => { const parts = textParts(text ?? '', lines, PHONE_LINE); return parts.length > 1 ? parts[0].trimEnd() + '…' : text ?? ''; };

// A post in pieces that stay whole: { node, quoted, letters, photo, hole }. brief: only what stands around the video while it plays.
async function piecesOf(card, file, brief, quoted = false) {
  const mine = card.id === file.id, inside = PHONE_WIDTH - 24 - (quoted ? 22 : 0), a = card.attached, pieces = [];
  const add = (nodes, more) => pieces.push(...nodes.map(node => ({ node, quoted, letters: node.textContent.length, ...more })));
  const [avatar, photos, still] = await Promise.all([
    image(card.avatar, 'avatar'), Promise.all(card.images.map(async (i, n) => mine && n === file.media ? null : brief ? undefined : imageBox(i))), !brief && a?.image && imageBox({ ...a.image, video: a.video }),
  ]);
  const head = div('head', avatar, div('', div('name', `${clean(card.name)}${card.verified ? ' ✓' : ''}`), div('dim', whoAndWhen(card))));
  add([head], { letters: 0 });
  if (brief) add(say('text', cut(card.text, 2)));
  else for (const part of textParts(cut(card.text, 3 * PAGE_LINES), PAGE_LINES, PHONE_LINE)) add(say('text', part.trim()));
  for (const [n, photo] of photos.entries()) {
    if (photo === undefined) continue;
    const ratio = ratioOf(card.images[n]), box = photo ?? await imageBox(card.images[n], 'video');
    box.style.width = `${Math.min(inside, (PHONE_TALL - 60) * ratio)}px`;
    add([div('images', box)], photo ? { photo: true } : { hole: true, ratio, inside });
  }
  if (a && !brief) add([attachedBox(a, still)], { photo: !!still });
  if (card.quote && !quoted && !(brief && mine)) pieces.push(...await piecesOf(card.quote, file, brief, true));
  return pieces;
}
// Copies, as a piece may stand on several pages.
function pageOf(pieces) {
  const post = div('post');
  let frame = null;
  for (const p of pieces) {
    if (p.quoted && !frame) post.append(frame = div('quote'));
    (p.quoted ? frame : post).append(p.node.cloneNode(true));
  }
  return post;
}
const heightOf = pieces => layOut([pageOf(pieces)], false, true).area.height;

// Makes the video as wide as the rest of the page allows. Returns the part of the full width that is.
function fitVideo(pieces) {
  const v = pieces.find(p => p.hole), box = v.node.firstElementChild;
  box.style.width = `${v.inside}px`;
  const room = PHONE_TALL - (heightOf(pieces) - v.inside / v.ratio);
  const width = Math.max(40, Math.min(v.inside, room * v.ratio));
  box.style.width = `${width}px`;
  return width / Math.min(v.inside, (PHONE_TALL - 60) * v.ratio);
}
// How long a page stays: enough to take it in, and a player can be paused for more.
const secondsFor = pieces => Math.min(7, Math.max(3, 1 + pieces.reduce((sum, p) => sum + p.letters / 30 + (p.photo ? 2 : 0), 0)));

// Returns { stage, before }: the page in which the video plays, and those shown before it, each as pieces.
async function videoPages(card, file) {
  const all = await piecesOf(card, file, false);
  if (fitVideo(all) >= LARGE_ENOUGH) return { stage: all, before: [] };

  const stage = await piecesOf(card, file, true), before = [[]];
  fitVideo(stage);
  // A quote that the last page shows in full anyway need not come before it too.
  const quote = card.quote, again = quote && quote.id === file.id && quote.images.length === 1 && !quote.attached && cut(quote.text, 2) === (quote.text ?? '');
  for (const p of all) {
    if (p.hole || again && p.quoted) continue;
    if (before.at(-1).length && heightOf([...before.at(-1), p]) > PHONE_TALL) before.push([]);
    before.at(-1).push(p);
  }
  return { stage, before };
}

// Videos are made one at a time, so one that stops coming in must not hold up the others.
async function loadVideo(url, stopped, patience = 30_000) {
  const giveUp = new AbortController(), chunks = [];
  let last = Date.now();
  const watch = setInterval(() => {
    if (stopped()) giveUp.abort(new Error('canceled'));
    else if (Date.now() - last > patience) giveUp.abort(new Error('the video stopped loading'));
  }, 100);
  try {
    const r = await fetch(url, { credentials: 'omit', signal: giveUp.signal });
    if (!r.ok) throw new Error(`the video did not load (${r.status})`);
    for await (const chunk of r.body) { chunks.push(chunk); last = Date.now(); }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  } finally { clearInterval(watch); }
}
// The other versions are for when the server refuses the best one, or it cannot be read.
async function readVideo(file, stopped) {
  let error;
  for (const { url } of new Set([versionFor(file), ...file.versions])) {
    try { return readMp4(await loadVideo(url, stopped)); } catch (e) { error = e; }
    if (stopped()) break;
  }
  throw error;
}

// Shows every picture of a video in turn. backlog(): how many the receiver still has to work through.
async function playThrough(video, show, stopped, backlog = () => 0) {
  let broken = null;
  const fail = e => { broken ??= e; };
  const decoder = new VideoDecoder({
    error: fail,
    output(frame) {
      try { if (frame.timestamp >= 0 && !broken) show(frame); }   // earlier ones only help to decode the rest
      catch (e) { fail(e); }
      frame.close();
    },
  });
  try {
    decoder.configure({ codec: video.codec, description: video.description, codedWidth: video.width, codedHeight: video.height });
    for (const s of video.samples) {
      do {
        if (stopped()) fail(new Error('canceled'));
        else if (decoder.decodeQueueSize + backlog() > 16) await sleep(5);
      } while (!broken && decoder.decodeQueueSize + backlog() > 16);
      if (broken) break;
      decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: s.time, duration: s.duration, data: s.data }));
    }
    if (!broken) await decoder.flush();
  } catch (e) { fail(e); }
  if (decoder.state !== 'closed') decoder.close();
  if (broken) throw broken;
}

// Silence in front of the sound, as sound that is there: not every app heeds a note in the file that says "starts later". Returns the seconds it really takes,
// as sound comes in pieces of 1024. Known for ordinary AAC in mono and stereo, which X uses; anything else gets the note.
const SILENCE = { 1: [0x00, 0xc8, 0x00, 0x80, 0x23, 0x80], 2: [0x21, 0x00, 0x49, 0x90, 0x02, 0x19, 0x00, 0x23, 0x80] };
function quietFirst(audio, seconds) {
  if (!audio || !seconds) return { audio, seconds };
  const f = audio.format, esds = f.findIndex((b, i) => b === 0x65 && f[i + 1] === 0x73 && f[i + 2] === 0x64 && f[i + 3] === 0x73);
  // Boxes in boxes, each a kind and a length of one to four bytes: 3 the stream, in it 4 how it is coded, in it 5 the decoder's own settings.
  let at = esds + 8;
  const into = (kind, skip) => { const is = f[at] === kind; while (f[++at] & 0x80); at += 1 + skip; return is; };
  const known = esds > 0 && into(3, 3) && into(4, 13) && into(5, 0), silence = known && f[at] >> 3 === 2 && SILENCE[f[at + 1] >> 3 & 15];
  if (!silence || audio.samples[0].ticks !== 1024) return { audio: { ...audio, start: audio.start + seconds }, seconds };
  const n = Math.round(seconds * audio.scale / 1024), quiet = { data: Uint8Array.from(silence), key: true, ticks: 1024 };
  return { audio: { ...audio, samples: [...Array(n).fill(quiet), ...audio.samples] }, seconds: n * 1024 / audio.scale };
}

async function combineVideo(card, file, dark, onProgress, stopped = () => false, arrange = videoPages) {
  const { video, audio: sound } = await readVideo(file, stopped);
  const { stage, before } = await arrange(card, file);
  const draw = pieces => paint([pageOf(pieces)], dark, height => Math.min(OUT_WIDTH / PHONE_WIDTH, OUT_HEIGHT_MAX / height), true);
  const pages = [];
  for (const pieces of before) pages.push({ ...await draw(pieces), seconds: secondsFor(pieces) });
  const last = await draw(stage);

  // All pages on one screen, each in its middle.
  const width = OUT_WIDTH, height = Math.min(OUT_HEIGHT_MAX, Math.max(last.canvas.height, ...pages.map(p => p.canvas.height)));
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), ctx = canvas.getContext('2d');
  const put = page => { ctx.fillStyle = dark ? '#000' : '#fff'; ctx.fillRect(0, 0, width, height); const x = Math.round((width - page.width) / 2), y = Math.round((height - page.height) / 2); ctx.drawImage(page, x, y); return { x, y }; };
  const shift = put(last.canvas), hole = { ...last.holes[0], x: last.holes[0].x + shift.x, y: last.holes[0].y + shift.y }, empty = await createImageBitmap(canvas), edge = new Path2D();
  edge.roundRect(hole.x, hole.y, hole.width, hole.height, 6 * width / PHONE_WIDTH);

  const { audio, seconds: wait } = quietFirst(sound, pages.reduce((sum, p) => sum + p.seconds, 0));
  const total = video.samples.length, frames = [], later = Math.round(wait * 1e6);
  const seconds = Math.max(...video.samples.map(s => s.time + s.duration)) / 1e6, bitrate = video.samples.reduce((sum, s) => sum + s.data.length, 0) * 8 / seconds;
  let description, broken = null, shown = 0, lastKey = -Infinity;

  const encoder = new VideoEncoder({
    error: e => { broken = e; },
    output(chunk, meta) {
      description ??= meta?.decoderConfig?.description;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, time: chunk.timestamp, duration: chunk.duration ?? 0, key: chunk.type === 'key' });
    },
  });
  const encode = (time, duration, keyFrame) => {
    const out = new VideoFrame(canvas, { timestamp: time, duration });
    if (keyFrame) lastKey = time;
    try { encoder.encode(out, { keyFrame }); } finally { out.close(); }
  };
  try {
    // Three times the source's own rate: what is encoded a second time, larger and in a simpler way, needs more to look the same.
    encoder.configure({ codec: OUT_CODEC, width, height, framerate: total / seconds, avc: { format: 'avc' },
      bitrate: Math.round(Math.min(Math.max(BITRATE_MIN, 3 * bitrate), BITRATE_MAX, BITS_MAX / (seconds + wait))) });

    const STEP = 1e5;   // ten pictures a second while nothing moves
    let start = 0;
    for (const [n, page] of pages.entries()) {
      const end = n === pages.length - 1 ? later : start + Math.round(page.seconds * 1e6);
      put(page.canvas);
      for (let time = start; time < end; time += STEP) {
        while (!broken && !stopped() && encoder.encodeQueueSize > 16) await sleep(5);
        if (stopped()) throw new Error('canceled');
        if (broken) throw broken;
        encode(time, Math.min(STEP, end - time), time === start);
      }
      start = end;
    }
    await playThrough(video, frame => {
      if (broken) throw broken;
      const time = frame.timestamp + later;
      ctx.drawImage(empty, 0, 0);   // or the last picture shows through where the edge covers half a pixel
      ctx.save();
      ctx.clip(edge);
      ctx.drawImage(frame, hole.x, hole.y, hole.width, hole.height);
      ctx.restore();
      encode(time, frame.duration ?? undefined, time - lastKey >= 2e6 || !shown);
      onProgress(++shown / total);
    }, stopped, () => broken ? 0 : encoder.encodeQueueSize);
    await encoder.flush();
    if (broken) throw broken;
  } finally { empty.close(); if (encoder.state !== 'closed') encoder.close(); }
  if (!frames.length || !description) throw new Error('Firefox could not make the video');
  return new Blob(writeMp4({ width, height, description: new Uint8Array(description.buffer ?? description), frames, audio }), { type: 'video/mp4' });
}
