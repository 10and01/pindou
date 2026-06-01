import { Jimp } from 'jimp';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID_W = 61, GRID_H = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID_W, GRID_H, srcData);

// Print face/eye region (rows 15-30, cols 20-50) with full data
console.log('=== Face region (rows 15-30, cols 20-50) ===');
for (let y = 15; y <= 30; y++) {
  let row = `R${y.toString().padStart(2)} `;
  for (let x = 20; x <= 50; x++) {
    const i = y * GRID_W + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    const contrast = maxBright[i] - minBright[i];
    
    let label;
    if (bright < 40) label = 'BLK';
    else if (bright > 220) label = 'WHT';
    else if (bright < 80) label = 'DAR';
    else if (bright < 130) label = 'MID';
    else if (bright < 180) label = 'LIG';
    else label = 'BRI';
    
    row += `${x.toString().padStart(2)}:${label}(b=${bright.toFixed(0)},c=${contrast.toFixed(0)},min=${minBright[i].toFixed(0)},max=${maxBright[i].toFixed(0)}) `;
  }
  console.log(row);
}

// Find high-contrast pixels in face region
console.log('\n=== High contrast pixels in face (contrast>100, rows 15-30, cols 20-50) ===');
for (let y = 15; y <= 30; y++) {
  for (let x = 20; x <= 50; x++) {
    const i = y * GRID_W + x;
    const contrast = maxBright[i] - minBright[i];
    if (contrast > 100) {
      const idx = i * 4;
      const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
      const bright = 0.299*r + 0.587*g + 0.114*b;
      console.log(`  [${x},${y}] RGB(${r.toString().padStart(3)},${g.toString().padStart(3)},${b.toString().padStart(3)}) B=${bright.toFixed(0)} contrast=${contrast.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`);
    }
  }
}

// Tail/hand junction region (rows 35-55, cols 40-60)
console.log('\n=== Tail/hand junction (rows 35-55, cols 40-60) ===');
for (let y = 35; y <= 55; y++) {
  let row = `R${y.toString().padStart(2)} `;
  for (let x = 40; x <= 60; x++) {
    const i = y * GRID_W + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    let label = bright < 50 ? 'BLK' : bright > 200 ? 'WHT' : bright < 100 ? 'DAR' : 'LIG';
    row += `${x}:${label}(${bright.toFixed(0)}) `;
  }
  console.log(row);
}
