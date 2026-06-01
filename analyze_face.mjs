import { Jimp } from 'jimp';
import { downscaleAreaAverage } from './js/quantize.js';
import { Palettes } from './js/palette.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);
const palette = Palettes.perler;

function rgbToLab(r, g, b) {
  r = r/255; g = g/255; b = b/255;
  r = r > 0.04045 ? Math.pow((r+0.055)/1.055, 2.4) : r/12.92;
  g = g > 0.04045 ? Math.pow((g+0.055)/1.055, 2.4) : g/12.92;
  b = b > 0.04045 ? Math.pow((b+0.055)/1.055, 2.4) : b/12.92;
  let x = (r*0.4124564 + g*0.3575761 + b*0.1804375) / 0.95047;
  let y = (r*0.2126729 + g*0.7151522 + b*0.0721750) / 1.00000;
  let z = (r*0.0193339 + g*0.1191920 + b*0.9503041) / 1.08883;
  x = x > 0.008856 ? Math.pow(x, 1/3) : (7.787*x + 16/116);
  y = y > 0.008856 ? Math.pow(y, 1/3) : (7.787*y + 16/116);
  z = z > 0.008856 ? Math.pow(z, 1/3) : (7.787*z + 16/116);
  return { l: 116*y - 16, a: 500*(x-y), b: 200*(y-z) };
}
function ciede2000(l1, a1, b1, l2, a2, b2) {
  return Math.sqrt((l1-l2)**2 + (a1-a2)**2 + (b1-b2)**2);
}

// Full face region with raw data + quantized colors
console.log('=== Face region raw + quantized (rows 20-30, cols 25-45) ===');
for (let y = 20; y <= 30; y++) {
  let rowRaw = `R${y.toString().padStart(2)} raw:  `;
  let rowQ =   `R${y.toString().padStart(2)} quant: `;
  for (let x = 25; x <= 45; x++) {
    const i = y * GRID + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const bright = 0.299*r + 0.587*g + 0.114*b;
    
    const lab1 = rgbToLab(r, g, b);
    let bestIdx = 0, bestDist = Infinity;
    for (let pi = 0; pi < palette.length; pi++) {
      const c = palette[pi];
      const lab2 = rgbToLab(c.rgb.r, c.rgb.g, c.rgb.b);
      const d = ciede2000(lab1.l, lab1.a, lab1.b, lab2.l, lab2.a, lab2.b);
      if (d < bestDist) { bestDist = d; bestIdx = pi; }
    }
    const c = palette[bestIdx];
    
    const rawLabel = bright < 50 ? 'BLK' : bright > 200 ? 'WHT' : bright < 100 ? 'DAR' : bright < 150 ? 'MID' : 'LIG';
    const qLabel = c.name.includes('Black') ? 'BLK' : c.name.includes('White') ? 'WHT' : c.name.substring(0, 3).toUpperCase();
    
    rowRaw += rawLabel + ' ';
    rowQ += qLabel + ' ';
  }
  console.log(rowRaw);
  console.log(rowQ);
  console.log('');
}

// Show where the dark pixels actually ended up
console.log('=== Dark pixels (minB < 30) in face area ===');
for (let y = 20; y <= 30; y++) {
  for (let x = 25; x <= 45; x++) {
    const i = y * GRID + x;
    if (minBright[i] < 30) {
      const idx = i * 4;
      const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
      const bright = 0.299*r + 0.587*g + 0.114*b;
      console.log(`  [${x},${y}] raw RGB(${r},${g},${b}) B=${bright.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`);
    }
  }
}
