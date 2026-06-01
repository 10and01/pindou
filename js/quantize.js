// ============================================================
// CleanBlock Quantization v8
// 策略：泛化结构感知去噪，不依赖特定颜色身份
// 1. 硬匹配：仅保留亮度/对比度规则，删除所有色相硬编码
// 2. 保护掩码：基于8-邻域连通性 + 边缘强度 + 连通块大小
// 3. 迭代去噪：最多3轮，8-邻域弱连接点替换为众数
// 4. 桥接后处理：修复1像素断裂，泛化到所有颜色
// ============================================================

import { findNearestColor } from './palette.js';

function downscaleAreaAverage(srcW, srcH, dstW, dstH, srcData) {
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const minBright = new Float32Array(dstW * dstH);
  const maxBright = new Float32Array(dstW * dstH);
  const xRatio = srcW / dstW;
  const yRatio = srcH / dstH;

  for (let dy = 0; dy < dstH; dy++) {
    const yStart = Math.floor(dy * yRatio);
    const yEnd = Math.min(Math.max(Math.floor((dy + 1) * yRatio), yStart + 1), srcH);
    const blockH = yEnd - yStart;
    const centerY = (yStart + yEnd - 1) / 2;

    for (let dx = 0; dx < dstW; dx++) {
      const xStart = Math.floor(dx * xRatio);
      const xEnd = Math.min(Math.max(Math.floor((dx + 1) * xRatio), xStart + 1), srcW);
      const blockW = xEnd - xStart;
      const centerX = (xStart + xEnd - 1) / 2;

      let r = 0, g = 0, b = 0, a = 0, count = 0;
      let minB = 255, maxB = 0;
      const pixels = [];

      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const idx = (y * srcW + x) * 4;
          const pr = srcData[idx], pg = srcData[idx + 1], pb = srcData[idx + 2], pa = srcData[idx + 3];
          r += pr; g += pg; b += pb; a += pa;
          const bright = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          minB = Math.min(minB, bright);
          maxB = Math.max(maxB, bright);
          pixels.push({ r: pr, g: pg, b: pb, bright, a: pa, x, y });
          count++;
        }
      }

      const didx = (dy * dstW + dx) * 4;
      const di = dy * dstW + dx;
      const contrast = maxB - minB;

      // 边缘感知变块降采样（分辨率差异化）
      // 核心策略：轮廓优先。高对比度块若包含暗色，直接取最暗像素（轮廓色）；
      // 无暗色则取中心最近邻。平坦块正常全块平均。
      const isLowRes = Math.max(dstW, dstH) <= 80;
      const edgeThresh = isLowRes ? 35 : 50;
      const contourThresh = isLowRes ? 50 : 65;

      if (contrast > edgeThresh && pixels.length > 1) {
        if (minB < contourThresh) {
          // 块内包含暗色 → 这是跨越轮廓线的边缘块，优先保留最暗像素（轮廓色）
          let darkestPixel = pixels[0];
          for (let pi = 1; pi < pixels.length; pi++) {
            if (pixels[pi].bright < darkestPixel.bright) darkestPixel = pixels[pi];
          }
          dst[didx] = darkestPixel.r;
          dst[didx + 1] = darkestPixel.g;
          dst[didx + 2] = darkestPixel.b;
          dst[didx + 3] = darkestPixel.a;
        } else {
          // 无暗色高对比块（如眼睛高光 vs 红色眼眶）→ 取中心最近邻，保留细节
          const cx = Math.min(srcW - 1, Math.max(0, Math.round(centerX)));
          const cy = Math.min(srcH - 1, Math.max(0, Math.round(centerY)));
          const idx = (cy * srcW + cx) * 4;
          dst[didx] = srcData[idx];
          dst[didx + 1] = srcData[idx + 1];
          dst[didx + 2] = srcData[idx + 2];
          dst[didx + 3] = srcData[idx + 3];
        }
      } else {
        // 平坦块（颜色相近）：正常全块均匀平均
        dst[didx] = Math.round(r / count);
        dst[didx + 1] = Math.round(g / count);
        dst[didx + 2] = Math.round(b / count);
        dst[didx + 3] = Math.round(a / count);
      }

      minBright[di] = minB;
      maxBright[di] = maxB;
    }
  }
  return { data: dst, minBright, maxBright };
}

/* ==========================================================
   工具函数
   ========================================================== */
function getBrightness(rgb) {
  return 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
}

function colorDistSq(c1, c2) {
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  return dr * dr + dg * dg + db * db;
}

function colorDist(c1, c2) {
  return Math.sqrt(colorDistSq(c1, c2));
}

/* ==========================================================
   硬匹配 v8（泛化版）
   规则仅基于亮度/对比度，不识别特定色相或颜色名称
   ========================================================== */
function hardMatch(r, g, b, palette, minB, maxB) {
  const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
  const contrast = maxB - minB;

  // 预计算调色板亮度，并找出极端色
  const palBright = new Float32Array(palette.length);
  let darkestIdx = 0, lightestIdx = 0;
  let darkestBright = Infinity, lightestBright = -Infinity;
  for (let i = 0; i < palette.length; i++) {
    const pb = getBrightness(palette[i].rgb);
    palBright[i] = pb;
    if (pb < darkestBright) { darkestBright = pb; darkestIdx = i; }
    if (pb > lightestBright) { lightestBright = pb; lightestIdx = i; }
  }

  // 1. 高对比区域 → 推向极端色（眼睛/高光/轮廓）
  //    增加亮度门槛：中间色调（如红色脸颊）即使在边缘也不被强制变黑/白
  if (contrast > 100) {
    const hasDark = minB < 60;
    const hasBright = maxB > 210;
    if (hasDark && hasBright) {
      // 同时有极暗和极亮 → 根据亮度位置判断
      // 放宽中间色调保护区，避免红色眼眶等中等亮度被误推向黑色
      if (brightness < 80 || brightness > 205) {
        const distToDark = brightness - darkestBright;
        const distToLight = lightestBright - brightness;
        if (distToDark < distToLight * 0.6) return darkestIdx;
        if (distToLight < distToDark * 0.6) return lightestIdx;
        return brightness < 128 ? darkestIdx : lightestIdx;
      }
      // 中间色调（80~205）保持原流程，不强制推向极端色
    }
    if (brightness < 75 && minB < 50) return darkestIdx;
    if (brightness > 195 && maxB > 220) return lightestIdx;
  }

  // 2. 边缘块分离：高对比度块中，根据亮度位置选择暗侧或亮侧
  //    避免边缘混合色被匹配到不相关的中间色（如灰色、米色）
  //    阈值从 ±15 放宽到 ±25，减少中等亮度（如红色眼眶）被误判为暗侧
  if (contrast > 60) {
    const midBright = (minB + maxB) / 2;
    if (brightness < midBright - 25) {
      let bestIdx = -1, bestDist = Infinity;
      for (let i = 0; i < palette.length; i++) {
        if (palBright[i] >= 120) continue;
        const dist = (r - palette[i].rgb.r) ** 2 + (g - palette[i].rgb.g) ** 2 + (b - palette[i].rgb.b) ** 2;
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx >= 0) return bestIdx;
    } else if (brightness > midBright + 25) {
      let bestIdx = -1, bestDist = Infinity;
      for (let i = 0; i < palette.length; i++) {
        if (palBright[i] <= 150) continue;
        const dist = (r - palette[i].rgb.r) ** 2 + (g - palette[i].rgb.g) ** 2 + (b - palette[i].rgb.b) ** 2;
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx >= 0) return bestIdx;
    }
  }

  // 3. 极暗像素 → 细线/轮廓
  //    阈值收紧：只有降采样结果本身确实暗才推向黑色，避免中等亮度被强制变黑
  if (minB < 15 && brightness < 70) return darkestIdx;

  // 4. 亮度极端偏向：暗部仅从暗色中选，亮部仅从亮色中选
  //    不再做色相排除，纯亮度阈值具有物理通用性
  if (brightness < 75) {
    let bestIdx = -1, bestDist = Infinity;
    for (let i = 0; i < palette.length; i++) {
      if (palBright[i] >= 100) continue; // 只考虑暗色
      const dist = (r - palette[i].rgb.r) ** 2 + (g - palette[i].rgb.g) ** 2 + (b - palette[i].rgb.b) ** 2;
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    if (bestIdx >= 0) return bestIdx;
  }

  if (brightness > 210) {
    let bestIdx = -1, bestDist = Infinity;
    for (let i = 0; i < palette.length; i++) {
      if (palBright[i] <= 170) continue; // 只考虑亮色
      const dist = (r - palette[i].rgb.r) ** 2 + (g - palette[i].rgb.g) ** 2 + (b - palette[i].rgb.b) ** 2;
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    if (bestIdx >= 0) return bestIdx;
  }

  return findNearestColor(r, g, b, palette);
}

/* ==========================================================
   连通块分析（8-连通）
   ========================================================== */
function computeBlockSizes(indices, w, h) {
  const sizeMap = new Int32Array(w * h);
  const visited = new Uint8Array(w * h);
  const dirs8 = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (visited[i]) continue;

      const c = indices[i];
      const stack = [i];
      visited[i] = 1;
      const members = [];
      let size = 0;

      while (stack.length) {
        const ci = stack.pop();
        members.push(ci);
        size++;
        const cx = ci % w;
        const cy = Math.floor(ci / w);
        for (const [dx, dy] of dirs8) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
            const ni = ny * w + nx;
            if (!visited[ni] && indices[ni] === c) {
              visited[ni] = 1;
              stack.push(ni);
            }
          }
        }
      }

      for (const mi of members) {
        sizeMap[mi] = size;
      }
    }
  }
  return sizeMap;
}

/* ==========================================================
   CleanBlock v8
   ========================================================== */
function cleanBlockQuantize(imageData, width, height, palette, minBright, maxBright) {
  const dirs4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  const dirs8 = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];

  // 步骤1：硬匹配量化
  const indices = new Int16Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    indices[i] = hardMatch(imageData[idx], imageData[idx + 1], imageData[idx + 2], palette, minBright[i], maxBright[i]);
  }

  let current = new Int16Array(indices);

  // 步骤2-3：迭代结构感知去噪（最多3轮）
  for (let iter = 0; iter < 3; iter++) {
    // 每轮重新计算连通块
    const blockSizes = computeBlockSizes(current, width, height);

    // 计算保护掩码 + 边缘强度（仅基于结构，不基于颜色身份）
    const protectedMask = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const c = current[i];

        // 边界保护
        if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
          protectedMask[i] = 1;
          continue;
        }

        let same8 = 0;
        let colorDiffSum = 0;
        let colorDiffCount = 0;

        for (const [dx, dy] of dirs8) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const ni = ny * width + nx;
            if (current[ni] === c) same8++;
            const d = colorDist(palette[c].rgb, palette[current[ni]].rgb);
            colorDiffSum += d;
            colorDiffCount++;
          }
        }

        const avgDiff = colorDiffCount > 0 ? colorDiffSum / colorDiffCount : 0;
        const blockSize = blockSizes[i];

        let protect = false;

        // A. 色块核心（8-邻域大量同色）→ 绝对保护
        if (same8 >= 4) protect = true;

        // B. 小连通块保护（2~3格的细节：眼睛、高光、嘴角等）
        //    单像素点只在位于边缘/细节区域才保护，平坦区域的单点视为噪点
        if (blockSize >= 2 && blockSize <= 3) protect = true;
        if (blockSize === 1 && avgDiff > 35) protect = true;

        // C. 强边缘上的像素（色差较大且至少有一个同色邻居 → 轮廓线/线条末端）
        if (same8 >= 1 && avgDiff > 45) protect = true;

        protectedMask[i] = protect ? 1 : 0;
      }
    }

    // 去噪：替换弱连接点
    const next = new Int16Array(current);
    let changed = false;

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (protectedMask[i]) continue;

        const c = current[i];
        let same8 = 0;
        const neighbors8 = [];

        for (const [dx, dy] of dirs8) {
          const ni = (y + dy) * width + (x + dx);
          neighbors8.push(current[ni]);
          if (current[ni] === c) same8++;
        }

        // 迭代递进的去噪策略
        // 第1轮：只处理完全孤立点（same8 === 0）
        // 第2轮起：处理弱连接点（same8 <= 1），但要求更高的众数支持
        const isIsolated = same8 === 0;
        const isWeak = same8 <= 1;
        const minModeCount = iter === 0 ? 2 : (iter === 1 ? 2 : 3);

        if ((iter === 0 && isIsolated) || (iter > 0 && isWeak)) {
          const freq = {};
          let mode = -1, maxCount = 0;
          for (const v of neighbors8) {
            if (v === c) continue;
            freq[v] = (freq[v] || 0) + 1;
            if (freq[v] > maxCount) {
              maxCount = freq[v];
              mode = v;
            }
          }
          if (mode >= 0 && maxCount >= minModeCount && mode !== c) {
            next[i] = mode;
            changed = true;
          }
        }
      }
    }

    current = next;
    if (!changed) break; // 收敛则提前结束
  }

  // 步骤4：桥接后处理（仅对角断裂，避免过度连接）
  // 修复斜向轮廓线上1像素缺口，不处理上下/左右（防止连接平行对象）
  const bridged = new Int16Array(current);
  const diagPatterns = [
    [[-1, -1], [1, 1]],  // 左上-右下
    [[1, -1], [-1, 1]],  // 右上-左下
  ];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = current[i];

      for (const [d1, d2] of diagPatterns) {
        const n1 = (y + d1[1]) * width + (x + d1[0]);
        const n2 = (y + d2[1]) * width + (x + d2[0]);
        const c1 = current[n1];
        const c2 = current[n2];

        // 两端同色，且当前不同色 → 桥接
        if (c1 === c2 && c1 !== c) {
          bridged[i] = c1;
          break;
        }
      }
    }
  }

  // 步骤5：轮廓校正 + 暗区杂色修复
  const final = new Int16Array(bridged);
  let darkestIdx = 0;
  let darkestBright = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const pb = getBrightness(palette[i].rgb);
    if (pb < darkestBright) { darkestBright = pb; darkestIdx = i; }
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = final[i];
      const cBright = getBrightness(palette[c].rgb);
      if (cBright <= 90) continue;

      let darkNeighbors = 0;
      let diffNeighbors = 0;
      for (const [dx, dy] of dirs4) {
        const ni = (y + dy) * width + (x + dx);
        const nbBright = getBrightness(palette[final[ni]].rgb);
        if (nbBright < 80) darkNeighbors++;
        if (final[ni] !== c) diffNeighbors++;
      }

      const origIdx = i * 4;
      const origBright = 0.299 * imageData[origIdx] + 0.587 * imageData[origIdx + 1] + 0.114 * imageData[origIdx + 2];

      // A. 补全轮廓：有深色邻居 + 是边界 +（原图暗 或 对应源块内有暗色轮廓）
      //    利用 minBright 信息：即使降采样后被匹配成杂色，只要源块内有暗色，就补为轮廓
      if (darkNeighbors >= 1 && diffNeighbors >= 1 && (origBright < 80 || minBright[i] < 55)) {
        final[i] = darkestIdx;
        continue;
      }

      // B. 清理暗区过亮杂点（Silver/Toothpaste 等不该出现在暗区）
      if (cBright > 160 && diffNeighbors >= 1 && (origBright < 130 || minBright[i] < 80)) {
        const freq = {};
        let mode = final[i], maxCount = 0;
        for (const [dx, dy] of dirs4) {
          const ni = (y + dy) * width + (x + dx);
          const v = final[ni];
          freq[v] = (freq[v] || 0) + 1;
          if (freq[v] > maxCount) { maxCount = freq[v]; mode = v; }
        }
        if (mode !== final[i] && getBrightness(palette[mode].rgb) < cBright) {
          final[i] = mode;
        }
      }
    }
  }

  // 步骤7：清理孤立中间色小碎块（<=2格）
  const seen = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (seen[i]) continue;
      const c = final[i];
      const cBright = getBrightness(palette[c].rgb);
      if (cBright <= 60 || cBright >= 210) { seen[i] = 1; continue; }

      const q = [i]; seen[i] = 1;
      const members = [];
      let size = 0;
      while (q.length) {
        const ci = q.pop();
        members.push(ci);
        size++;
        const cx = ci % width;
        const cy = Math.floor(ci / width);
        for (const [dx, dy] of dirs4) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            const ni = ny * width + nx;
            if (!seen[ni] && final[ni] === c) { seen[ni] = 1; q.push(ni); }
          }
        }
      }

      if (size <= 2) {
        const freq = {};
        let mode = -1, maxCount = 0;
        for (const mi of members) {
          const mx = mi % width, my = Math.floor(mi / width);
          for (const [dx, dy] of dirs8) {
            const nx = mx + dx, ny = my + dy;
            if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
              const ni = ny * width + nx;
              if (final[ni] !== c) {
                freq[final[ni]] = (freq[final[ni]] || 0) + 1;
                if (freq[final[ni]] > maxCount) {
                  maxCount = freq[final[ni]];
                  mode = final[ni];
                }
              }
            }
          }
        }
        if (mode >= 0 && maxCount >= 2) {
          for (const mi of members) final[mi] = mode;
        }
      }
    }
  }

  return final;
}

/* ==========================================================
   代理图下采样（对已量化的索引图做结构保持缩小）
   核心策略：
   1. 基础最近邻填充
   2. 识别小连通块，强制在目标图中至少保留 1 个像素
   3. 不产生任何颜色混合，每个目标像素一定是 palette 中的某个颜色
   ========================================================== */
function downscaleFromProxy(proxyIndices, srcW, srcH, dstW, dstH, palette) {
  const dst = new Int16Array(dstW * dstH);
  const dstData = new Uint8ClampedArray(dstW * dstH * 4);
  const minBright = new Float32Array(dstW * dstH);
  const maxBright = new Float32Array(dstW * dstH);
  const xRatio = srcW / dstW;
  const yRatio = srcH / dstH;

  // Step 1: 基础最近邻填充
  for (let dy = 0; dy < dstH; dy++) {
    for (let dx = 0; dx < dstW; dx++) {
      const sx = Math.min(srcW - 1, Math.max(0, Math.round((dx + 0.5) * xRatio - 0.5)));
      const sy = Math.min(srcH - 1, Math.max(0, Math.round((dy + 0.5) * yRatio - 0.5)));
      dst[dy * dstW + dx] = proxyIndices[sy * srcW + sx];
    }
  }

  // Step 2: 收集所有小连通块（<= 阈值）
  const featureThresh = Math.max(4, Math.round(xRatio * yRatio * 1.5));
  const dirs4 = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  const visited = new Uint8Array(srcW * srcH);
  const features = [];

  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const i = y * srcW + x;
      if (visited[i]) continue;
      const color = proxyIndices[i];
      const stack = [i];
      visited[i] = 1;
      const members = [];
      let size = 0;
      while (stack.length) {
        const ci = stack.pop();
        members.push(ci);
        size++;
        const cx = ci % srcW;
        const cy = Math.floor(ci / srcW);
        for (const [dx, dy] of dirs4) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < srcW && ny >= 0 && ny < srcH) {
            const ni = ny * srcW + nx;
            if (!visited[ni] && proxyIndices[ni] === color) {
              visited[ni] = 1;
              stack.push(ni);
            }
          }
        }
      }

      if (size > featureThresh) continue;

      let sumX = 0, sumY = 0;
      for (const mi of members) {
        sumX += mi % srcW;
        sumY += Math.floor(mi / srcW);
      }
      const centerX = sumX / size;
      const centerY = sumY / size;
      features.push({
        color,
        size,
        dstX: Math.min(dstW - 1, Math.max(0, Math.round((centerX + 0.5) / xRatio - 0.5))),
        dstY: Math.min(dstH - 1, Math.max(0, Math.round((centerY + 0.5) / yRatio - 0.5)))
      });
    }
  }

  // Step 3: 按大小排序（小的优先），依次放置到目标图
  features.sort((a, b) => a.size - b.size);
  for (const f of features) {
    let placed = false;
    for (let r = 0; r <= 2 && !placed; r++) {
      for (let dy = -r; dy <= r && !placed; dy++) {
        for (let dx = -r; dx <= r && !placed; dx++) {
          const nx = f.dstX + dx, ny = f.dstY + dy;
          if (nx >= 0 && nx < dstW && ny >= 0 && ny < dstH) {
            const ni = ny * dstW + nx;
            if (dst[ni] !== f.color) {
              dst[ni] = f.color;
              placed = true;
            }
          }
        }
      }
    }
  }

  // Step 4: 转换为 RGBA + 亮度统计
  for (let i = 0; i < dstW * dstH; i++) {
    const c = palette[dst[i]].rgb;
    dstData[i * 4] = c.r;
    dstData[i * 4 + 1] = c.g;
    dstData[i * 4 + 2] = c.b;
    dstData[i * 4 + 3] = 255;
    const b = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    minBright[i] = b;
    maxBright[i] = b;
  }

  return { data: dstData, minBright, maxBright };
}

export { downscaleAreaAverage, cleanBlockQuantize, downscaleFromProxy };
