// Membuat ikon PNG Lockin saat build dari bentuk logo SVG asli.
// Cara ini membuat ikon HP tetap tersedia di GitHub Pages/VPS tanpa
// mengharuskan file biner ikut ter-commit.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, process.argv[2] || 'dist');

const shapes = [
  {
    color: [0x21, 0x96, 0xf3],
    points: [[15, 0], [20.4545, 5.33333], [0, 25.3333], [0, 14.6667]],
  },
  {
    color: [0x0d, 0x47, 0xa1],
    points: [
      [2.90827, 28.177], [15, 40], [30, 25.3334], [30, 14.6667],
      [20.4545, 5.33337], [0, 25.3334], [0.0041688, 25.3375],
      [20.4545, 5.33337], [20.4545, 20.6667], [11.25, 29.6667],
      [11.25, 20.1324],
    ],
  },
];

function inside(x, y, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      hit = !hit;
    }
  }
  return hit;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}

function png(size, tx, ty, scale, background) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const samples = 4; // 4x4 supersampling agar tepi logo halus

  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; // filter None
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = (x + (sx + 0.5) / samples - tx) / scale;
          const py = (y + (sy + 0.5) / samples - ty) / scale;
          let color = background;
          for (const shape of shapes) {
            if (inside(px, py, shape.points)) color = shape.color;
          }
          if (color) {
            r += color[0]; g += color[1]; b += color[2]; a += 255;
          }
        }
      }
      const n = samples * samples;
      const i = row + 1 + x * 4;
      if (a > 0) {
        raw[i] = Math.round((r * 255) / a);
        raw[i + 1] = Math.round((g * 255) / a);
        raw[i + 2] = Math.round((b * 255) / a);
        raw[i + 3] = Math.round(a / n);
      }
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
const white = [255, 255, 255];
const icons = [
  ['icon-192.png', png(192, 73.5 * 192 / 512, 20.5 * 192 / 512, 11.776 * 192 / 512, null)],
  ['icon-512.png', png(512, 73.5, 20.5, 11.776, null)],
  ['icon-maskable-512.png', png(512, 133, 97.3, 7.936, white)],
  ['apple-touch-icon.png', png(180, 35, 20, 3.525, white)],
];
for (const [name, data] of icons) {
  writeFileSync(join(outDir, name), data);
  console.log(`ikon dibuat: ${name} (${data.length} byte)`);
}
