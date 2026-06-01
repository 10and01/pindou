import { Jimp } from 'jimp';
import { Palettes } from './js/palette.js';

const palette = Palettes.perler;
const GRID = 64;

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

function rgbToLab(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  const z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041;
  const xr = x / 0.95047, yr = y / 1.00000, zr = z / 1.08883;
  const fx = xr > 0.008856 ? Math.pow(xr, 1/3) : 7.787 * xr + 16/116;
  const fy = yr > 0.008856 ? Math.pow(yr, 1/3) : 7.787 * yr + 16/116;
  const fz = zr > 0.008856 ? Math.pow(zr, 1/3) : 7.787 * zr + 16/116;
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function ciede2000(lab1, lab2) {
  // 简化版 Lab 距离（不是完整CIEDE2000，但足够用于分析）
  const dL = lab1.L - lab2.L;
  const da = lab1.a - lab2.a;
  const db = lab1.b - lab2.b;
  return Math.sqrt(dL*dL + da*da + db*db);
}

async function analyze(name) {
  const img = await Jimp.read(`output-${name}.png`);
  img.resize({ w: GRID, h: GRID, mode: 'nearestNeighbor' });
  const data = img.bitmap.data;
  const indices = new Int16Array(GRID * GRID);

  // 将 RGB 转回索引
  for (let i = 0; i < GRID * GRID; i++) {
    const idx = i * 4;
    let best = 0, bestD = Infinity;
    for (let p = 0; p < palette.length; p++) {
      const rgb = palette[p].rgb;
      const d = (data[idx] - rgb.r)**2 + (data[idx+1] - rgb.g)**2 + (data[idx+2] - rgb.b)**2;
      if (d < bestD) { bestD = d; best = p; }
    }
    indices[i] = best;
  }

  // 1. 颜色使用数
  const used = new Set();
  for (const idx of indices) used.add(idx);
  const colorCount = used.size;

  // 2. 孤立点数（4邻域全不同）
  let isolatedCount = 0;
  for (let y = 1; y < GRID - 1; y++) {
    for (let x = 1; x < GRID - 1; x++) {
      const i = y * GRID + x;
      const c = indices[i];
      let same = 0;
      if (indices[i - GRID] === c) same++;
      if (indices[i + GRID] === c) same++;
      if (indices[i - 1] === c) same++;
      if (indices[i + 1] === c) same++;
      if (same === 0) isolatedCount++;
    }
  }

  // 3. 平坦区域纯净度（假设身体区域是中心区域 20x20）
  const cx = Math.floor(GRID / 2);
  const cy = Math.floor(GRID * 0.55); // 皮卡丘身体偏下
  let flatVariance = 0;
  let flatPixels = 0;
  for (let y = cy - 8; y < cy + 8; y++) {
    for (let x = cx - 8; x < cx + 8; x++) {
      if (x < 0 || x >= GRID || y < 0 || y >= GRID) continue;
      const i = y * GRID + x;
      const c = palette[indices[i]];
      flatVariance += (c.rgb.r ** 2 + c.rgb.g ** 2 + c.rgb.b ** 2);
      flatPixels++;
    }
  }
  const flatMean = flatVariance / flatPixels;
  let flatVar = 0;
  for (let y = cy - 8; y < cy + 8; y++) {
    for (let x = cx - 8; x < cx + 8; x++) {
      if (x < 0 || x >= GRID || y < 0 || y >= GRID) continue;
      const i = y * GRID + x;
      const c = palette[indices[i]];
      const v = c.rgb.r ** 2 + c.rgb.g ** 2 + c.rgb.b ** 2;
      flatVar += (v - flatMean) ** 2;
    }
  }
  flatVar = Math.sqrt(flatVar / flatPixels);

  // 4. 边缘对比度（上边缘轮廓区域）
  let edgeContrast = 0;
  let edgePairs = 0;
  for (let y = 2; y < GRID - 2; y++) {
    for (let x = 2; x < GRID - 2; x++) {
      const i = y * GRID + x;
      const c1 = palette[indices[i]];
      const c2 = palette[indices[i - GRID]]; // 上方像素
      const lab1 = rgbToLab(c1.rgb.r, c1.rgb.g, c1.rgb.b);
      const lab2 = rgbToLab(c2.rgb.r, c2.rgb.g, c2.rgb.b);
      const d = Math.abs(lab1.L - lab2.L) + Math.abs(lab1.a - lab2.a) + Math.abs(lab1.b - lab2.b);
      if (d > 30) { // 只统计明显边缘
        edgeContrast += d;
        edgePairs++;
      }
    }
  }
  const avgEdgeContrast = edgePairs > 0 ? edgeContrast / edgePairs : 0;

  return {
    name,
    colorCount,
    isolatedCount,
    flatVar: Math.round(flatVar),
    avgEdgeContrast: Math.round(avgEdgeContrast),
    edgePairs,
  };
}

const names = [
  '01-nearest',
  '02-floyd',
  '03-edge-aware',
  '04-adaptive',
  '05-atkinson',
  '06-bayer',
  '07-kmeans',
  '08-spq',
];

console.log('\n算法对比分析（64x64 皮卡丘）\n');
console.log('算法'.padEnd(16), '颜色数'.padEnd(8), '孤立点'.padEnd(8), '平坦方差'.padEnd(10), '边缘对比度'.padEnd(12), '边缘对数');
console.log('-'.repeat(70));

for (const name of names) {
  const r = await analyze(name);
  console.log(
    r.name.padEnd(16),
    String(r.colorCount).padEnd(8),
    String(r.isolatedCount).padEnd(8),
    String(r.flatVar).padEnd(10),
    String(r.avgEdgeContrast).padEnd(12),
    r.edgePairs
  );
}

console.log('\n指标说明：');
console.log('- 颜色数: 使用的拼豆颜色种类，越少越省成本');
console.log('- 孤立点: 4邻域全不同色的像素数，越少越干净（0最好）');
console.log('- 平坦方差: 身体区域颜色波动，越小越纯净');
console.log('- 边缘对比度: 轮廓处明暗差异，越大轮廓越清晰');
