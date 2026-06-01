import { Jimp } from 'jimp';
import { Palettes } from './js/palette.js';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

// --- Nearest Neighbor ---
function nearestQuantize(data, w, h, palette) {
  const indices = new Int16Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    let best = 0, bestD = Infinity;
    for (let j = 0; j < palette.length; j++) {
      const d = (data[p] - palette[j].rgb.r)**2 + (data[p+1] - palette[j].rgb.g)**2 + (data[p+2] - palette[j].rgb.b)**2;
      if (d < bestD) { bestD = d; best = j; }
    }
    indices[i] = best;
  }
  return indices;
}

// --- CleanBlock v1 (original) ---
function cleanBlockV1(imageData, width, height, palette) {
  const indices = new Int16Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    let best = 0, bestD = Infinity;
    for (let j = 0; j < palette.length; j++) {
      const d = (imageData[idx] - palette[j].rgb.r)**2 + (imageData[idx+1] - palette[j].rgb.g)**2 + (imageData[idx+2] - palette[j].rgb.b)**2;
      if (d < bestD) { bestD = d; best = j; }
    }
    indices[i] = best;
  }
  const dirs = [[0,-1],[0,1],[-1,0],[1,0]];
  let changed = true, iterations = 0;
  while (changed && iterations < 3) {
    changed = false; iterations++;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x, c = indices[i];
        let sameCount = 0; const neighbors = [];
        for (const [dx,dy] of dirs) {
          const ni = (y+dy)*width+(x+dx);
          neighbors.push(indices[ni]);
          if (indices[ni] === c) sameCount++;
        }
        if (sameCount <= 1) {
          const freq = {};
          let mode = neighbors[0], maxCount = 0;
          for (const v of neighbors) {
            freq[v] = (freq[v]||0)+1;
            if (freq[v] > maxCount) { maxCount = freq[v]; mode = v; }
          }
          if (mode !== c) { indices[i] = mode; changed = true; }
        }
      }
    }
  }
  return indices;
}

// --- CleanBlock v7.5 (current) ---
// Import from current module
const { cleanBlockQuantize } = await import('./js/quantize.js');

const palette = Palettes.perler;
const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

const idxNearest = nearestQuantize(smallData, GRID, GRID, palette);
const idxV1 = cleanBlockV1(smallData, GRID, GRID, palette);
const idxV75 = cleanBlockQuantize(smallData, GRID, GRID, palette, minBright, maxBright);

function render(indices, label) {
  const out = new Jimp({ width: GRID, height: GRID });
  for (let i = 0; i < GRID * GRID; i++) {
    const c = palette[indices[i]];
    const rgb = hexToRgb(c.hex);
    out.bitmap.data[i*4] = rgb.r;
    out.bitmap.data[i*4+1] = rgb.g;
    out.bitmap.data[i*4+2] = rgb.b;
    out.bitmap.data[i*4+3] = 255;
  }
  return out.resize({ w: GRID * 12, h: GRID * 12, mode: 'nearestNeighbor' });
}

const jNearest = render(idxNearest, 'Nearest');
const jV1 = render(idxV1, 'CleanBlock v1');
const jV75 = render(idxV75, 'CleanBlock v7.5');

// Save individual images
await jNearest.write('compare-nearest.png');
await jV1.write('compare-v1.png');
await jV75.write('compare-v75.png');

// Create collage
const CELL = 12;
const PAD = 20;
const collage = new Jimp({ width: GRID * CELL * 3 + PAD * 4, height: GRID * CELL + PAD * 3, color: 0xF5F5F5FF });
collage.composite(jNearest, PAD, PAD);
collage.composite(jV1, PAD * 2 + GRID * CELL, PAD);
collage.composite(jV75, PAD * 3 + GRID * CELL * 2, PAD);

await collage.write('algorithm-comparison.png');
console.log('✓ algorithm-comparison.png');

// Metrics
function countIsolated(indices, w, h) {
  let isolated = 0;
  const dirs = [[0,1],[0,-1],[1,0],[-1,0]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = indices[y*w+x];
      let same = 0;
      for (const [dx,dy] of dirs) {
        const nx=x+dx, ny=y+dy;
        if (nx>=0&&nx<w&&ny>=0&&ny<h&&indices[ny*w+nx]===c) same++;
      }
      if (same === 0) isolated++;
    }
  }
  return isolated;
}

function countColors(indices) {
  return new Set(indices).size;
}

function edgeContrast(indices, w, h, pal) {
  let sum = 0;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const c1 = pal[indices[y*w+x]].rgb;
      const c2 = pal[indices[y*w+x+1]].rgb;
      const c3 = pal[indices[(y+1)*w+x]].rgb;
      sum += Math.sqrt((c1.r-c2.r)**2+(c1.g-c2.g)**2+(c1.b-c2.b)**2);
      sum += Math.sqrt((c1.r-c3.r)**2+(c1.g-c3.g)**2+(c1.b-c3.b)**2);
    }
  }
  return Math.round(sum);
}

function countSmallBlocks(indices, w, h) {
  const seen = new Uint8Array(w*h);
  let small = 0;
  const dirs = [[0,1],[0,-1],[1,0],[-1,0]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y*w+x;
      if (seen[i]) continue;
      const c = indices[i];
      const q = [i]; seen[i] = 1;
      let size = 0;
      while (q.length) {
        const ci = q.pop();
        size++;
        const cx = ci%w, cy = Math.floor(ci/w);
        for (const [dx,dy] of dirs) {
          const nx=cx+dx, ny=cy+dy;
          if (nx>=0&&nx<w&&ny>=0&&ny<h) {
            const ni = ny*w+nx;
            if (!seen[ni] && indices[ni]===c) { seen[ni]=1; q.push(ni); }
          }
        }
      }
      if (size <= 2) small++;
    }
  }
  return small;
}

console.log('\n=== Algorithm Comparison (64x64, Perler) ===');
console.log('Metric              Nearest   CleanBlock v1   CleanBlock v7.5');
console.log('---------------------------------------------------------------');
for (const [name, idx] of [['Nearest', idxNearest], ['CleanBlock v1', idxV1], ['CleanBlock v7.5', idxV75]]) {
  console.log(`${name.padEnd(18)} ${countColors(idx).toString().padStart(3)}色    ${countIsolated(idx,GRID,GRID).toString().padStart(3)}孤立点    ${edgeContrast(idx,GRID,GRID,palette).toString().padStart(4)}对比度    ${countSmallBlocks(idx,GRID,GRID).toString().padStart(4)}小碎块`);
}
