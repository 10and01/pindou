import { Jimp } from 'jimp';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

// Eye regions from visual inspection:
// Right eye (image left): around (27, 16) to (29, 18)
// Left eye (image right): around (49, 19) to (51, 21)

console.log('=== Right eye region (image left side) ===');
for (let y = 14; y <= 20; y++) {
  let row = '';
  for (let x = 25; x <= 32; x++) {
    const idx = (y * GRID + x) * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    const i = y * GRID + x;
    row += ` [${x},${y}] RGB(${r.toString().padStart(3)},${g.toString().padStart(3)},${b.toString().padStart(3)}) B=${bright.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`;
  }
  console.log(`Row ${y}:${row}`);
}

console.log('\n=== Left eye region (image right side) ===');
for (let y = 16; y <= 22; y++) {
  let row = '';
  for (let x = 47; x <= 54; x++) {
    const idx = (y * GRID + x) * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    const i = y * GRID + x;
    row += ` [${x},${y}] RGB(${r.toString().padStart(3)},${g.toString().padStart(3)},${b.toString().padStart(3)}) B=${bright.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`;
  }
  console.log(`Row ${y}:${row}`);
}
