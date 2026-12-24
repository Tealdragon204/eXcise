'use strict';
// Reads and writes the plain PNG files Firefox makes, to compare pictures without any package.
const { inflateSync, deflateSync } = require('node:zlib');

function readPng(file) {
  let at = 8, width, height, bytes; const data = [];
  while (at < file.length) {
    const size = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), body = file.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); bytes = { 2: 3, 6: 4 }[body[9]]; if (body[8] !== 8 || !bytes || body[12]) throw new Error('not a PNG as Firefox makes them'); }
    if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), row = width * bytes, out = Buffer.alloc(width * height * 4, 255), line = Buffer.alloc(row), above = Buffer.alloc(row);
  for (let y = 0; y < height; y++) {
    const start = y * (row + 1), filter = raw[start];
    for (let i = 0; i < row; i++) {
      const a = i >= bytes ? line[i - bytes] : 0, b = above[i], c = i >= bytes ? above[i - bytes] : 0, p = a + b - c, [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      line[i] = raw[start + 1 + i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
    }
    for (let x = 0; x < width; x++) for (let k = 0; k < bytes; k++) out[(y * width + x) * 4 + k] = line[x * bytes + k];
    line.copy(above);
  }
  return { width, height, data: out };
}

const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (c & 1 && 0xedb88320); } return ~c >>> 0; };
function writePng({ width, height, data }) {
  const chunk = (type, body) => { const inner = Buffer.concat([Buffer.from(type), body]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(body.length); c.writeUInt32BE(crc(inner)); return Buffer.concat([n, inner, c]); };
  const head = Buffer.alloc(13), rows = Buffer.alloc((width * 4 + 1) * height); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 6], 8);
  for (let y = 0; y < height; y++) data.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

// How many pixels differ, and a picture of it: the new one, pale, with what changed in red. Letters may be smoothed a little differently, so small differences do not count.
function compare(before, after) {
  const a = readPng(before), b = readPng(after), width = Math.max(a.width, b.width), height = Math.max(a.height, b.height), data = Buffer.alloc(width * height * 4, 255);
  let changed = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (p, k) => x < p.width && y < p.height ? p.data[(y * p.width + x) * 4 + k] : -999, o = (y * width + x) * 4;
    const differs = [0, 1, 2].some(k => Math.abs(at(a, k) - at(b, k)) > 24);
    changed += differs;
    for (let k = 0; k < 3; k++) data[o + k] = differs ? [220, 0, 40][k] : Math.max(0, 170 + (Math.max(0, at(b, k)) / 3 | 0));
  }
  return { changed, share: changed / (width * height), sameSize: a.width === b.width && a.height === b.height, picture: () => writePng({ width, height, data }) };
}
module.exports = { readPng, writePng, compare };
