import sharp from 'sharp';
import Jimp from 'jimp';
import fs from 'fs';
import { downscaleAreaAverage, cleanBlockQuantize } from './js/quantize.js';
import { Palettes } from './js/palette.js';

const width = 32, height = 32;
const palette = Palettes.Perler;
const paletteRGB = palette.map(c => [c.rgb.r, c.rgb.g, c.rgb.b]);

const imgBuf = fs.readFileSync('demo-original.png');
const src = await sharp(imgBuf).resize(width * 4, height * 4, { kernel: 'lanczos3' }).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
const small = await sharp(imgBuf).resize(width, height, { kernel: 'lanczos3' }).raw().ensureAlpha().toBuffer({ resolveWithObject: true });

const avg = downscaleAreaAverage(src.info.width, src.info.height, width, height, src.data);

const idxNearest = new Int16Array(width * height);
for (let i = 0; i < width * height; i++) {
  const p = i * 4;
  let best = 0, bestD = Infinity;
  for (let j = 0; j < palette.length; j++) {
    const d = (avg[p] - palette[j].rgb.r) ** 2 + (avg[p + 1] - palette[j].rgb.g) ** 2 + (avg[p + 2] - palette[j].rgb.b) ** 2;
    if (d < bestD) { bestD = d; best = j; }
  }
  idxNearest[i] = best;
}

function idxToImageData(indices, w, h) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const c = palette[indices[i]].rgb;
    d[i * 4] = c.r; d[i * 4 + 1] = c.g; d[i * 4 + 2] = c.b; d[i * 4 + 3] = 255;
  }
  return d;
}

const idxClean = cleanBlockQuantize(avg, width, height, palette);

function countIsolated(indices, w, h) {
  let isolated = 0;
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = indices[y * w + x];
      let same = 0;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && indices[ny * w + nx] === c) same++;
      }
      if (same === 0) isolated++;
    }
  }
  return isolated;
}

function countSmallBlocks(indices, w, h) {
  const seen = new Uint8Array(w * h);
  let small = 0, colorSet = new Set();
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (seen[i]) continue;
      const c = indices[i];
      colorSet.add(c);
      const q = [i]; seen[i] = 1;
      let size = 0;
      while (q.length) {
        const ci = q.pop();
        size++;
        const cx = ci % w, cy = Math.floor(ci / w);
        for (const [dx, dy] of dirs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
            const ni = ny * w + nx;
            if (!seen[ni] && indices[ni] === c) { seen[ni] = 1; q.push(ni); }
          }
        }
      }
      if (size <= 2) small++;
    }
  }
  return { small, colors: colorSet.size };
}

function edgeContrast(indices, w, h) {
  let sum = 0;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const c1 = palette[indices[y * w + x]].rgb;
      const c2 = palette[indices[y * w + x + 1]].rgb;
      const c3 = palette[indices[(y + 1) * w + x]].rgb;
      sum += Math.sqrt((c1.r - c2.r) ** 2 + (c1.g - c2.g) ** 2 + (c1.b - c2.b) ** 2);
      sum += Math.sqrt((c1.r - c3.r) ** 2 + (c1.g - c3.g) ** 2 + (c1.b - c3.b) ** 2);
    }
  }
  return Math.round(sum);
}

const nearestMetrics = { isolated: countIsolated(idxNearest, width, height), ...countSmallBlocks(idxNearest, width, height), edge: edgeContrast(idxNearest, width, height) };
const cleanMetrics = { isolated: countIsolated(idxClean, width, height), ...countSmallBlocks(idxClean, width, height), edge: edgeContrast(idxClean, width, height) };

console.log('\nNearest        ', nearestMetrics.colors, '色', nearestMetrics.isolated, '孤立点', nearestMetrics.edge, '对比度', nearestMetrics.small, '小碎块');
console.log('CleanBlock v5  ', cleanMetrics.colors, '色', cleanMetrics.isolated, '孤立点', cleanMetrics.edge, '对比度', cleanMetrics.small, '小碎块');

const cell = 24;
const jNearest = new Jimp(width * cell, height * cell);
const jClean = new Jimp(width * cell, height * cell);
const dN = idxToImageData(idxNearest, width, height);
const dC = idxToImageData(idxClean, width, height);

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const cN = palette[idxNearest[y * width + x]].rgb;
    const cC = palette[idxClean[y * width + x]].rgb;
    for (let dy = 0; dy < cell; dy++) {
      for (let dx = 0; dx < cell; dx++) {
        jNearest.setPixelColor(Jimp.rgbaToInt(cN.r, cN.g, cN.b, 255), x * cell + dx, y * cell + dy);
        jClean.setPixelColor(Jimp.rgbaToInt(cC.r, cC.g, cC.b, 255), x * cell + dx, y * cell + dy);
      }
    }
  }
}

const combo = new Jimp(width * cell * 2 + 20, height * cell + 40, 0xEEEEEEFF);
combo.composite(jNearest, 0, 20);
combo.composite(jClean, width * cell + 20, 20);

const font = await Jimp.loadFont(Jimp.FONT_SANS_16_BLACK);
combo.print(font, 10, 0, 'Nearest');
combo.print(font, width * cell + 30, 0, 'CleanBlock v5');
await combo.writeAsync('output-collage.png');
console.log('✓ output-collage.png');
