import { Jimp } from 'jimp';
import { Palettes } from './js/palette.js';
import { downscaleAreaAverage, cleanBlockQuantize } from './js/quantize.js';

const GRID = 61; // match the UI setting
const image = await Jimp.read('demo-original.png');
const srcW = image.bitmap.width;
const srcH = image.bitmap.height;
const srcData = image.bitmap.data;

const { data: smallData, minBright, maxBright } = downscaleAreaAverage(srcW, srcH, GRID, GRID, srcData);
const palette = Palettes.artkal;

const indices = cleanBlockQuantize(smallData, GRID, GRID, palette, minBright, maxBright);

// Find green colors in Artkal
const greenNames = ['Green', 'Dark Green', 'Light Green', 'Mint', 'Olive', 'Evergreen', 'Bright Green', 'Pastel Green', 'Neon Green'];
const greenIndices = new Set();
palette.forEach((c, i) => {
  if (greenNames.some(n => c.name.includes(n))) greenIndices.add(i);
});

console.log('Green palette indices:', [...greenIndices].map(i => `${i}:${palette[i].name}`));

// Find green pixels in output
console.log('\n=== Green pixels in quantized output ===');
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const i = y * GRID + x;
    if (greenIndices.has(indices[i])) {
      const idx = i * 4;
      const r = smallData[idx], g = smallData[idx+1], b = smallData[idx+2];
      // Count green neighbors
      let greenNeighbors = 0, sameNeighbors = 0;
      const dirs8 = [[0,1],[0,-1],[1,0],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
      for (const [dx,dy] of dirs8) {
        const nx = x+dx, ny = y+dy;
        if (nx>=0 && nx<GRID && ny>=0 && ny<GRID) {
          const ni = ny*GRID+nx;
          if (greenIndices.has(indices[ni])) greenNeighbors++;
          if (indices[ni] === indices[i]) sameNeighbors++;
        }
      }
      console.log(`  [${x.toString().padStart(2)},${y.toString().padStart(2)}] ${palette[indices[i]].name} srcRGB(${r},${g},${b}) greenN=${greenNeighbors} sameN=${sameNeighbors}`);
    }
  }
}

// Check internal outlines (dark pixels that should be protected)
console.log('\n=== Dark pixels (Black) that are isolated ===');
const blackIdx = palette.findIndex(c => c.name === 'Black');
for (let y = 0; y < GRID; y++) {
  for (let x = 0; x < GRID; x++) {
    const i = y * GRID + x;
    if (indices[i] === blackIdx) {
      let sameNeighbors = 0;
      const dirs8 = [[0,1],[0,-1],[1,0],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
      for (const [dx,dy] of dirs8) {
        const nx = x+dx, ny = y+dy;
        if (nx>=0 && nx<GRID && ny>=0 && ny<GRID) {
          if (indices[ny*GRID+nx] === blackIdx) sameNeighbors++;
        }
      }
      if (sameNeighbors <= 1) {
        console.log(`  [${x.toString().padStart(2)},${y.toString().padStart(2)}] Black with ${sameNeighbors} black neighbors (might be outline)`);
      }
    }
  }
}
