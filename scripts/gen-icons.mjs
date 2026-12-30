// Generates the app icons (PNG) with no dependencies: a white bathroom-scale
// glyph on a green gradient. The glyph stays inside the maskable safe zone,
// so the same image works as an iOS home-screen icon and an Android maskable icon.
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

const TOP = [0x34, 0xd0, 0x9c];
const BOTTOM = [0x0b, 0x8a, 0x6c];
const WHITE = [255, 255, 255];
const DIAL = [0x12, 0xa3, 0x83];

// Signed distance helpers (negative = inside), coordinates in 0..1.
const sdRoundRect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdCircle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
const sdSegment = (x, y, ax, ay, bx, by, r) => {
  const px = x - ax, py = y - ay, dx = bx - ax, dy = by - ay;
  const h = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * h, py - dy * h) - r;
};

const DIAL_CX = 0.5, DIAL_CY = 0.5, DIAL_R = 0.15;
const angle = (-58 * Math.PI) / 180;
const NEEDLE_X = DIAL_CX + Math.cos(angle) * 0.12;
const NEEDLE_Y = DIAL_CY + Math.sin(angle) * 0.12;

function colorAt(x, y) {
  // background: vertical gradient
  let c = TOP.map((t, i) => t + (BOTTOM[i] - t) * y);
  // scale body
  if (sdRoundRect(x, y, 0.5, 0.53, 0.27, 0.25, 0.08) < 0) c = WHITE;
  // dial window: upper half-disc
  if (sdCircle(x, y, DIAL_CX, DIAL_CY, DIAL_R) < 0 && y <= DIAL_CY + 0.015) c = DIAL;
  // needle + hub
  if (sdSegment(x, y, DIAL_CX, DIAL_CY, NEEDLE_X, NEEDLE_Y, 0.016) < 0) c = WHITE;
  if (sdCircle(x, y, DIAL_CX, DIAL_CY, 0.028) < 0) c = WHITE;
  // two feet / display marks under the dial
  if (sdRoundRect(x, y, 0.5, 0.66, 0.11, 0.018, 0.018) < 0) c = DIAL;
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
