'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { spawnSync } = require('node:child_process');
const { readMp4, writeMp4 } = require('./load')(['background/mp4.js'], ['readMp4', 'writeMp4'], { TextEncoder, TextDecoder });

// 2.5 s, 10 frames a second, reordered frames, AAC sound, edit lists on both tracks: built like X's files.
const clip = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/clip.mp4')));
const join = parts => new Uint8Array(Buffer.concat(parts.map(p => Buffer.from(p))));
const rebuilt = () => {
  const { video, audio } = readMp4(clip);
  // A new encoding has its frames in order, so sort them. The pictures are then wrong, but the file is what we test.
  const frames = video.samples.toSorted((a, b) => a.time - b.time);
  frames[0].key = true;
  return join(writeMp4({ width: video.width, height: video.height, description: video.description, frames, audio }));
};

test('reads pictures: size, codec, times from zero, key frames', () => {
  const { video } = readMp4(clip);
  assert.deepEqual([video.width, video.height, video.samples.length], [64, 48, 25]);
  assert.match(video.codec, /^avc1\.[0-9a-f]{6}$/);
  assert.equal(video.description[0], 1);
  assert.deepEqual([...video.samples.map(s => s.time)].sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i * 100_000));
  assert.deepEqual([...video.samples.filter(s => s.key).map(s => s.time)], [0, 1_000_000, 2_000_000]);
  assert.notDeepEqual([...video.samples.map(s => s.time)], [...video.samples.map(s => s.time)].sort((a, b) => a - b));   // stored out of order
});
test('what it writes reads back the same, sound included', () => {
  const a = readMp4(clip), b = readMp4(rebuilt());
  const bytes = t => t.samples.map(s => Buffer.from(s.data).toString('hex'));
  assert.deepEqual([...bytes(b.audio)], [...bytes(a.audio)]);
  assert.equal(b.audio.start, a.audio.start);
  assert.ok(a.audio.start < 0);   // the encoder's silent lead-in, which players must skip
  assert.deepEqual([...b.video.samples.map(s => s.time)], Array.from({ length: 25 }, (_, i) => i * 100_000));
  assert.deepEqual([...bytes(b.video)].sort(), [...bytes(a.video)].sort());
});
test('a clip without sound stays without sound', () => {
  const { video } = readMp4(clip);
  const out = readMp4(join(writeMp4({ width: 64, height: 48, description: video.description, frames: video.samples.toSorted((a, b) => a.time - b.time), audio: null })));
  assert.equal(out.audio, null);
  assert.equal(out.video.samples.length, 25);
});
test('other files are refused with a clear message', () => {
  assert.throws(() => readMp4(new Uint8Array(100)), /not a video/);
  assert.throws(() => readMp4(new TextEncoder().encode('<html>nope</html>')), /not a video/);
});
test('ffprobe agrees', { skip: spawnSync('ffprobe', ['-version']).error && 'ffprobe is not installed' }, () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'excise-')), 'out.mp4');
  fs.writeFileSync(file, rebuilt());
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames,start_time,duration', '-of', 'json', file], { encoding: 'utf8' });
  assert.equal(r.stderr, '');
  const [v, a] = JSON.parse(r.stdout).streams;
  assert.deepEqual([v.codec_name, v.width, v.height, v.nb_frames, Number(v.start_time), Number(v.duration)], ['h264', 64, 48, '25', 0, 2.5]);
  assert.equal(a.codec_name, 'aac');
  assert.ok(Math.abs(a.duration - 2.5) < .05 && Math.abs(a.start_time) < .001, JSON.stringify(a));
});

test('cut-off files are refused with a clear message', () => {
  const file = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures/clip.mp4'));
  const { readMp4, writeMp4 } = require('./load')(['background/mp4.js'], ['readMp4', 'writeMp4'], { TextEncoder, TextDecoder });
  const { video, audio } = readMp4(new Uint8Array(file));
  const whole = Buffer.concat([...writeMp4({ ...video, frames: video.samples, audio })]);   // X's files, too, have the table of contents first
  assert.throws(() => readMp4(new Uint8Array(whole.subarray(0, whole.length - 500))), /incomplete/);
});
test('a file cut inside its last sample is refused, not read with a short sample', () => {
  const { video, audio } = readMp4(new Uint8Array(clip));
  const whole = Buffer.concat([...writeMp4({ ...video, frames: video.samples, audio })]);
  for (const cut of [1, 10, 45]) assert.throws(() => readMp4(new Uint8Array(whole.subarray(0, whole.length - cut))), /incomplete/, `cut ${cut}`);
});
