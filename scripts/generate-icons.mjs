#!/usr/bin/env node
/**
 * Zero-dependency icon generator for Local Storage Speed Tester.
 * Renders the exact vector design from favicon.svg using 4x supersampled
 * anti-aliased SDF rasterization, then writes:
 *   - favicon-16x16.png
 *   - favicon-32x32.png
 *   - favicon-48x48.png
 *   - favicon-96x96.png
 *   - apple-touch-icon.png (180x180)
 *   - android-chrome-192x192.png
 *   - android-chrome-512x512.png
 *   - favicon.ico (multi-size 16x16, 32x32, 48x48)
 *
 * Usage: node scripts/generate-icons.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// --- Color helpers ---
function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function accentColor(x, y) {
  // Diagonal gradient #38bdf8 -> #34d399 across 512x512
  const t = clamp((x + y) / 1024, 0, 1);
  return [
    lerp(0x38, 0x34, t),
    lerp(0xbd, 0xd3, t),
    lerp(0xf8, 0x99, t)
  ];
}

function bgColor(x, y) {
  // Subtle diagonal gradient #131c31 -> #0f172a
  const t = clamp((x + y) / 1024, 0, 1);
  return [
    lerp(0x13, 0x0f, t),
    lerp(0x1c, 0x17, t),
    lerp(0x31, 0x2a, t)
  ];
}

// --- 2D Signed Distance Functions (512x512 coordinate space) ---
function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Distance to circular arc centered at (cx, cy) with radius R, between angles [aStart, aEnd] in radians (clockwise on screen)
function sdArc(px, py, cx, cy, R, startDeg, endDeg, strokeWidth) {
  const dx = px - cx;
  const dy = py - cy;
  let ang = Math.atan2(dy, dx) * (180 / Math.PI); // -180..180, 0 = right, 90 = down
  // Normalize into [135, 495] so the bottom gap sits cleanly outside
  if (ang < 90) ang += 360;

  let dist;
  if (ang >= startDeg && ang <= endDeg) {
    dist = Math.abs(Math.hypot(dx, dy) - R);
  } else {
    const sRad = (startDeg * Math.PI) / 180;
    const eRad = (endDeg * Math.PI) / 180;
    const d1 = Math.hypot(dx - Math.cos(sRad) * R, dy - Math.sin(sRad) * R);
    const d2 = Math.hypot(dx - Math.cos(eRad) * R, dy - Math.sin(eRad) * R);
    dist = Math.min(d1, d2);
  }
  return dist - strokeWidth / 2;
}

// Alpha-over blend helper
function blendOver(dst, r, g, b, a) {
  const alpha = clamp(a, 0, 1);
  if (alpha <= 0) return;
  const outA = alpha + dst[3] * (1 - alpha);
  if (outA <= 0) return;
  dst[0] = (r * alpha + dst[0] * dst[3] * (1 - alpha)) / outA;
  dst[1] = (g * alpha + dst[1] * dst[3] * (1 - alpha)) / outA;
  dst[2] = (b * alpha + dst[2] * dst[3] * (1 - alpha)) / outA;
  dst[3] = outA;
}

// Sample icon at floating-point coordinate (x, y) in 0..512
function sampleIcon(x, y, aa) {
  const px = [0, 0, 0, 0];

  // 1. Rounded square background (#0f172a)
  const dBg = sdRoundedBox(x, y, 256, 256, 240, 240, 104);
  const aBg = 1 - smoothstep(-aa, aa, dBg);
  if (aBg > 0) {
    const [br, bg, bb] = bgColor(x, y);
    blendOver(px, br, bg, bb, aBg);
  }

  // 2. Subtle gradient border ring
  const dBorder = Math.abs(sdRoundedBox(x, y, 256, 256, 232, 232, 96)) - 5;
  const aBorder = (1 - smoothstep(-aa, aa, dBorder)) * 0.35;
  if (aBorder > 0) {
    const [ar, ag, ab] = accentColor(x, y);
    blendOver(px, ar, ag, ab, aBorder);
  }

  // 3. Speedometer background track arc (142 deg to 398 deg around center 256, 236, R=164)
  const dTrack = sdArc(x, y, 256, 236, 164, 142, 398, 34);
  const aTrack = 1 - smoothstep(-aa, aa, dTrack);
  if (aTrack > 0) {
    blendOver(px, 0x1e, 0x29, 0x3b, aTrack);
  }

  // 4. Speedometer active gradient arc (142 deg to 350 deg)
  const dActive = sdArc(x, y, 256, 236, 164, 142, 350, 34);
  const aActive = 1 - smoothstep(-aa, aa, dActive);
  if (aActive > 0) {
    const [ar, ag, ab] = accentColor(x, y);
    blendOver(px, ar, ag, ab, aActive);
  }

  // 5. Needle from (256, 276) to (358, 188)
  const dNeedle = sdSegment(x, y, 256, 276, 358, 188) - 12;
  const aNeedle = 1 - smoothstep(-aa, aa, dNeedle);
  if (aNeedle > 0) {
    const [ar, ag, ab] = accentColor(x, y);
    blendOver(px, ar, ag, ab, aNeedle);
  }

  // 6. Needle hub
  const dHubOuter = sdCircle(x, y, 256, 276, 24);
  const aHubOuter = 1 - smoothstep(-aa, aa, dHubOuter);
  if (aHubOuter > 0) {
    blendOver(px, 0xee, 0xf2, 0xf9, aHubOuter);
  }
  const dHubInner = sdCircle(x, y, 256, 276, 10);
  const aHubInner = 1 - smoothstep(-aa, aa, dHubInner);
  if (aHubInner > 0) {
    blendOver(px, 0x0f, 0x17, 0x2a, aHubInner);
  }

  // 7. Storage drive bar at bottom (128..384, 366..424)
  const dDrive = sdRoundedBox(x, y, 256, 395, 128, 29, 20);
  const aDrive = 1 - smoothstep(-aa, aa, dDrive);
  if (aDrive > 0) {
    blendOver(px, 0x1e, 0x29, 0x3b, aDrive);
  }
  const dDriveStroke = Math.abs(dDrive) - 5;
  const aDriveStroke = 1 - smoothstep(-aa, aa, dDriveStroke);
  if (aDriveStroke > 0) {
    const [ar, ag, ab] = accentColor(x, y);
    blendOver(px, ar, ag, ab, aDriveStroke);
  }

  // Drive indicators
  const dLedL = sdCircle(x, y, 170, 395, 10);
  const aLedL = 1 - smoothstep(-aa, aa, dLedL);
  if (aLedL > 0) {
    blendOver(px, 0x38, 0xbd, 0xf8, aLedL);
  }

  const dBar = sdRoundedBox(x, y, 255, 395, 55, 8, 8);
  const aBar = 1 - smoothstep(-aa, aa, dBar);
  if (aBar > 0) {
    const [ar, ag, ab] = accentColor(x, y);
    blendOver(px, ar, ag, ab, aBar);
  }

  const dLedR = sdCircle(x, y, 344, 395, 10);
  const aLedR = 1 - smoothstep(-aa, aa, dLedR);
  if (aLedR > 0) {
    blendOver(px, 0x34, 0xd3, 0x99, aLedR);
  }

  return px;
}

function renderRGBA(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 48 ? 4 : 2;
  const invSamples2 = 1 / (samples * samples);
  const scale = 512 / size;
  const aa = Math.max(0.8, scale * 0.65);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (px + (sx + 0.5) / samples) * scale;
          const v = (py + (sy + 0.5) / samples) * scale;
          const c = sampleIcon(u, v, aa);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }

      const avgA = a * invSamples2;
      const idx = (py * size + px) * 4;
      if (avgA > 0) {
        rgba[idx] = clamp(Math.round((r * invSamples2) / avgA), 0, 255);
        rgba[idx + 1] = clamp(Math.round((g * invSamples2) / avgA), 0, 255);
        rgba[idx + 2] = clamp(Math.round((b * invSamples2) / avgA), 0, 255);
        rgba[idx + 3] = clamp(Math.round(avgA * 255), 0, 255);
      }
    }
  }
  return rgba;
}

// --- Minimal PNG encoder (RGBA, 8-bit) ---
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // Add filter byte 0 per scanline
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// --- Multi-size ICO encoder (embeds PNG entries for 16x16, 32x32, 48x48) ---
function encodeICO(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // palette
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4);  // color planes
    dir.writeUInt16LE(32, 6); // bits per pixel
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

// --- Generate all assets ---
const TARGETS = [
  { file: 'favicon-16x16.png', size: 16 },
  { file: 'favicon-32x32.png', size: 32 },
  { file: 'favicon-48x48.png', size: 48 },
  { file: 'favicon-96x96.png', size: 96 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'android-chrome-192x192.png', size: 192 },
  { file: 'android-chrome-512x512.png', size: 512 }
];

const pngBySize = new Map();

for (const { file, size } of TARGETS) {
  const rgba = renderRGBA(size);
  const png = encodePNG(size, size, rgba);
  const outPath = path.join(ROOT, file);
  fs.writeFileSync(outPath, png);
  pngBySize.set(size, png);
  console.log(`Generated ${file} (${size}x${size}, ${png.length} bytes)`);
}

const icoBuffer = encodeICO([
  { size: 16, png: pngBySize.get(16) },
  { size: 32, png: pngBySize.get(32) },
  { size: 48, png: pngBySize.get(48) }
]);
const icoPath = path.join(ROOT, 'favicon.ico');
fs.writeFileSync(icoPath, icoBuffer);
console.log(`Generated favicon.ico (16/32/48 multi-size, ${icoBuffer.length} bytes)`);
