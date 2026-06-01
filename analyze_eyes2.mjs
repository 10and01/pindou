import { Jimp } from 'jimp';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

console.log('=== All high-contrast pixels (contrast > 120, brightness < 140) ===');
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const i = y * GRID + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    const contrast = maxBright[i] - minBright[i];
    if (contrast > 120 && bright < 140) {
      console.log(`  [${x.toString().padStart(2)},${y.toString().padStart(2)}] RGB(${r.toString().padStart(3)},${g.toString().padStart(3)},${b.toString().padStart(3)}) B=${bright.toFixed(0)} contrast=${contrast.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`);
    }
  }
}

console.log('\n=== Face region full map (rows 10-25, cols 20-55) ===');
console.log('Legend: B=brightness, C=contrast, .=low contrast, #=high contrast dark, *=high contrast light');
for (let y = 10; y <= 25; y++) {
  let row = `Row ${y.toString().padStart(2)} `;
  for (let x = 20; x <= 55; x++) {
    const i = y * GRID + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    const contrast = maxBright[i] - minBright[i];
    if (contrast > 120 && bright < 100) row += '#';
    else if (contrast > 120 && bright > 180) row += '*';
    else if (contrast > 80) row += '+';
    else row += '.';
  }
  console.log(row);
}
