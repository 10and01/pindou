// ============================================================
// 拼豆色板与颜色科学（多品牌）
// ============================================================

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

function rgbToXyz(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;
  return {
    x: r * 0.4124564 + g * 0.3575761 + b * 0.1804375,
    y: r * 0.2126729 + g * 0.7151522 + b * 0.0721750,
    z: r * 0.0193339 + g * 0.1191920 + b * 0.9503041
  };
}

function xyzToLab(x, y, z) {
  x /= 0.95047; y /= 1.00000; z /= 1.08883;
  x = x > 0.008856 ? Math.pow(x, 1/3) : 7.787 * x + 16/116;
  y = y > 0.008856 ? Math.pow(y, 1/3) : 7.787 * y + 16/116;
  z = z > 0.008856 ? Math.pow(z, 1/3) : 7.787 * z + 16/116;
  return {
    L: 116 * y - 16,
    a: 500 * (x - y),
    b: 200 * (y - z)
  };
}

function rgbToLab(r, g, b) {
  const xyz = rgbToXyz(r, g, b);
  return xyzToLab(xyz.x, xyz.y, xyz.z);
}

function ciede2000(lab1, lab2) {
  const L1 = lab1.L, a1 = lab1.a, b1 = lab1.b;
  const L2 = lab2.L, a2 = lab2.a, b2 = lab2.b;
  const C1 = Math.sqrt(a1*a1 + b1*b1);
  const C2 = Math.sqrt(a2*a2 + b2*b2);
  const Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + Math.pow(25, 7))));
  const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
  const C1p = Math.sqrt(a1p*a1p + b1*b1);
  const C2p = Math.sqrt(a2p*a2p + b2*b2);
  let h1p = C1p === 0 ? 0 : Math.atan2(b1, a1p) * 180 / Math.PI;
  if (h1p < 0) h1p += 360;
  let h2p = C2p === 0 ? 0 : Math.atan2(b2, a2p) * 180 / Math.PI;
  if (h2p < 0) h2p += 360;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp;
  if (C1p * C2p === 0) { dhp = 0; }
  else if (Math.abs(h2p - h1p) <= 180) { dhp = h2p - h1p; }
  else if (h2p - h1p > 180) { dhp = h2p - h1p - 360; }
  else { dhp = h2p - h1p + 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);
  const Lp = (L1 + L2) / 2;
  const Cp = (C1p + C2p) / 2;
  let hp;
  if (C1p * C2p === 0) { hp = h1p + h2p; }
  else if (Math.abs(h1p - h2p) <= 180) { hp = (h1p + h2p) / 2; }
  else if (h1p + h2p < 360) { hp = (h1p + h2p + 360) / 2; }
  else { hp = (h1p + h2p - 360) / 2; }
  const T = 1
    - 0.17 * Math.cos((hp - 30) * Math.PI / 180)
    + 0.24 * Math.cos(2 * hp * Math.PI / 180)
    + 0.32 * Math.cos((3 * hp + 6) * Math.PI / 180)
    - 0.20 * Math.cos((4 * hp - 63) * Math.PI / 180);
  const dTheta = 30 * Math.exp(-Math.pow((hp - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cp, 7) / (Math.pow(Cp, 7) + Math.pow(25, 7)));
  const Sl = 1 + 0.015 * Math.pow(Lp - 50, 2) / Math.sqrt(20 + Math.pow(Lp - 50, 2));
  const Sc = 1 + 0.045 * Cp;
  const Sh = 1 + 0.015 * Cp * T;
  const Rt = -Math.sin(2 * dTheta * Math.PI / 180) * Rc;
  const dE = Math.sqrt(
    Math.pow(dLp / Sl, 2) +
    Math.pow(dCp / Sc, 2) +
    Math.pow(dHp / Sh, 2) +
    Rt * (dCp / Sc) * (dHp / Sh)
  );
  return dE;
}

function preparePalette(raw) {
  return raw.map(c => {
    const rgb = hexToRgb(c.hex);
    return { ...c, rgb, lab: rgbToLab(rgb.r, rgb.g, rgb.b) };
  });
}

function findNearestColor(r, g, b, palette) {
  const lab = rgbToLab(r, g, b);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const d = ciede2000(lab, palette[i].lab);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  }
  return bestIdx;
}

// -------------------- Perler --------------------
const PerlerRaw = [
  { name: "Black", hex: "#151515", code: "01" },
  { name: "White", hex: "#F0F0F0", code: "02" },
  { name: "Cream", hex: "#F5E6C8", code: "03" },
  { name: "Pastel Yellow", hex: "#FFF5A0", code: "04" },
  { name: "Yellow", hex: "#FFE600", code: "05" },
  { name: "Orange", hex: "#FF8C00", code: "06" },
  { name: "Red-Orange", hex: "#FF4500", code: "07" },
  { name: "Red", hex: "#E60012", code: "08" },
  { name: "Burgundy", hex: "#8B0000", code: "09" },
  { name: "Pastel Pink", hex: "#FFD1DC", code: "10" },
  { name: "Pink", hex: "#FF69B4", code: "11" },
  { name: "Magenta", hex: "#C71585", code: "12" },
  { name: "Purple", hex: "#800080", code: "13" },
  { name: "Dark Purple", hex: "#4B0082", code: "14" },
  { name: "Pastel Lavender", hex: "#D8BFD8", code: "15" },
  { name: "Periwinkle", hex: "#9999FF", code: "16" },
  { name: "Blueberry Creme", hex: "#B0C4DE", code: "17" },
  { name: "Light Blue", hex: "#87CEEB", code: "18" },
  { name: "Cyan", hex: "#00CED1", code: "19" },
  { name: "Blue", hex: "#0066CC", code: "20" },
  { name: "Dark Blue", hex: "#003399", code: "21" },
  { name: "Pastel Green", hex: "#98FB98", code: "22" },
  { name: "Light Green", hex: "#90EE90", code: "23" },
  { name: "Parrot Green", hex: "#39FF14", code: "24" },
  { name: "Green", hex: "#228B22", code: "25" },
  { name: "Dark Green", hex: "#006400", code: "26" },
  { name: "Mint", hex: "#AAF0D1", code: "27" },
  { name: "Teal", hex: "#008080", code: "28" },
  { name: "Brown", hex: "#8B4513", code: "29" },
  { name: "Light Brown", hex: "#A0522D", code: "30" },
  { name: "Tan", hex: "#D2B48C", code: "31" },
  { name: "Beige", hex: "#F5F5DC", code: "32" },
  { name: "Flesh", hex: "#FFCDB4", code: "33" },
  { name: "Peach", hex: "#FFDAB9", code: "34" },
  { name: "Rust", hex: "#B7410E", code: "35" },
  { name: "Plum", hex: "#8E4585", code: "36" },
  { name: "Bubble Gum", hex: "#FF7FAA", code: "37" },
  { name: "Salmon", hex: "#FA8072", code: "38" },
  { name: "Coral", hex: "#FF7F50", code: "39" },
  { name: "Gold", hex: "#FFD700", code: "40" },
  { name: "Silver", hex: "#C0C0C0", code: "41" },
  { name: "Grey", hex: "#808080", code: "42" },
  { name: "Dark Grey", hex: "#505050", code: "43" },
  { name: "Charcoal", hex: "#36454F", code: "44" },
  { name: "Toothpaste", hex: "#E0FFFF", code: "45" },
  { name: "Robin's Egg", hex: "#1DACD6", code: "46" },
  { name: "Evergreen", hex: "#05472A", code: "47" },
  { name: "Olive", hex: "#556B2F", code: "48" },
  { name: "Hot Coral", hex: "#FF5E4D", code: "49" },
  { name: "Blush", hex: "#DE5D83", code: "50" },
  { name: "Lavender", hex: "#E6E6FA", code: "51" },
  { name: "Bright Green", hex: "#66FF00", code: "52" },
  { name: "Sky", hex: "#7EC0EE", code: "53" },
  { name: "Light Grey", hex: "#D3D3D3", code: "54" },
  { name: "Sand", hex: "#C2B280", code: "55" },
  { name: "Maroon", hex: "#65000B", code: "56" },
  { name: "Raspberry", hex: "#E30B5D", code: "57" },
  { name: "Pastel Blue", hex: "#AEC6CF", code: "58" },
  { name: "Pastel Green", hex: "#77DD77", code: "59" },
  { name: "Grape", hex: "#6F2DA8", code: "60" },
];

// -------------------- Hama --------------------
const HamaRaw = [
  { name: "White", hex: "#FFFFFF", code: "H01" },
  { name: "Black", hex: "#1A1A1A", code: "H02" },
  { name: "Cream", hex: "#F2E8C9", code: "H03" },
  { name: "Yellow", hex: "#F2E03D", code: "H04" },
  { name: "Orange", hex: "#F09328", code: "H05" },
  { name: "Red", hex: "#C91A25", code: "H06" },
  { name: "Pink", hex: "#F28DAD", code: "H07" },
  { name: "Purple", hex: "#6E3E95", code: "H08" },
  { name: "Dark Blue", hex: "#2A307F", code: "H09" },
  { name: "Blue", hex: "#3B86C7", code: "H10" },
  { name: "Light Blue", hex: "#A5D1E6", code: "H11" },
  { name: "Green", hex: "#28835E", code: "H12" },
  { name: "Light Green", hex: "#A3C65C", code: "H13" },
  { name: "Brown", hex: "#7A4A28", code: "H14" },
  { name: "Light Brown", hex: "#B88A58", code: "H15" },
  { name: "Beige", hex: "#E8DCC4", code: "H16" },
  { name: "Flesh", hex: "#F5C4A8", code: "H17" },
  { name: "Grey", hex: "#8A8D8F", code: "H18" },
  { name: "Dark Grey", hex: "#4A4D4F", code: "H19" },
  { name: "Lilac", hex: "#BBA3D0", code: "H20" },
  { name: "Pastel Green", hex: "#A8D5BA", code: "H21" },
  { name: "Pastel Yellow", hex: "#F5E6A0", code: "H22" },
  { name: "Pastel Pink", hex: "#F0C4D0", code: "H23" },
  { name: "Pastel Blue", hex: "#A8C8E0", code: "H24" },
  { name: "Burgundy", hex: "#6E1420", code: "H25" },
  { name: "Turquoise", hex: "#3AA8A8", code: "H26" },
  { name: "Neon Yellow", hex: "#D4E830", code: "H27" },
  { name: "Neon Orange", hex: "#FF7A38", code: "H28" },
  { name: "Neon Pink", hex: "#FF5CA8", code: "H29" },
  { name: "Neon Green", hex: "#50D080", code: "H30" },
  { name: "Gold", hex: "#D4AF37", code: "H31" },
  { name: "Silver", hex: "#B8B8B8", code: "H32" },
  { name: "Copper", hex: "#B87333", code: "H33" },
  { name: "Pearl White", hex: "#F0F0E8", code: "H34" },
  { name: "Pearl Pink", hex: "#F5D0D8", code: "H35" },
  { name: "Pearl Blue", hex: "#D0E0F0", code: "H36" },
  { name: "Pearl Green", hex: "#D8F0D8", code: "H37" },
  { name: "Transparent Red", hex: "#E85050", code: "H38" },
  { name: "Transparent Blue", hex: "#50A0E8", code: "H39" },
  { name: "Transparent Green", hex: "#50C850", code: "H40" },
  { name: "Transparent Yellow", hex: "#F0E850", code: "H41" },
  { name: "Coral", hex: "#FF8060", code: "H42" },
  { name: "Salmon", hex: "#F89880", code: "H43" },
  { name: "Olive", hex: "#708028", code: "H44" },
  { name: "Teal", hex: "#208080", code: "H45" },
  { name: "Magenta", hex: "#C040A0", code: "H46" },
  { name: "Azure", hex: "#3080D0", code: "H47" },
  { name: "Ivory", hex: "#FFFFF0", code: "H48" },
  { name: "Slate", hex: "#607080", code: "H49" },
  { name: "Cranberry", hex: "#C04060", code: "H50" },
];

// -------------------- Artkal --------------------
const ArtkalRaw = [
  { name: "White", hex: "#FFFFFF", code: "A01" },
  { name: "Black", hex: "#111111", code: "A02" },
  { name: "Cream", hex: "#F5EAC8", code: "A03" },
  { name: "Yellow", hex: "#FFE000", code: "A04" },
  { name: "Orange", hex: "#FF9000", code: "A05" },
  { name: "Red", hex: "#E80018", code: "A06" },
  { name: "Coral", hex: "#FF6840", code: "A07" },
  { name: "Pink", hex: "#FF88AA", code: "A08" },
  { name: "Magenta", hex: "#D04090", code: "A09" },
  { name: "Purple", hex: "#7030A0", code: "A10" },
  { name: "Dark Purple", hex: "#401878", code: "A11" },
  { name: "Blue", hex: "#2080E0", code: "A12" },
  { name: "Dark Blue", hex: "#1040A0", code: "A13" },
  { name: "Light Blue", hex: "#80D0FF", code: "A14" },
  { name: "Cyan", hex: "#00C8D0", code: "A15" },
  { name: "Green", hex: "#20A040", code: "A16" },
  { name: "Dark Green", hex: "#106828", code: "A17" },
  { name: "Light Green", hex: "#90E860", code: "A18" },
  { name: "Mint", hex: "#A0F0C8", code: "A19" },
  { name: "Brown", hex: "#804820", code: "A20" },
  { name: "Light Brown", hex: "#B08050", code: "A21" },
  { name: "Tan", hex: "#D8B888", code: "A22" },
  { name: "Beige", hex: "#F0E8D0", code: "A23" },
  { name: "Flesh", hex: "#FFD0B0", code: "A24" },
  { name: "Peach", hex: "#FFE0C0", code: "A25" },
  { name: "Grey", hex: "#888888", code: "A26" },
  { name: "Dark Grey", hex: "#484848", code: "A27" },
  { name: "Light Grey", hex: "#D0D0D0", code: "A28" },
  { name: "Charcoal", hex: "#303840", code: "A29" },
  { name: "Gold", hex: "#E8C020", code: "A30" },
  { name: "Silver", hex: "#C0C0C0", code: "A31" },
  { name: "Burgundy", hex: "#780828", code: "A32" },
  { name: "Plum", hex: "#904878", code: "A33" },
  { name: "Lavender", hex: "#D8C8E8", code: "A34" },
  { name: "Periwinkle", hex: "#A8A8F0", code: "A35" },
  { name: "Turquoise", hex: "#40B8B8", code: "A36" },
  { name: "Teal", hex: "#208888", code: "A37" },
  { name: "Olive", hex: "#688028", code: "A38" },
  { name: "Evergreen", hex: "#085830", code: "A39" },
  { name: "Hot Coral", hex: "#FF5840", code: "A40" },
  { name: "Blush", hex: "#E85078", code: "A41" },
  { name: "Bright Green", hex: "#58F020", code: "A42" },
  { name: "Sky", hex: "#70C0F0", code: "A43" },
  { name: "Sand", hex: "#C8B888", code: "A44" },
  { name: "Maroon", hex: "#601020", code: "A45" },
  { name: "Raspberry", hex: "#D02060", code: "A46" },
  { name: "Pastel Blue", hex: "#B0D0E0", code: "A47" },
  { name: "Pastel Green", hex: "#90E090", code: "A48" },
  { name: "Grape", hex: "#683098", code: "A49" },
  { name: "Neon Yellow", hex: "#D8F020", code: "A50" },
  { name: "Neon Orange", hex: "#FF7030", code: "A51" },
  { name: "Neon Pink", hex: "#FF40A0", code: "A52" },
  { name: "Neon Green", hex: "#40E860", code: "A53" },
  { name: "Rust", hex: "#A04018", code: "A54" },
  { name: "Chocolate", hex: "#583018", code: "A55" },
  { name: "Caramel", hex: "#D0A058", code: "A56" },
  { name: "Ivory", hex: "#FFFFF0", code: "A57" },
  { name: "Slate", hex: "#587080", code: "A58" },
  { name: "Cranberry", hex: "#B03050", code: "A59" },
  { name: "Rose", hex: "#F0A8B8", code: "A60" },
];

const Palettes = {
  perler: preparePalette(PerlerRaw),
  hama: preparePalette(HamaRaw),
  artkal: preparePalette(ArtkalRaw),
};

export { Palettes, findNearestColor, hexToRgb, rgbToLab, ciede2000 };
