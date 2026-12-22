'use strict';

// Makes one video of a post: its card, with the video playing inside.

const OUT_WIDTH = 720, OUT_HEIGHT_MAX = 1920;
const canCombine = typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function';

// The best version that is not much larger than the hole it goes in. Versions come best first.
function versionFor(file) {
  const small = v => { const s = v.url.match(/\/(\d+)x(\d+)\//); return !s || Math.min(s[1], s[2]) <= 720; };
  return file.versions.find(small) ?? file.versions.at(-1);
}

// The card with only this file's image left, marked as the hole.
function cardWithHole(card, file) {
  if (card.id !== file.id) return { ...card, quote: cardWithHole(card.quote, file) };
  return { ...card, images: [{ ...card.images[file.media], hole: true }] };
}

async function combineVideo(card, file, dark, onProgress) {
  const r = await fetch(versionFor(file).url, { credentials: 'omit' });
  if (!r.ok) throw new Error(`the video did not load (${r.status})`);
  const { video, audio } = readMp4(new Uint8Array(await r.arrayBuffer()));

  const { canvas, hole } = await paintCards([cardWithHole(card, file)], dark, height => Math.min(OUT_WIDTH / CARD_WIDTH, OUT_HEIGHT_MAX / height));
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
  // Baseline H.264: plays everywhere, and never reorders frames, which writeMp4 counts on.
  encoder.configure({ codec: 'avc1.42e02a', width, height, framerate: total / seconds, bitrate: Math.min(8e6, Math.round(width * height * 3)), avc: { format: 'avc' } });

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
      while (!broken && decoder.decodeQueueSize + encoder.encodeQueueSize > 16) await sleep(5);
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
