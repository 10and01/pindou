import { Jimp } from 'jimp';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

console.log('=== All very dark pixels (minB < 30) ===');
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const i = y * GRID + x;
    if (minBright[i] < 30) {
      const idx = i * 4;
      const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
      const bright = 0.299*r + 0.587*g + 0.114*b;
      const contrast = maxBright[i] - minBright[i];
      console.log(`  [${x.toString().padStart(2)},${y.toString().padStart(2)}] RGB(${r.toString().padStart(3)},${g.toString().padStart(3)},${b.toString().padStart(3)}) B=${bright.toFixed(0)} contrast=${contrast.toFixed(0)} min=${minBright[i].toFixed(0)} max=${maxBright[i].toFixed(0)}`);
    }
  }
}

console.log('\n=== Face region: actual quantized colors (rows 20-28, cols 35-55) ===');
const { Palettes } = await import('./js/palette.js');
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

for (let y = 20; y <= 28; y++) {
  let row = `Row ${y.toString().padStart(2)} `;
  for (let x = 35; x <= 55; x++) {
    const i = y * GRID + x;
    const idx = i * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    const lab1 = rgbToLab(r, g, b);
    let bestIdx = 0, bestDist = Infinity;
    for (let pi = 0; pi < palette.length; pi++) {
      const c = palette[pi];
      const lab2 = rgbToLab(c.rgb.r, c.rgb.g, c.rgb.b);
      const d = ciede2000(lab1.l, lab1.a, lab1.b, lab2.l, lab2.a, lab2.b);
      if (d < bestDist) { bestDist = d; bestIdx = pi; }
    }
    const c = palette[bestIdx];
    const name = c.name.includes('Black') ? 'BLK' : c.name.includes('White') ? 'WHT' : c.name.replace(/[a-z\s]/g, '').substring(0, 3);
    row += name.padStart(4);
  }
  console.log(row);
}
