import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
const iconsDir = path.join(publicDir, 'icons');

fs.mkdirSync(iconsDir, { recursive: true });

// Precompute CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedRect(x, y, rx, ry, rw, rh, radius) {
  const cx = Math.max(rx + radius, Math.min(x, rx + rw - radius));
  const cy = Math.max(ry + radius, Math.min(y, ry + rh - radius));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

const COLORS = {
  paper: [0xfa, 0xf8, 0xf4, 255], // #FAF8F4
  border: [0xd9, 0xd2, 0xc4, 255], // #D9D2C4
  ink: [0x1c, 0x1b, 0x18, 255], // #1C1B18
  page: [0xf7, 0xf3, 0xeb, 255], // #F7F3EB
  rule: [0xb4, 0xac, 0x9c, 255], // #B4AC9C
  amber: [0xc6, 0x8b, 0x2c, 255], // #C68B2C
};

/**
 * Sample LexiCraft editorial book emblem at normalized coordinates u, v in [0, 1].
 * mode: 'standard' | 'maskable' | 'android-foreground'
 */
function sampleIcon(u, v, mode) {
  // Base background
  if (mode === 'standard') {
    // Subtle rounded square card for standard icon
    if (!inRoundedRect(u, v, 0.02, 0.02, 0.96, 0.96, 0.21)) {
      return [0, 0, 0, 0];
    }
    if (!inRoundedRect(u, v, 0.045, 0.045, 0.91, 0.91, 0.185)) {
      return COLORS.border;
    }
  }

  // Transform into emblem coordinate space (s, t) in [0, 1]
  // Android adaptive icon foreground safe zone is 66/108 (~0.61); maskable is 0.68
  const scale = mode === 'android-foreground' ? 0.58 : mode === 'maskable' ? 0.68 : 0.78;
  const s = (u - 0.5) / scale + 0.5;
  const t = (v - 0.5) / scale + 0.5;

  // Outer editorial folio / dark ink badge
  if (inRoundedRect(s, t, 0.08, 0.14, 0.84, 0.72, 0.11)) {
    // Spine shadow
    if (Math.abs(s - 0.5) < 0.024 && t >= 0.21 && t <= 0.79) {
      return COLORS.ink;
    }

    // Left open page
    if (inRoundedRect(s, t, 0.15, 0.22, 0.325, 0.56, 0.045)) {
      const inLine1 = s >= 0.205 && s <= 0.42 && t >= 0.34 && t <= 0.385;
      const inLine2 = s >= 0.205 && s <= 0.39 && t >= 0.46 && t <= 0.505;
      const inLine3 = s >= 0.205 && s <= 0.415 && t >= 0.58 && t <= 0.625;
      if (inLine1 || inLine2 || inLine3) {
        return COLORS.ink;
      }
      return COLORS.page;
    }

    // Right open page
    if (inRoundedRect(s, t, 0.525, 0.22, 0.325, 0.56, 0.045)) {
      const inRibbonBody = s >= 0.675 && s <= 0.775 && t >= 0.22 && t <= 0.50;
      const notchDepth = 0.055;
      const distFromMid = Math.abs(s - 0.725) / 0.05;
      const inRibbonNotch = t > 0.50 - notchDepth * (1 - distFromMid);
      if (inRibbonBody && !inRibbonNotch) {
        return COLORS.amber;
      }
      const inRLine1 = s >= 0.58 && s <= 0.795 && t >= 0.58 && t <= 0.62;
      const inRLine2 = s >= 0.58 && s <= 0.74 && t >= 0.67 && t <= 0.71;
      if (inRLine1 || inRLine2) {
        return COLORS.rule;
      }
      return COLORS.page;
    }

    return COLORS.ink;
  }

  return mode === 'android-foreground' ? [0, 0, 0, 0] : COLORS.paper;
}

function renderIconPng(size, mode) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 supersampling for crisp anti-aliased edges
  const invTotal = 1 / (ss * ss);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const c = sampleIcon(u, v, mode);
          const alphaNorm = c[3] / 255;
          r += c[0] * alphaNorm;
          g += c[1] * alphaNorm;
          b += c[2] * alphaNorm;
          a += c[3];
        }
      }

      const idx = (y * size + x) * 4;
      const avgA = a * invTotal;
      if (avgA > 0) {
        const premulDiv = avgA / 255;
        rgba[idx] = Math.round(Math.min(255, (r * invTotal) / premulDiv));
        rgba[idx + 1] = Math.round(Math.min(255, (g * invTotal) / premulDiv));
        rgba[idx + 2] = Math.round(Math.min(255, (b * invTotal) / premulDiv));
        rgba[idx + 3] = Math.round(Math.min(255, avgA));
      }
    }
  }

  return encodePng(size, size, rgba);
}

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect x="10" y="10" width="492" height="492" rx="106" fill="#FAF8F4" stroke="#D9D2C4" stroke-width="14"/>
  <rect x="88" y="112" width="336" height="288" rx="44" fill="#1C1B18"/>
  <rect x="116" y="144" width="130" height="224" rx="18" fill="#F7F3EB"/>
  <rect x="266" y="144" width="130" height="224" rx="18" fill="#F7F3EB"/>
  <rect x="138" y="192" width="86" height="18" rx="6" fill="#1C1B18"/>
  <rect x="138" y="240" width="74" height="18" rx="6" fill="#1C1B18"/>
  <rect x="138" y="288" width="84" height="18" rx="6" fill="#1C1B18"/>
  <path d="M326 144h40v112l-20-18-20 18V144z" fill="#C68B2C"/>
  <rect x="288" y="288" width="86" height="16" rx="6" fill="#B4AC9C"/>
  <rect x="288" y="324" width="64" height="16" rx="6" fill="#B4AC9C"/>
</svg>
`;

fs.writeFileSync(path.join(publicDir, 'favicon.svg'), faviconSvg, 'utf8');

const specs = [
  { file: 'icon-192.png', size: 192, mode: 'standard' },
  { file: 'icon-512.png', size: 512, mode: 'standard' },
  { file: 'icon-maskable-512.png', size: 512, mode: 'maskable' },
  { file: 'apple-touch-icon-180.png', size: 180, mode: 'maskable' },
];

for (const spec of specs) {
  const png = renderIconPng(spec.size, spec.mode);
  const out = path.join(iconsDir, spec.file);
  fs.writeFileSync(out, png);
  console.log(`[pwa-icons] Wrote ${spec.file} (${spec.size}x${spec.size}, ${png.length} bytes)`);
}
console.log('[pwa-icons] Wrote public/favicon.svg');

// Also sync Android mipmap launcher icons when Capacitor android/ project exists
const androidResDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res');
if (fs.existsSync(androidResDir)) {
  const androidDensities = [
    { dir: 'mipmap-mdpi', legacy: 48, fg: 108 },
    { dir: 'mipmap-hdpi', legacy: 72, fg: 162 },
    { dir: 'mipmap-xhdpi', legacy: 96, fg: 216 },
    { dir: 'mipmap-xxhdpi', legacy: 144, fg: 324 },
    { dir: 'mipmap-xxxhdpi', legacy: 192, fg: 432 },
  ];
  for (const d of androidDensities) {
    const dirPath = path.join(androidResDir, d.dir);
    if (!fs.existsSync(dirPath)) continue;
    const legacyPng = renderIconPng(d.legacy, 'standard');
    const roundPng = renderIconPng(d.legacy, 'maskable');
    const fgPng = renderIconPng(d.fg, 'android-foreground');
    fs.writeFileSync(path.join(dirPath, 'ic_launcher.png'), legacyPng);
    fs.writeFileSync(path.join(dirPath, 'ic_launcher_round.png'), roundPng);
    fs.writeFileSync(path.join(dirPath, 'ic_launcher_foreground.png'), fgPng);
    console.log(`[android-icons] Synced ${d.dir} (${d.legacy}px / ${d.fg}px fg)`);
  }
}
