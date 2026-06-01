import { Jimp } from 'jimp';
import { Palettes, findNearestColor } from './js/palette.js';
import {
  downscaleAreaAverage,
  cleanBlockQuantize,
} from './js/quantize.js';

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

async function main() {
  const GRID = 64;
  const CELL = 12;
  const image = await Jimp.read('demo-original.png');
  const srcW = image.bitmap.width;
  const srcH = image.bitmap.height;
  const srcData = image.bitmap.data;

  const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);
  const palette = Palettes.perler;

  console.time('cleanblock-v2');
  const indices = cleanBlockQuantize(smallData, GRID, GRID, palette, minBright, maxBright);
  console.timeEnd('cleanblock-v2');

  const out = new Jimp({ width: GRID, height: GRID });
  for (let i = 0; i < GRID * GRID; i++) {
    const idx = i * 4;
    const color = palette[indices[i]];
    const rgb = hexToRgb(color.hex);
    out.bitmap.data[idx] = rgb.r;
    out.bitmap.data[idx + 1] = rgb.g;
    out.bitmap.data[idx + 2] = rgb.b;
    out.bitmap.data[idx + 3] = 255;
  }

  const scaled = out.resize({ w: GRID * CELL, h: GRID * CELL, mode: 'nearestNeighbor' });
  await scaled.write('compare-cleanblock-v2.png');
  console.log('✓ compare-cleanblock-v2.png');
}

main().catch(console.error);
