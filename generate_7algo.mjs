import { Jimp } from 'jimp';
import { Palettes, findNearestColor, rgbToLab, ciede2000 } from './js/palette.js';
import { downscaleAreaAverage } from './js/quantize.js';

const GRID = 64;
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const palette = Palettes.perler;
const { data: smallData } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

// ============================================================
// 1. Nearest — 最近邻
// ============================================================
function nearest(data, w, h) {
  const idx = new Int16Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    idx[i] = findNearestColor(data[p], data[p + 1], data[p + 2], palette);
  }
  return idx;
}

// ============================================================
// 2. Floyd-Steinberg — 误差扩散
// ============================================================
function floydSteinberg(data, w, h) {
  const buf = new Float64Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = data[i * 4];
    buf[i * 3 + 1] = data[i * 4 + 1];
    buf[i * 3 + 2] = data[i * 4 + 2];
  }
  const idx = new Int16Array(w * h);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
      const c = findNearestColor(r, g, b, palette);
      idx[i] = c;
      const t = palette[c].rgb;
      const er = r - t.r, eg = g - t.g, eb = b - t.b;
      // FS kernel: [7,3,5,1] / 16
      const spread = [
        { dx: 1, dy: 0, w: 7 },
        { dx: -1, dy: 1, w: 3 },
        { dx: 0, dy: 1, w: 5 },
        { dx: 1, dy: 1, w: 1 },
      ];
      for (const s of spread) {
        const nx = x + s.dx, ny = y + s.dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = ny * w + nx;
          buf[ni * 3] += er * s.w / 16;
          buf[ni * 3 + 1] += eg * s.w / 16;
          buf[ni * 3 + 2] += eb * s.w / 16;
        }
      }
    }
  }
  return idx;
}

// ============================================================
// 3. Edge-Aware FS — 边缘感知误差扩散
// ============================================================
function edgeAwareFS(data, w, h) {
  // Sobel edge map
  const edge = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -1 * data[(i - w - 1) * 4] + 1 * data[(i - w + 1) * 4]
        - 2 * data[(i - 1) * 4]     + 2 * data[(i + 1) * 4]
        - 1 * data[(i + w - 1) * 4] + 1 * data[(i + w + 1) * 4];
      const gy =
        -1 * data[(i - w - 1) * 4] - 2 * data[(i - w) * 4] - 1 * data[(i - w + 1) * 4]
        + 1 * data[(i + w - 1) * 4] + 2 * data[(i + w) * 4] + 1 * data[(i + w + 1) * 4];
      edge[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  const buf = new Float64Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = data[i * 4];
    buf[i * 3 + 1] = data[i * 4 + 1];
    buf[i * 3 + 2] = data[i * 4 + 2];
  }
  const idx = new Int16Array(w * h);

  for (let y = 0; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
      const c = findNearestColor(r, g, b, palette);
      idx[i] = c;
      const t = palette[c].rgb;
      const er = r - t.r, eg = g - t.g, eb = b - t.b;

      // Edge-aware: strong edge → less diffusion
      const e = Math.min(edge[i] / 255, 1);
      const strength = 1 - e * 0.7; // 0.3~1.0

      const spread = [
        { dx: 1, dy: 0, w: 7 },
        { dx: -1, dy: 1, w: 3 },
        { dx: 0, dy: 1, w: 5 },
        { dx: 1, dy: 1, w: 1 },
      ];
      for (const s of spread) {
        const nx = x + s.dx, ny = y + s.dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = ny * w + nx;
          buf[ni * 3] += er * s.w / 16 * strength;
          buf[ni * 3 + 1] += eg * s.w / 16 * strength;
          buf[ni * 3 + 2] += eb * s.w / 16 * strength;
        }
      }
    }
  }
  return idx;
}

// ============================================================
// 4. Atkinson — 改进误差扩散
// ============================================================
function atkinson(data, w, h) {
  const buf = new Float64Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = data[i * 4];
    buf[i * 3 + 1] = data[i * 4 + 1];
    buf[i * 3 + 2] = data[i * 4 + 2];
  }
  const idx = new Int16Array(w * h);
  for (let y = 0; y < h - 2; y++) {
    for (let x = 1; x < w - 2; x++) {
      const i = y * w + x;
      const r = buf[i * 3], g = buf[i * 3 + 1], b = buf[i * 3 + 2];
      const c = findNearestColor(r, g, b, palette);
      idx[i] = c;
      const t = palette[c].rgb;
      const er = r - t.r, eg = g - t.g, eb = b - t.b;
      const spread = [
        { dx: 1, dy: 0 }, { dx: 2, dy: 0 },
        { dx: -1, dy: 1 }, { dx: 0, dy: 1 }, { dx: 1, dy: 1 },
        { dx: 0, dy: 2 },
      ];
      for (const s of spread) {
        const nx = x + s.dx, ny = y + s.dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = ny * w + nx;
          buf[ni * 3] += er / 8;
          buf[ni * 3 + 1] += eg / 8;
          buf[ni * 3 + 2] += eb / 8;
        }
      }
    }
  }
  return idx;
}

// ============================================================
// 5. Bayer — 有序抖动
// ============================================================
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
function bayer(data, w, h) {
  const idx = new Int16Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const threshold = (BAYER_4X4[y % 4][x % 4] / 16) - 0.5;
      const r = data[i * 4] + threshold * 64;
      const g = data[i * 4 + 1] + threshold * 64;
      const b = data[i * 4 + 2] + threshold * 64;
      idx[i] = findNearestColor(
        Math.max(0, Math.min(255, r)),
        Math.max(0, Math.min(255, g)),
        Math.max(0, Math.min(255, b)),
        palette
      );
    }
  }
  return idx;
}

// ============================================================
// 6. K-Means — 聚类量化
// ============================================================
function kmeans(data, w, h, k = 16) {
  // Pick initial centroids from palette
  const step = Math.floor(palette.length / k);
  const centroids = [];
  for (let i = 0; i < k; i++) {
    centroids.push({
      r: palette[i * step].rgb.r,
      g: palette[i * step].rgb.g,
      b: palette[i * step].rgb.b,
    });
  }

  // Iterate
  for (let iter = 0; iter < 10; iter++) {
    const sums = new Array(k).fill(null).map(() => ({ r: 0, g: 0, b: 0, count: 0 }));
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      let best = 0, bestD = Infinity;
      for (let j = 0; j < k; j++) {
        const d = (r - centroids[j].r) ** 2 + (g - centroids[j].g) ** 2 + (b - centroids[j].b) ** 2;
        if (d < bestD) { bestD = d; best = j; }
      }
      sums[best].r += r;
      sums[best].g += g;
      sums[best].b += b;
      sums[best].count++;
    }
    for (let j = 0; j < k; j++) {
      if (sums[j].count > 0) {
        centroids[j].r = sums[j].r / sums[j].count;
        centroids[j].g = sums[j].g / sums[j].count;
        centroids[j].b = sums[j].b / sums[j].count;
      }
    }
  }

  // Map each centroid to nearest palette color
  const centroidToPalette = centroids.map(c => {
    let best = 0, bestD = Infinity;
    for (let j = 0; j < palette.length; j++) {
      const d = (c.r - palette[j].rgb.r) ** 2 + (c.g - palette[j].rgb.g) ** 2 + (c.b - palette[j].rgb.b) ** 2;
      if (d < bestD) { bestD = d; best = j; }
    }
    return best;
  });

  const idx = new Int16Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    let best = 0, bestD = Infinity;
    for (let j = 0; j < k; j++) {
      const d = (r - centroids[j].r) ** 2 + (g - centroids[j].g) ** 2 + (b - centroids[j].b) ** 2;
      if (d < bestD) { bestD = d; best = j; }
    }
    idx[i] = centroidToPalette[best];
  }
  return idx;
}

// ============================================================
// 7. Adaptive Hybrid — 自适应混合
// ============================================================
function adaptiveHybrid(data, w, h) {
  // Compute local variance
  const variance = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let sum = 0, sumSq = 0, count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ni = (y + dy) * w + (x + dx);
          const v = data[ni * 4] + data[ni * 4 + 1] + data[ni * 4 + 2];
          sum += v;
          sumSq += v * v;
          count++;
        }
      }
      const mean = sum / count;
      variance[i] = (sumSq / count) - mean * mean;
    }
  }

  const idx = new Int16Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = variance[i];
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];

      if (v < 500) {
        // Flat area → nearest
        idx[i] = findNearestColor(r, g, b, palette);
      } else if (v < 2000) {
        // Edge area → error diffusion (simplified FS on single pixel)
        const threshold = (Math.random() - 0.5) * 30;
        idx[i] = findNearestColor(
          Math.max(0, Math.min(255, r + threshold)),
          Math.max(0, Math.min(255, g + threshold)),
          Math.max(0, Math.min(255, b + threshold)),
          palette
        );
      } else {
        // Texture → preserve
        idx[i] = findNearestColor(r, g, b, palette);
      }
    }
  }
  return idx;
}

// ============================================================
// 渲染 + 生成对比图
// ============================================================
function render(indices, w, h) {
  const out = new Jimp({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    const c = palette[indices[i]];
    const rgb = hexToRgb(c.hex);
    out.bitmap.data[i * 4] = rgb.r;
    out.bitmap.data[i * 4 + 1] = rgb.g;
    out.bitmap.data[i * 4 + 2] = rgb.b;
    out.bitmap.data[i * 4 + 3] = 255;
  }
  return out.resize({ w: w * 10, h: h * 10, mode: 'nearestNeighbor' });
}

const algorithms = [
  { name: 'Nearest', fn: nearest },
  { name: 'Floyd-Steinberg', fn: floydSteinberg },
  { name: 'Edge-Aware FS', fn: edgeAwareFS },
  { name: 'Atkinson', fn: atkinson },
  { name: 'Bayer', fn: bayer },
  { name: 'K-Means', fn: kmeans },
  { name: 'Adaptive Hybrid', fn: adaptiveHybrid },
];

const results = [];
for (const algo of algorithms) {
  console.time(algo.name);
  const indices = algo.fn(smallData, GRID, GRID);
  console.timeEnd(algo.name);
  results.push({ name: algo.name, indices });
}

// Save individual images
for (let i = 0; i < results.length; i++) {
  const img = render(results[i].indices, GRID, GRID);
  await img.write(`compare-${results[i].name.toLowerCase().replace(/[^a-z0-9]/g, '')}.png`);
}

// Create collage (7 images in a row, or 2 rows)
const CELL = 10;
const PAD = 16;
const COLS = 4;
const ROWS = Math.ceil(results.length / COLS);
const collageW = GRID * CELL * COLS + PAD * (COLS + 1);
const collageH = GRID * CELL * ROWS + PAD * (ROWS + 1) + 30;
const collage = new Jimp({ width: collageW, height: collageH, color: 0xF5F5F5FF });

for (let i = 0; i < results.length; i++) {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const img = render(results[i].indices, GRID, GRID);
  collage.composite(img, PAD + col * (GRID * CELL + PAD), PAD + row * (GRID * CELL + PAD));
}

await collage.write('7algo-comparison.png');
console.log('✓ 7algo-comparison.png');

// Metrics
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

function countColors(indices) {
  return new Set(indices).size;
}

console.log('\n=== 7 Algorithm Comparison (64x64, Perler) ===');
console.log('Algorithm          Colors  Isolated  SmallBlocks(≤2)');
console.log('-----------------------------------------------------');
for (const r of results) {
  const colors = countColors(r.indices);
  const isolated = countIsolated(r.indices, GRID, GRID);
  // small blocks count
  const seen = new Uint8Array(GRID * GRID);
  let small = 0;
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x;
      if (seen[i]) continue;
      const c = r.indices[i];
      const q = [i]; seen[i] = 1;
      let size = 0;
      while (q.length) {
        const ci = q.pop();
        size++;
        const cx = ci % GRID, cy = Math.floor(ci / GRID);
        for (const [dx, dy] of dirs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID) {
            const ni = ny * GRID + nx;
            if (!seen[ni] && r.indices[ni] === c) { seen[ni] = 1; q.push(ni); }
          }
        }
      }
      if (size <= 2) small++;
    }
  }
  console.log(`${r.name.padEnd(18)} ${colors.toString().padStart(3)}    ${isolated.toString().padStart(4)}      ${small.toString().padStart(4)}`);
}
