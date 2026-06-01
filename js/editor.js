// ============================================================
// 交互式图纸编辑器主逻辑 v5
// 使用 CleanBlock Quantization + i18n 中英双语
// ============================================================

import { Palettes, findNearestColor } from './palette.js';
import { downscaleAreaAverage, cleanBlockQuantize, downscaleFromProxy } from './quantize.js';

// ============================================================
// i18n 模块
// ============================================================
const i18nData = {
  zh: {
    appTitle: '拼豆图纸生成器',
    appName: '拼豆图纸生成器',
    upload: '上传图片',
    generate: '生成图纸',
    preview: '原图预览',
    noImage: '点击上传图片',
    gridSettings: '⚙️ 格数设置',
    export: '📤 导出',
    usage: '📊 用量统计',
    totalBeads: '总粒数',
    colorCount: '颜色数',
    noData: '暂无数据',
    grid: '网格',
    gridLight: '细线',
    gridDark: '粗线',
    gridCross: '十字',
    gridNone: '无',
    placeholderText: '上传图片后自动生成拼豆图纸',
    loading: '正在生成...',
    paletteHint: '点击选择颜色 · 在图纸上点击/拖拽绘制',
    footerHint: 'B=画笔 · I=吸管 · F=填充 · Ctrl+Z=撤销 · Ctrl+Y=重做',
    statusUploadFirst: '请先上传图片',
    statusLoaded: '已加载',
    statusGenerated: '生成完成',
    statusResult: '生成完成: {w}×{h} · {colors} 色{proxy}',
    statusProxy256: '（代理256）',
    statusPicked: '从原图吸取',
    statusSelected: '已选择',
    statusGenerateFirst: '请先生成图纸',
    statusExportPng: '导出 PNG',
    statusExportCsv: '导出 CSV',
    beadUnit: '粒',
    lowResHint: '代理256 · 低分辨率',
    highResHint: '直接降采样 · 高分辨率',
  },
  en: {
    appTitle: 'Perler Pattern Generator',
    appName: 'Perler Pattern Generator',
    upload: 'Upload',
    generate: 'Generate',
    preview: 'Preview',
    noImage: 'Click to Upload',
    gridSettings: '⚙️ Grid Settings',
    export: '📤 Export',
    usage: '📊 Usage',
    totalBeads: 'Total',
    colorCount: 'Colors',
    noData: 'No data',
    grid: 'Grid',
    gridLight: 'Light',
    gridDark: 'Dark',
    gridCross: 'Cross',
    gridNone: 'None',
    placeholderText: 'Upload an image to generate pattern',
    loading: 'Generating...',
    paletteHint: 'Click to select · Paint on canvas',
    footerHint: 'B=Brush · I=Eyedropper · F=Fill · Ctrl+Z=Undo · Ctrl+Y=Redo',
    statusUploadFirst: 'Please upload an image first',
    statusLoaded: 'Loaded',
    statusGenerated: 'Generated',
    statusResult: 'Generated: {w}×{h} · {colors} colors{proxy}',
    statusProxy256: ' (Proxy256)',
    statusPicked: 'Picked from original',
    statusSelected: 'Selected',
    statusGenerateFirst: 'Please generate a pattern first',
    statusExportPng: 'Export PNG',
    statusExportCsv: 'Export CSV',
    beadUnit: ' beads',
    lowResHint: 'Proxy256 · Low Resolution',
    highResHint: 'Direct Downscale · High Resolution',
  }
};

let currentLang = (navigator.language || 'zh').startsWith('zh') ? 'zh' : 'en';

function t(key) {
  return i18nData[currentLang][key] || i18nData.zh[key] || key;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (i18nData[currentLang][key]) {
      el.textContent = i18nData[currentLang][key];
    }
  });
  // 更新 select 内的 option
  document.querySelectorAll('select option[data-i18n]').forEach(opt => {
    const key = opt.dataset.i18n;
    if (i18nData[currentLang][key]) opt.textContent = i18nData[currentLang][key];
  });
  // 更新 title
  const titleEl = document.querySelector('title[data-i18n]');
  if (titleEl) titleEl.textContent = t('appTitle');
}

function toggleLang() {
  currentLang = currentLang === 'zh' ? 'en' : 'zh';
  applyI18n();
  // 更新状态提示
  const langBtn = document.getElementById('langToggle');
  if (langBtn) langBtn.textContent = currentLang === 'zh' ? '中 / EN' : 'EN / 中';
  // 刷新网格提示
  if (els.gridHint) updateGridHint();
  // 刷新用量列表（如果有数据）
  if (state.patternData) updateUsage();
  // 刷新底部状态
  setStatus('');
}

// ============================================================
// State
// ============================================================
const state = {
  originalImage: null,
  originalImageData: null,
  originalRatio: 1,
  gridW: 64,
  gridH: 64,
  cellSize: 20,
  shape: 'square',
  gridStyle: 'light',
  brand: 'perler',
  patternData: null,
  selectedColorIdx: 0,
  tool: 'brush',
  undoStack: [],
  redoStack: [],
  isDrawing: false,
  hoverX: -1,
  hoverY: -1,
  usageTimeout: null,
  processDebounceTimer: null,
};

const els = {};
function cacheEls() {
  const q = id => document.getElementById(id);
  els.uploadInput = q('uploadInput');
  els.previewPlaceholder = q('previewPlaceholder');
  els.gridW = q('gridW');
  els.gridH = q('gridH');
  els.brandSelect = q('brandSelect');
  els.generateBtn = q('generateBtn');
  els.exportPngBtn = q('exportPngBtn');
  els.exportCsvBtn = q('exportCsvBtn');
  els.canvas = q('patternCanvas');
  els.colorPalette = q('colorPalette');
  els.paletteBrand = q('paletteBrand');
  els.usageList = q('usageList');
  els.toggleUsage = q('toggleUsage');
  els.originalPreview = q('originalPreview');
  els.undoBtn = q('undoBtn');
  els.redoBtn = q('redoBtn');
  els.toolBrush = q('toolBrush');
  els.toolEyedropper = q('toolEyedropper');
  els.toolFill = q('toolFill');
  els.shapeSquare = q('shapeSquare');
  els.shapeCircle = q('shapeCircle');
  els.shapeRounded = q('shapeRounded');
  els.shapeDiamond = q('shapeDiamond');
  els.gridStyle = q('gridStyle');
  els.zoomOut = q('zoomOut');
  els.zoomIn = q('zoomIn');
  els.cellSizeVal = q('cellSizeVal');
  els.statusInfo = q('statusInfo');
  els.totalBeads = q('totalBeads');
  els.colorCount = q('colorCount');
  els.loading = q('loading');
  els.placeholder = q('placeholder');
  els.gridSlider = q('gridSlider');
  els.gridHint = q('gridHint');
  els.sliderVal = q('sliderVal');
  els.langToggle = q('langToggle');
}

function currentPalette() {
  return Palettes[state.brand];
}

// ============================================================
// 初始化
// ============================================================
export function initEditor() {
  cacheEls();
  applyI18n();
  bindEvents();
  buildColorPalette();
  updateToolUI();
  updateShapeUI();
  updateUndoRedoUI();
  updateZoomUI();
  setStatus(t('statusUploadFirst'));
  if (els.langToggle) els.langToggle.textContent = currentLang === 'zh' ? '中 / EN' : 'EN / 中';
}

function bindEvents() {
  // 上传
  els.uploadInput.addEventListener('change', e => {
    if (e.target.files[0]) loadImage(e.target.files[0]);
  });
  // 预览区点击上传
  if (els.previewPlaceholder) {
    els.previewPlaceholder.addEventListener('click', () => els.uploadInput.click());
  }

  // 参数
  els.gridSlider.addEventListener('input', () => {
    const x = clamp(+els.gridSlider.value, 16, 256);
    setGridX(x);
    if (els.sliderVal) els.sliderVal.textContent = x;
  });
  els.gridW.addEventListener('change', () => {
    const x = clamp(+els.gridW.value, 16, 256);
    setGridX(x);
    if (els.sliderVal) els.sliderVal.textContent = x;
  });
  els.brandSelect.addEventListener('change', () => {
    state.brand = els.brandSelect.value;
    selectColor(0);
    buildColorPalette();
    if (state.patternData) debouncedProcessImage();
  });

  // 形状
  els.shapeSquare.addEventListener('click', () => setShape('square'));
  els.shapeCircle.addEventListener('click', () => setShape('circle'));
  els.shapeRounded.addEventListener('click', () => setShape('rounded'));
  els.shapeDiamond.addEventListener('click', () => setShape('diamond'));

  // 网格
  els.gridStyle.addEventListener('change', () => { state.gridStyle = els.gridStyle.value; renderPattern(); });

  // 缩放
  els.zoomOut.addEventListener('click', () => { state.cellSize = Math.max(8, state.cellSize - 2); updateZoomUI(); renderPattern(); });
  els.zoomIn.addEventListener('click', () => { state.cellSize = Math.min(40, state.cellSize + 2); updateZoomUI(); renderPattern(); });

  // 按钮
  els.generateBtn.addEventListener('click', processImage);
  els.exportPngBtn.addEventListener('click', exportPNG);
  els.exportCsvBtn.addEventListener('click', exportUsageCSV);
  els.undoBtn.addEventListener('click', undo);
  els.redoBtn.addEventListener('click', redo);
  els.toggleUsage.addEventListener('click', () => {
    els.usageList.classList.toggle('collapsed');
    els.toggleUsage.textContent = els.usageList.classList.contains('collapsed') ? '▶' : '▼';
  });

  // 语言切换
  if (els.langToggle) {
    els.langToggle.addEventListener('click', toggleLang);
  }

  // 工具
  els.toolBrush.addEventListener('click', () => setTool('brush'));
  els.toolEyedropper.addEventListener('click', () => setTool('eyedropper'));
  els.toolFill.addEventListener('click', () => setTool('fill'));

  // Canvas
  const cv = els.canvas;
  cv.addEventListener('mousedown', onCanvasDown);
  cv.addEventListener('mousemove', onCanvasMove);
  cv.addEventListener('mouseleave', () => { state.hoverX = -1; state.hoverY = -1; renderPattern(); setStatus(''); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('mouseup', () => state.isDrawing = false);

  // 原图吸色
  els.originalPreview.addEventListener('click', e => {
    if (!state.originalImage) return;
    const rect = els.originalPreview.getBoundingClientRect();
    let x = Math.floor(((e.clientX - rect.left) / rect.width) * state.originalImage.width);
    let y = Math.floor(((e.clientY - rect.top) / rect.height) * state.originalImage.height);
    x = clamp(x, 0, state.originalImage.width - 1);
    y = clamp(y, 0, state.originalImage.height - 1);
    const idx = (y * state.originalImage.width + x) * 4;
    const data = state.originalImageData;
    const palIdx = findNearestColor(data[idx], data[idx + 1], data[idx + 2], currentPalette());
    selectColor(palIdx);
    const c = currentPalette()[palIdx];
    setStatus(`${t('statusPicked')}: ${c.name}`);
  });
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function setShape(s) { state.shape = s; updateShapeUI(); renderPattern(); }
function setTool(t) { state.tool = t; updateToolUI(); }

// 设置宽度 x，自动根据原图比例计算高度 y，更新 UI 并触发防抖生成
function setGridX(x) {
  x = clamp(x, 16, 256);
  const ratio = state.originalRatio;
  let y;
  if (ratio >= 1) {
    y = Math.max(16, Math.round(x / ratio));
  } else {
    y = Math.max(16, Math.round(x * ratio));
  }
  if (y > 256) {
    y = 256;
    x = Math.max(16, Math.round(ratio >= 1 ? y * ratio : y / ratio));
  }
  state.gridW = x;
  state.gridH = y;
  els.gridW.value = x;
  els.gridH.value = y;
  els.gridSlider.value = x;
  if (els.sliderVal) els.sliderVal.textContent = x;
  updateGridHint();
  debouncedProcessImage();
}

function updateGridHint() {
  const useProxy = Math.max(state.gridW, state.gridH) < 200;
  if (useProxy) {
    els.gridHint.textContent = t('lowResHint');
    els.gridHint.className = 'grid-hint low-res';
  } else {
    els.gridHint.textContent = t('highResHint');
    els.gridHint.className = 'grid-hint high-res';
  }
}

// 防抖生成：滑动时延迟 50ms 再执行，平衡实时性与性能
function debouncedProcessImage() {
  if (state.processDebounceTimer) clearTimeout(state.processDebounceTimer);
  state.processDebounceTimer = setTimeout(() => {
    processImage();
  }, 50);
}

// ============================================================
// 图片加载
// ============================================================
function loadImage(file) {
  if (!file.type.startsWith('image/')) { alert('Please upload an image file'); return; }
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      state.originalImage = img;
      state.originalRatio = img.width / img.height;
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      state.originalImageData = ctx.getImageData(0, 0, img.width, img.height).data;
      els.originalPreview.src = img.src;
      els.originalPreview.style.display = 'block';
      if (els.previewPlaceholder) els.previewPlaceholder.style.display = 'none';
      setGridX(64);
      setStatus(`${t('statusLoaded')}: ${img.width}×${img.height}`);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// ============================================================
// 图像处理：CleanBlock（分级处理）
// ============================================================
// 分辨率分级：
//   x >= 200（高分辨率）：直接从原图降到目标尺寸
//   x < 200（低分辨率）：先走 256×256 代理量化，再做结构保持下采样
const PROXY_SIZE = 256;
const LOW_RES_THRESHOLD = 200;

async function processImage() {
  if (!state.originalImage) { setStatus(t('statusUploadFirst')); return; }
  showLoading(true);
  await new Promise(r => requestAnimationFrame(r));

  const { gridW, gridH, originalImage, originalImageData } = state;
  const palette = currentPalette();

  try {
    let smallData, minBright, maxBright;

    const useProxy = Math.max(gridW, gridH) <= LOW_RES_THRESHOLD;

    if (useProxy) {
      const proxy = downscaleAreaAverage(
        originalImage.width, originalImage.height,
        PROXY_SIZE, PROXY_SIZE, originalImageData
      );
      const proxyIndices = cleanBlockQuantize(proxy.data, PROXY_SIZE, PROXY_SIZE, palette, proxy.minBright, proxy.maxBright);
      const proxyRGB = new Uint8ClampedArray(PROXY_SIZE * PROXY_SIZE * 4);
      for (let i = 0; i < PROXY_SIZE * PROXY_SIZE; i++) {
        const c = palette[proxyIndices[i]].rgb;
        proxyRGB[i * 4] = c.r;
        proxyRGB[i * 4 + 1] = c.g;
        proxyRGB[i * 4 + 2] = c.b;
        proxyRGB[i * 4 + 3] = 255;
      }
      const result = downscaleFromProxy(proxyIndices, PROXY_SIZE, PROXY_SIZE, gridW, gridH, palette);
      smallData = result.data;
      minBright = result.minBright;
      maxBright = result.maxBright;
    } else {
      const result = downscaleAreaAverage(
        originalImage.width, originalImage.height,
        gridW, gridH, originalImageData
      );
      smallData = result.data;
      minBright = result.minBright;
      maxBright = result.maxBright;
    }

    const indices = cleanBlockQuantize(smallData, gridW, gridH, palette, minBright, maxBright);

    saveStateForUndo();
    state.patternData = indices;
    state.redoStack = [];
    updateUndoRedoUI();
    renderPattern();
    updateUsage();
    els.placeholder.style.display = 'none';
    const usedColors = new Set(indices).size;
    const proxyLabel = useProxy ? t('statusProxy256') : '';
    const resultMsg = t('statusResult')
      .replace('{w}', gridW)
      .replace('{h}', gridH)
      .replace('{colors}', usedColors)
      .replace('{proxy}', proxyLabel);
    setStatus(resultMsg);
  } catch (err) {
    console.error(err);
    setStatus('Error: ' + err.message);
  } finally {
    showLoading(false);
  }
}

function showLoading(show) {
  els.loading.style.display = show ? 'flex' : 'none';
}

// ============================================================
// 渲染
// ============================================================
function renderPattern() {
  if (!state.patternData) return;
  const { gridW, gridH, cellSize, shape, gridStyle, hoverX, hoverY } = state;
  const cv = els.canvas;
  cv.width = gridW * cellSize;
  cv.height = gridH * cellSize;
  const ctx = cv.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cv.width, cv.height);

  const palette = currentPalette();

  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      const idx = state.patternData[y * gridW + x];
      const color = palette[idx];
      ctx.fillStyle = color.hex;
      const px = x * cellSize;
      const py = y * cellSize;

      if (shape === 'circle') {
        const r = Math.max(1, cellSize / 2 - 1);
        ctx.beginPath();
        ctx.arc(px + cellSize / 2, py + cellSize / 2, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (shape === 'rounded') {
        const r = Math.max(2, cellSize * 0.25);
        const s = cellSize;
        ctx.beginPath();
        ctx.moveTo(px + r, py);
        ctx.lineTo(px + s - r, py);
        ctx.arcTo(px + s, py, px + s, py + r, r);
        ctx.lineTo(px + s, py + s - r);
        ctx.arcTo(px + s, py + s, px + s - r, py + s, r);
        ctx.lineTo(px + r, py + s);
        ctx.arcTo(px, py + s, px, py + s - r, r);
        ctx.lineTo(px, py + r);
        ctx.arcTo(px, py, px + r, py, r);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 'diamond') {
        const cx = px + cellSize / 2;
        const cy = py + cellSize / 2;
        const r = cellSize / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx + r, cy);
        ctx.lineTo(cx, cy + r);
        ctx.lineTo(cx - r, cy);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(px, py, cellSize, cellSize);
      }
    }
  }

  if (gridStyle !== 'none' && cellSize >= 8) {
    if (gridStyle === 'cross') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      const crossLen = Math.max(2, cellSize * 0.15);
      const crossW = Math.max(1, cellSize * 0.08);
      for (let y = 0; y < gridH; y++) {
        for (let x = 0; x < gridW; x++) {
          const cx = x * cellSize + cellSize / 2;
          const cy = y * cellSize + cellSize / 2;
          ctx.fillRect(cx - crossLen, cy - crossW / 2, crossLen * 2, crossW);
          ctx.fillRect(cx - crossW / 2, cy - crossLen, crossW, crossLen * 2);
        }
      }
    } else {
      ctx.strokeStyle = gridStyle === 'dark' ? 'rgba(0,0,0,0.35)' : 'rgba(0,0,0,0.12)';
      ctx.lineWidth = gridStyle === 'dark' ? 2 : 1;
      for (let x = 0; x <= gridW; x++) {
        const px = x * cellSize + (gridStyle === 'dark' ? 0 : 0.5);
        ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, cv.height); ctx.stroke();
      }
      for (let y = 0; y <= gridH; y++) {
        const py = y * cellSize + (gridStyle === 'dark' ? 0 : 0.5);
        ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(cv.width, py); ctx.stroke();
      }
    }
  }

  if (hoverX >= 0 && hoverX < gridW && hoverY >= 0 && hoverY < gridH) {
    ctx.strokeStyle = 'rgba(255, 60, 60, 0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(hoverX * cellSize + 1, hoverY * cellSize + 1, cellSize - 2, cellSize - 2);
  }
}

// ============================================================
// Canvas 交互
// ============================================================
function getGridPos(e) {
  const rect = els.canvas.getBoundingClientRect();
  const scaleX = els.canvas.width / rect.width;
  const scaleY = els.canvas.height / rect.height;
  const x = Math.floor(((e.clientX - rect.left) * scaleX) / state.cellSize);
  const y = Math.floor(((e.clientY - rect.top) * scaleY) / state.cellSize);
  return { x, y };
}

function onCanvasDown(e) {
  if (!state.patternData) return;
  const { x, y } = getGridPos(e);
  if (x < 0 || x >= state.gridW || y < 0 || y >= state.gridH) return;

  if (state.tool === 'eyedropper') {
    selectColor(state.patternData[y * state.gridW + x]);
    setTool('brush');
    return;
  }

  if (state.tool === 'fill') {
    saveStateForUndo();
    floodFill(x, y);
    renderPattern();
    updateUsage();
    return;
  }

  state.isDrawing = true;
  saveStateForUndo();
  paintCell(x, y);
}

function onCanvasMove(e) {
  if (!state.patternData) return;
  const { x, y } = getGridPos(e);
  if (x !== state.hoverX || y !== state.hoverY) {
    state.hoverX = x; state.hoverY = y;
    renderPattern();
    updateStatusInfo(x, y);
  }
  if (state.isDrawing && x >= 0 && x < state.gridW && y >= 0 && y < state.gridH) {
    paintCell(x, y);
  }
}

function paintCell(x, y) {
  const idx = y * state.gridW + x;
  if (state.patternData[idx] !== state.selectedColorIdx) {
    state.patternData[idx] = state.selectedColorIdx;
    renderPattern();
    clearTimeout(state.usageTimeout);
    state.usageTimeout = setTimeout(updateUsage, 150);
  }
}

function floodFill(startX, startY) {
  const w = state.gridW, h = state.gridH;
  const targetColor = state.patternData[startY * w + startX];
  if (targetColor === state.selectedColorIdx) return;
  const stack = [[startX, startY]];
  const visited = new Uint8Array(w * h);
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    const i = y * w + x;
    if (visited[i]) continue;
    if (state.patternData[i] !== targetColor) continue;
    visited[i] = 1;
    state.patternData[i] = state.selectedColorIdx;
    if (x > 0) stack.push([x - 1, y]);
    if (x < w - 1) stack.push([x + 1, y]);
    if (y > 0) stack.push([x, y - 1]);
    if (y < h - 1) stack.push([x, y + 1]);
  }
}

// ============================================================
// 撤销/重做
// ============================================================
function saveStateForUndo() {
  if (!state.patternData) return;
  state.undoStack.push(new Int16Array(state.patternData));
  if (state.undoStack.length > 30) state.undoStack.shift();
  state.redoStack = [];
  updateUndoRedoUI();
}

function undo() {
  if (state.undoStack.length === 0 || !state.patternData) return;
  state.redoStack.push(new Int16Array(state.patternData));
  state.patternData = state.undoStack.pop();
  renderPattern(); updateUsage(); updateUndoRedoUI();
}

function redo() {
  if (state.redoStack.length === 0 || !state.patternData) return;
  state.undoStack.push(new Int16Array(state.patternData));
  state.patternData = state.redoStack.pop();
  renderPattern(); updateUsage(); updateUndoRedoUI();
}

function updateUndoRedoUI() {
  els.undoBtn.disabled = state.undoStack.length === 0;
  els.redoBtn.disabled = state.redoStack.length === 0;
  els.undoBtn.style.opacity = els.undoBtn.disabled ? 0.4 : 1;
  els.redoBtn.style.opacity = els.redoBtn.disabled ? 0.4 : 1;
}

// ============================================================
// 颜色面板
// ============================================================
function buildColorPalette() {
  const palette = currentPalette();
  const container = els.colorPalette;
  container.innerHTML = '';
  palette.forEach((c, i) => {
    const btn = document.createElement('button');
    btn.className = 'color-swatch';
    btn.style.backgroundColor = c.hex;
    btn.title = `${c.name} (#${c.code})`;
    btn.dataset.idx = i;
    btn.addEventListener('click', () => { selectColor(i); setStatus(`${t('statusSelected')}: ${c.name}`); });
    container.appendChild(btn);
  });
  els.paletteBrand.textContent = state.brand.charAt(0).toUpperCase() + state.brand.slice(1);
  updateSelectedColorUI();
}

function selectColor(idx) {
  state.selectedColorIdx = idx;
  updateSelectedColorUI();
}

function updateSelectedColorUI() {
  const btns = els.colorPalette.querySelectorAll('.color-swatch');
  btns.forEach(btn => {
    const i = +btn.dataset.idx;
    btn.classList.toggle('active', i === state.selectedColorIdx);
  });
}

function updateToolUI() {
  els.toolBrush.classList.toggle('active', state.tool === 'brush');
  els.toolEyedropper.classList.toggle('active', state.tool === 'eyedropper');
  els.toolFill.classList.toggle('active', state.tool === 'fill');
  const cursor = state.tool === 'eyedropper' ? 'crosshair' : (state.tool === 'fill' ? 'cell' : 'default');
  els.canvas.style.cursor = cursor;
}

function updateShapeUI() {
  els.shapeSquare.classList.toggle('active', state.shape === 'square');
  els.shapeCircle.classList.toggle('active', state.shape === 'circle');
  els.shapeRounded.classList.toggle('active', state.shape === 'rounded');
  els.shapeDiamond.classList.toggle('active', state.shape === 'diamond');
}

function updateZoomUI() {
  els.cellSizeVal.textContent = state.cellSize + 'px';
}

// ============================================================
// 用量统计
// ============================================================
function updateUsage() {
  if (!state.patternData) return;
  const palette = currentPalette();
  const counts = new Int32Array(palette.length);
  let total = 0;
  for (const idx of state.patternData) { counts[idx]++; total++; }

  const used = [];
  for (let i = 0; i < palette.length; i++) {
    if (counts[i] > 0) used.push({ idx: i, count: counts[i], color: palette[i] });
  }
  used.sort((a, b) => b.count - a.count);

  els.totalBeads.textContent = total;
  els.colorCount.textContent = used.length;

  els.usageList.innerHTML = '';
  if (used.length === 0) { els.usageList.innerHTML = `<div class="empty">${t('noData')}</div>`; return; }

  const unit = t('beadUnit');
  used.forEach(u => {
    const row = document.createElement('div');
    row.className = 'usage-row';
    const countText = unit ? `${u.count} ${unit}` : `${u.count}`;
    row.innerHTML = `
      <div class="dot" style="background:${u.color.hex}"></div>
      <div class="name" title="${u.color.name}">${u.color.name}</div>
      <div class="code">#${u.color.code}</div>
      <div class="count">${countText}</div>
    `;
    els.usageList.appendChild(row);
  });
}

// ============================================================
// 导出
// ============================================================
function exportPNG() {
  if (!state.patternData) { alert(t('statusGenerateFirst')); return; }
  const oldSize = state.cellSize;
  state.cellSize = 24;
  renderPattern();
  const link = document.createElement('a');
  link.download = `bead-pattern-${state.brand}-${state.gridW}x${state.gridH}.png`;
  link.href = els.canvas.toDataURL('image/png');
  link.click();
  state.cellSize = oldSize;
  renderPattern();
  setStatus(t('statusExportPng'));
}

function exportUsageCSV() {
  if (!state.patternData) { alert(t('statusGenerateFirst')); return; }
  const palette = currentPalette();
  const counts = new Int32Array(palette.length);
  for (const idx of state.patternData) counts[idx]++;

  const rows = [['Brand', 'Code', 'Name', 'Color', 'Count']];
  for (let i = 0; i < palette.length; i++) {
    if (counts[i] > 0) {
      const c = palette[i];
      rows.push([state.brand, c.code, c.name, c.hex, String(counts[i])]);
    }
  }
  const csv = rows.map(r => r.map(v => `"${v}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.download = `usage-${state.brand}-${state.gridW}x${state.gridH}.csv`;
  link.href = URL.createObjectURL(blob);
  link.click();
  setStatus(t('statusExportCsv'));
}

// ============================================================
// 状态栏
// ============================================================
function setStatus(msg) {
  els.statusInfo.textContent = msg;
}

function updateStatusInfo(x, y) {
  if (!state.patternData || x < 0 || x >= state.gridW || y < 0 || y >= state.gridH) {
    setStatus(''); return;
  }
  const idx = state.patternData[y * state.gridW + x];
  const c = currentPalette()[idx];
  setStatus(`(${x + 1}, ${y + 1}) ${c.name} #${c.code}`);
}
