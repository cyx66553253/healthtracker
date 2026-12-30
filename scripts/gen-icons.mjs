// Generates the app icons (PNG) with no dependencies: a white cat paw with a
// little heart on its main pad, on a peach-pink gradient. The paw stays inside
// the maskable safe zone, so the same image works as an iOS home-screen icon
// and an Android maskable icon.
//
//   npm run icons

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const ICONS = [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['favicon-32.png', 32],
];

const BG_A = [0xff, 0xc4, 0xa8]; // peach (top-left)
const BG_B = [0xff, 0x8f, 0xa3]; // pink (bottom-right)
const PAW = [0xff, 0xff, 0xff];
const SHADOW = [0xe0, 0x5f, 0x78];
const HEART = [0xff, 0x7f, 0x8e];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Signed distance helpers (negative = inside), coordinates in 0..1.
const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
const sdEllipse = (x, y, cx, cy, rx, ry, deg) => {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx, dy = y - cy;
  const u = dx * Math.cos(a) + dy * Math.sin(a);
  const v = -dx * Math.sin(a) + dy * Math.cos(a);
  return (Math.hypot(u / rx, v / ry) - 1) * Math.min(rx, ry);
};
const smin = (a, b, k) => {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
};

const OY = -0.015; // vertical nudge to centre the paw optically

function pawSd(x, y) {
  y -= OY;
  let pad = sdCircle(x, y, 0.5, 0.6, 0.12);
  pad = smin(pad, sdCircle(x, y, 0.41, 0.67, 0.09), 0.07);
  pad = smin(pad, sdCircle(x, y, 0.5, 0.69, 0.09), 0.07);
  pad = smin(pad, sdCircle(x, y, 0.59, 0.67, 0.09), 0.07);
  return Math.min(
    pad,
    sdEllipse(x, y, 0.275, 0.45, 0.062, 0.078, -25),
    sdEllipse(x, y, 0.405, 0.335, 0.066, 0.084, -8),
    sdEllipse(x, y, 0.595, 0.335, 0.066, 0.084, 8),
    sdEllipse(x, y, 0.725, 0.45, 0.062, 0.078, 25),
  );
}

function inHeart(x, y, cx, cy, s) {
  const u = (x - cx) / s;
  const v = -(y - cy) / s + 0.15;
  const q = u * u + v * v - 1;
  return q * q * q - u * u * v * v * v <= 0;
}

function colorAt(x, y) {
  // background: diagonal peach → pink gradient
  let c = mix(BG_A, BG_B, (x + y) / 2);
  // soft drop shadow under the paw
  if (pawSd(x, y - 0.016) < 0) c = mix(c, SHADOW, 0.22);
  // white paw
  if (pawSd(x, y) < 0) c = PAW;
  // little heart on the main pad
  if (inHeart(x, y, 0.5, 0.645 + OY, 0.062)) c = HEART;
  return c;
}

function render(size) {
  const SS = 4; // 4x4 supersampling for anti-aliasing
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    const row = py * (size * 4 + 1);
    raw[row] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const n = SS * SS;
      const o = row + 1 + px * 4;
      raw[o] = Math.round(r / n);
      raw[o + 1] = Math.round(g / n);
      raw[o + 2] = Math.round(b / n);
      raw[o + 3] = 255;
    }
  }
  return encodePng(size, size, raw);
}

function encodePng(width, height, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

for (const [name, size] of ICONS) {
  writeFileSync(join(outDir, name), render(size));
  console.log(`wrote public/icons/${name} (${size}x${size})`);
}
