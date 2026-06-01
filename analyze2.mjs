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

async function analyze(name) {
  const img = await Jimp.read(`compare-${name}.png`);
  img.resize({ w: GRID, h: GRID, mode: 'nearestNeighbor' });
  const data = img.bitmap.data;
  const indices = new Int16Array(GRID * GRID);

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

  const used = new Set();
  for (const idx of indices) used.add(idx);
  const colorCount = used.size;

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

  // 边缘对比度
  let edgeContrast = 0;
  let edgePairs = 0;
  for (let y = 2; y < GRID - 2; y++) {
    for (let x = 2; x < GRID - 2; x++) {
      const i = y * GRID + x;
      const c1 = palette[indices[i]];
      const c2 = palette[indices[i - GRID]];
      const lab1 = rgbToLab(c1.rgb.r, c1.rgb.g, c1.rgb.b);
      const lab2 = rgbToLab(c2.rgb.r, c2.rgb.g, c2.rgb.b);
      const d = Math.abs(lab1.L - lab2.L) + Math.abs(lab1.a - lab2.a) + Math.abs(lab1.b - lab2.b);
      if (d > 30) {
        edgeContrast += d;
        edgePairs++;
      }
    }
  }
  const avgEdgeContrast = edgePairs > 0 ? Math.round(edgeContrast / edgePairs) : 0;

  // 连通域统计：面积<=2的小区域数量
  const visited = new Uint8Array(GRID * GRID);
  let tinyRegions = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (visited[i]) continue;
      const color = indices[i];
      const stack = [[x, y]];
      const region = [];
      visited[i] = 1;
      while (stack.length > 0) {
        const [cx, cy] = stack.pop();
        const ci = cy * GRID + cx;
        region.push(ci);
        for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID) {
            const ni = ny * GRID + nx;
            if (!visited[ni] && indices[ni] === color) {
              visited[ni] = 1;
              stack.push([nx, ny]);
            }
          }
        }
      }
      if (region.length <= 2) tinyRegions++;
    }
  }

  return { name, colorCount, isolatedCount, avgEdgeContrast, tinyRegions };
}

const names = ['nearest', 'kmeans', 'spq', 'cleanblock'];

console.log('\n候选算法对比分析（64x64 皮卡丘）\n');
console.log('算法'.padEnd(14), '颜色数'.padEnd(8), '孤立点'.padEnd(8), '边缘对比度'.padEnd(12), '小区域(≤2)');
console.log('-'.repeat(60));

for (const name of names) {
  const r = await analyze(name);
  console.log(
    r.name.padEnd(14),
    String(r.colorCount).padEnd(8),
    String(r.isolatedCount).padEnd(8),
    String(r.avgEdgeContrast).padEnd(12),
    r.tinyRegions
  );
}

console.log('\n指标说明：');
console.log('- 颜色数: 使用的拼豆颜色种类');
console.log('- 孤立点: 4邻域全不同色的像素数（杂色点）');
console.log('- 边缘对比度: 轮廓清晰度');
console.log('- 小区域(≤2): 面积1-2格的连通色块数量（越多越碎）');
