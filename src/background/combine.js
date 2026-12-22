'use strict';

// Makes one video of a post: its card, with the video playing inside.

const OUT_WIDTH = 720, OUT_HEIGHT_MAX = 1920;
const COMBINE_MAX = 10 * 60_000;   // longer ones take many minutes and are too large for chat apps
const VIDEO_BITS = 3, SOUND_BITRATE = 128_000;   // bits a second for each pixel
const OUT_CODEC = 'avc1.42e02a';   // baseline H.264: plays everywhere, and never reorders frames, which writeMp4 counts on
let hasEncoder = false;
if (typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function')
  VideoEncoder.isConfigSupported({ codec: OUT_CODEC, width: OUT_WIDTH, height: OUT_WIDTH }).then(r => { hasEncoder = r.supported; }, () => {});
const canCombine = file => hasEncoder && file.ms <= COMBINE_MAX;
// For a square card. Most are flatter, and encoders use less than they may.
const combinedMegabytes = file => Math.ceil((OUT_WIDTH * OUT_WIDTH * VIDEO_BITS + SOUND_BITRATE) * file.ms / 8e9);
const shorten = text => { const parts = textParts(text, 9); return parts.length > 1 ? parts[0].trimEnd() + '…' : text; };   // or the video would be tiny

// The best version that is not much larger than the hole it goes in. Versions come best first.
function versionFor(file) {
  const small = v => { const s = v.url.match(/\/(\d+)x(\d+)\//); return !s || Math.min(s[1], s[2]) <= 720; };
  return file.versions.find(small) ?? file.versions.at(-1);
}

// The card with only this file's image left, marked as the hole.
function cardWithHole(card, file) {
  card = { ...card, text: shorten(card.text ?? '') };
  if (card.id !== file.id) return { ...card, quote: cardWithHole(card.quote, file) };
  return { ...card, quote: card.quote && { ...card.quote, text: shorten(card.quote.text ?? '') }, images: [{ ...card.images[file.media], hole: true }] };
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

async function combineVideo(card, file, dark, onProgress, stopped = () => false) {
  const { video, audio } = await readVideo(file, stopped);

  const { canvas, hole } = await paint(await buildPosts([cardWithHole(card, file)]), dark, height => Math.min(OUT_WIDTH / CARD_WIDTH, OUT_HEIGHT_MAX / height));
  const { width, height } = canvas, ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(hole.x, hole.y, hole.width, hole.height, 14 * width / CARD_WIDTH);
  ctx.clip();

  const total = video.samples.length, frames = [];
  const seconds = Math.max(...video.samples.map(s => s.time + s.duration)) / 1e6;
  let description, broken = null, shown = 0, lastKey = -Infinity;
  const fail = e => { broken ??= e; };

  const encoder = new VideoEncoder({
    error: fail,
    output(chunk, meta) {
      description ??= meta?.decoderConfig?.description;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({ data, time: chunk.timestamp, duration: chunk.duration ?? 0, key: chunk.type === 'key' });
    },
  });
  encoder.configure({ codec: OUT_CODEC, width, height, framerate: total / seconds, bitrate: Math.min(8e6, Math.round(width * height * VIDEO_BITS)), avc: { format: 'avc' } });

  const decoder = new VideoDecoder({
    error: fail,
    output(frame) {
      const time = frame.timestamp;
      if (time >= 0 && !broken) {   // earlier ones only help to decode the rest
        ctx.drawImage(frame, hole.x, hole.y, hole.width, hole.height);
        const out = new VideoFrame(canvas, { timestamp: time, duration: frame.duration ?? undefined });
        const keyFrame = time - lastKey >= 2e6;
        if (keyFrame) lastKey = time;
        try { encoder.encode(out, { keyFrame }); } catch (e) { fail(e); }
        out.close();
      }
      frame.close();
      onProgress(++shown / total);
    },
  });
  decoder.configure({ codec: video.codec, description: video.description, codedWidth: video.width, codedHeight: video.height });

  try {
    for (const s of video.samples) {
      do {
        if (stopped()) fail(new Error('canceled'));
        else if (decoder.decodeQueueSize + encoder.encodeQueueSize > 16) await sleep(5);
      } while (!broken && decoder.decodeQueueSize + encoder.encodeQueueSize > 16);
      if (broken) break;
      decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: s.time, duration: s.duration, data: s.data }));
    }
    if (!broken) { await decoder.flush(); await encoder.flush(); }
  } catch (e) { fail(e); }
  for (const c of [decoder, encoder]) if (c.state !== 'closed') c.close();
  if (broken) throw broken;
  if (!frames.length || !description) throw new Error('Firefox could not make the video');
  return new Blob(writeMp4({ width, height, description: new Uint8Array(description.buffer ?? description), frames, audio }), { type: 'video/mp4' });
}
