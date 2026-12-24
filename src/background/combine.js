'use strict';

// Makes one video of a post, for a phone held upright, where nobody can zoom: letters as large as in a chat, photos whole, and the video plays in the card
// from the start. Where not all of that fits on the screen, or the post has photos of its own, the post is saved as a picture (cards.js) and the video by
// itself, with only what belongs to it: saveWithPost() in index.js.

const OUT_WIDTH = 1080, OUT_HEIGHT_MAX = 2048;   // the most that phones of any age play (H.264 level 4.2)
const PHONE_TALL = Math.floor(OUT_HEIGHT_MAX * PHONE_WIDTH / OUT_WIDTH);
const LARGE_ENOUGH = .7;   // of the full width: a video this wide may stay with its post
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

// ── The card around the video ─────────────────────────────────────

const PHONE_LINE = 44;   // letters on a line
const cut = (text, lines) => { const parts = textParts(text ?? '', lines, PHONE_LINE); return parts.length > 1 ? parts[0].trimEnd() + '…' : text ?? ''; };

// Returns { post, hole, ratio, inside }: the card, and in it the place where the video plays, as wide as the text at most.
// alone: only the post the video is in, without its other photos and what it quotes. note: a small line at the end.
async function stageFor(card, file, { alone = false, lines = Infinity, note = null } = {}) {
  const stage = {};
  const body = async (c, quoted) => {
    const inside = PHONE_WIDTH - 24 - (quoted ? 22 : 0), a = !alone && c.attached, isVideo = n => c.id === file.id && n === file.media;
    const [avatar, boxes, still, quote] = await Promise.all([
      image(c.avatar, 'avatar'), Promise.all(c.images.map((i, n) => isVideo(n) ? imageBox(i, 'video') : alone ? null : imageBox(i))),
      a?.image && imageBox({ ...a.image, video: a.video }), !alone && !quoted && c.quote && body(c.quote, true),
    ]);
    boxes.forEach((box, n) => {
      const ratio = ratioOf(c.images[n]);
      if (isVideo(n)) Object.assign(stage, { hole: box, ratio, inside });
      else if (box) box.style.width = `${Math.min(inside, (PHONE_TALL - 60) * ratio)}px`;
    });
    return [div('head', avatar, div('', div('name', `${clean(c.name)}${c.verified ? ' ✓' : ''}`), div('dim', whoAndWhen(c)))), ...say('text', cut(c.text, lines)),
      ...boxes.filter(Boolean).map(box => div('images', box)), ...(a ? [attachedBox(a, still)] : []), ...(quote ? [div('quote', ...quote)] : [])];
  };
  stage.post = div('post', ...await body(card, false), ...say('dim note', note));
  return stage;
}
// Makes the video as wide as the rest of the card allows. Returns whether that is large enough.
function fitVideo({ post, hole, ratio, inside }) {
  hole.style.width = `${inside}px`;
  const room = PHONE_TALL - (layOut([post], false, true).area.height - inside / ratio), width = Math.max(40, Math.min(inside, room * ratio));
  hole.style.width = `${width}px`;
  return width >= LARGE_ENOUGH * Math.min(inside, (PHONE_TALL - 60) * ratio);
}
// The whole post with the video in it; null if not everything can be read that way.
async function onOneCard(card, file) {
  const stage = await stageFor(card, file);
  return fitVideo(stage) ? stage : null;
}
// The video with only what belongs to it. A long text is cut short: all of it is in the picture.
async function byItself(card, file) {
  const own = card.id === file.id ? card : card.quote, how = { alone: true, note: own === card ? null : `quoted by @${card.handle}` };
  const stage = await stageFor(own, file, how);
  if (fitVideo(stage)) return stage;
  const short = await stageFor(own, file, { ...how, lines: 2 });
  fitVideo(short);
  return short;
}

// ── A still that shows something ──────────────────────────────────

const SHOWS_ENOUGH = 14;   // how much the brightness of its parts differs, from 0 to 255; black, white and a fade have next to nothing
function contrast(picture) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 }), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(picture, 0, 0, 32, 32);
  const { data } = ctx.getImageData(0, 0, 32, 32), light = Array.from({ length: 32 * 32 }, (_, i) => .3 * data[i * 4] + .6 * data[i * 4 + 1] + .1 * data[i * 4 + 2]);
  const mean = light.reduce((a, b) => a + b) / light.length;
  return Math.sqrt(light.reduce((sum, l) => sum + (l - mean) ** 2, 0) / light.length);
}
// X often takes the first moment of a video, which may be black. Then the first moment that shows something, or else the one that shows most.
async function stillOfVideo(url, read) {
  const x = await image(url, 'still');
  let best = { shows: x.naturalWidth ? contrast(x) : 0 };
  if (best.shows >= SHOWS_ENOUGH) return url;
  const { video } = await read(), done = () => best.shows >= SHOWS_ENOUGH;
  await playThrough({ ...video, samples: video.samples.filter(s => s.key).slice(0, 60) }, frame => {
    const shows = done() ? 0 : contrast(frame);
    if (shows <= best.shows) return;
    const canvas = Object.assign(document.createElement('canvas'), { width: frame.displayWidth, height: frame.displayHeight });
    canvas.getContext('2d').drawImage(frame, 0, 0, canvas.width, canvas.height);
    best = { shows, canvas };
  }, done).catch(e => { if (!done()) throw e; });
  return best.canvas?.toDataURL('image/jpeg', .92) ?? url;
}
async function withStills(card, files, read) {
  const own = async c => c && { ...c, images: await Promise.all(c.images.map(async (i, n) => {
    const file = files.find(f => f.id === c.id && f.media === n);
    return file ? { ...i, url: await stillOfVideo(i.url, () => read(file)).catch(() => i.url) } : i;
  })) };
  return { ...await own(card), quote: await own(card.quote) };
}

// ── Reading and writing ───────────────────────────────────────────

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

// stage: from onOneCard() or byItself()
async function combineVideo(stage, file, dark, onProgress, stopped = () => false, read = readVideo) {
  const { video, audio } = await read(file, stopped);
  const { canvas, holes: [hole] } = await paint([stage.post], dark, height => Math.min(OUT_WIDTH / PHONE_WIDTH, OUT_HEIGHT_MAX / height), true);
  const { width, height } = canvas, ctx = canvas.getContext('2d'), empty = await createImageBitmap(canvas), edge = new Path2D();
  edge.roundRect(hole.x, hole.y, hole.width, hole.height, 6 * width / PHONE_WIDTH);

  const total = video.samples.length, frames = [];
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
  try {
    // Three times the source's own rate: what is encoded a second time, larger and in a simpler way, needs more to look the same.
    encoder.configure({ codec: OUT_CODEC, width, height, framerate: total / seconds, avc: { format: 'avc' },
      bitrate: Math.round(Math.min(Math.max(BITRATE_MIN, 3 * bitrate), BITRATE_MAX, BITS_MAX / seconds)) });
    await playThrough(video, frame => {
      if (broken) throw broken;
      const time = frame.timestamp, keyFrame = time - lastKey >= 2e6 || !shown;
      ctx.drawImage(empty, 0, 0);   // or the last picture shows through where the edge covers half a pixel
      ctx.save();
      ctx.clip(edge);
      ctx.drawImage(frame, hole.x, hole.y, hole.width, hole.height);
      ctx.restore();
      if (keyFrame) lastKey = time;
      const out = new VideoFrame(canvas, { timestamp: time, duration: frame.duration ?? undefined });
      try { encoder.encode(out, { keyFrame }); } finally { out.close(); }
      onProgress(++shown / total);
    }, stopped, () => broken ? 0 : encoder.encodeQueueSize);
    await encoder.flush();
    if (broken) throw broken;
  } finally { empty.close(); if (encoder.state !== 'closed') encoder.close(); }
  if (!frames.length || !description) throw new Error('Firefox could not make the video');
  return new Blob(writeMp4({ width, height, description: new Uint8Array(description.buffer ?? description), frames, audio }), { type: 'video/mp4' });
}
