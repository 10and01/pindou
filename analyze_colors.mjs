import { Jimp } from 'jimp';
import { Palettes } from './js/palette.js';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const palette = Palettes.perler;

const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

// Find green palette colors
const greenIndices = [];
for (let i = 0; i < palette.length; i++) {
  const c = palette[i];
  const hsl = rgbToHsl(c.rgb.r, c.rgb.g, c.rgb.b);
  if (hsl.h >= 80 && hsl.h <= 160 && hsl.s > 0.15) {
    greenIndices.push({ idx: i, name: c.name, hex: c.hex, rgb: c.rgb, hsl });
  }
}
console.log('Green palette colors:');
greenIndices.forEach(g => console.log(`  ${g.name}: ${g.hex} H=${Math.round(g.hsl.h)} S=${g.hsl.s.toFixed(2)}`));

// For each pixel, find nearest color and see which are green
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;
  if (max === min) { h = s = 0; }
  else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return { h: h * 360, s, l };
}

function ciede2000(l1, a1, b1, l2, a2, b2) {
  // Simplified Euclidean in Lab for analysis
  return Math.sqrt((l1-l2)**2 + (a1-a2)**2 + (b1-b2)**2);
}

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

const greenIdxSet = new Set(greenIndices.map(g => g.idx));

console.log('\n--- Green pixel locations in quantized output ---');
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const idx = (y * GRID + x) * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    
    // Find nearest palette color
    let bestIdx = 0, bestDist = Infinity;
    const lab1 = rgbToLab(r, g, b);
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const lab2 = rgbToLab(c.rgb.r, c.rgb.g, c.rgb.b);
      const d = ciede2000(lab1.l, lab1.a, lab1.b, lab2.l, lab2.a, lab2.b);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    
    if (greenIdxSet.has(bestIdx)) {
      const c = palette[bestIdx];
      const srcHsl = rgbToHsl(r, g, b);
      console.log(`  (${x},${y}): source RGB(${r},${g},${b}) HSL(h=${Math.round(srcHsl.h)},s=${srcHsl.s.toFixed(2)},l=${srcHsl.l.toFixed(2)}) -> ${c.name} ${c.hex}`);
    }
  }
}

// Also analyze eye region (roughly where eyes are in the image)
console.log('\n--- Eye region analysis (rows 12-22, cols 20-40) ---');
for (let y = 12; y <= 22; y++) {
  let row = '';
  for (let x = 20; x <= 40; x++) {
    const idx = (y * GRID + x) * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    let bestIdx = 0, bestDist = Infinity;
    const lab1 = rgbToLab(r, g, b);
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const lab2 = rgbToLab(c.rgb.r, c.rgb.g, c.rgb.b);
      const d = ciede2000(lab1.l, lab1.a, lab1.b, lab2.l, lab2.a, lab2.b);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    const c = palette[bestIdx];
    // Abbreviate color name
    const name = c.name.replace(/[a-z\s]/g, '').substring(0, 3);
    row += name.padStart(4);
  }
  console.log(`Row ${y.toString().padStart(2)}:${row}`);
}

// Analyze edge region for black outline discontinuity
console.log('\n--- Edge discontinuity check (left ear tip region, rows 0-15) ---');
for (let y = 0; y <= 15; y++) {
  let row = '';
  for (let x = 0; x <= 20; x++) {
    const idx = (y * GRID + x) * 4;
    const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
    let bestIdx = 0, bestDist = Infinity;
    const lab1 = rgbToLab(r, g, b);
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const lab2 = rgbToLab(c.rgb.r, c.rgb.g, c.rgb.b);
      const d = ciede2000(lab1.l, lab1.a, lab1.b, lab2.l, lab2.a, lab2.b);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    }
    const c = palette[bestIdx];
    const name = c.name.includes('Black') ? 'BLK' : c.name.replace(/[a-z\s]/g, '').substring(0, 3);
    row += name.padStart(4);
  }
  console.log(`Row ${y.toString().padStart(2)}:${row}`);
}
