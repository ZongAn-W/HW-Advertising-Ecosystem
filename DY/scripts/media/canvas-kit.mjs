import fs from 'node:fs';
import { GlobalFonts } from '@napi-rs/canvas';

export const W = 540;
export const H = 960;
export const FPS = 24;
export const DURATION = 8;
export const TOTAL_FRAMES = FPS * DURATION;

const FONT_CANDIDATES = [
  { file: 'C:/Windows/Fonts/msyh.ttc', family: 'YH', fallback: 'Microsoft YaHei, PingFang SC, Noto Sans SC, sans-serif' },
  { file: 'C:/Windows/Fonts/msyhbd.ttc', family: 'YHB', fallback: 'Microsoft YaHei, PingFang SC, Noto Sans SC, sans-serif' },
  { file: 'C:/Windows/Fonts/simkai.ttf', family: 'Kai', fallback: 'KaiTi, STKaiti, serif' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'YH', fallback: 'Noto Sans CJK SC, sans-serif' },
  { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'YHB', fallback: 'Noto Sans CJK SC, sans-serif' },
  { file: '/System/Library/Fonts/PingFang.ttc', family: 'YH', fallback: 'PingFang SC, sans-serif' },
  { file: '/System/Library/Fonts/PingFang.ttc', family: 'YHB', fallback: 'PingFang SC, sans-serif' },
];

const registered = new Map();
for (const candidate of FONT_CANDIDATES) {
  if (registered.has(candidate.family)) continue;
  if (!fs.existsSync(candidate.file)) continue;
  try {
    GlobalFonts.registerFromPath(candidate.file, candidate.family);
    registered.set(candidate.family, candidate.fallback);
  } catch {
    // 字体不可用时退回系统字体
  }
}

export const FONT_BODY = registered.has('YH') ? 'YH' : 'sans-serif';
export const FONT_BOLD = registered.has('YHB') ? 'YHB' : registered.has('YH') ? 'YH' : 'sans-serif';
export const FONT_KAI = registered.has('Kai') ? 'Kai' : 'serif';

export const TAU = Math.PI * 2;
export const mod = (n, m) => ((n % m) + m) % m;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function linear(ctx, x0, y0, x1, y1, stops) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export function radial(ctx, x0, y0, r0, x1, y1, r1, stops) {
  const gradient = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
}

export function fillRoundRect(ctx, x, y, w, h, r, fill) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

export function strokeRoundRect(ctx, x, y, w, h, r, stroke, width = 1) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.restore();
}

export function circle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function line(ctx, x1, y1, x2, y2, stroke, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function polygon(ctx, points, fill) {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export function drawText(ctx, text, x, y, { size = 16, family = FONT_BODY, color = '#ffffff', align = 'left', alpha = 1, shadow = null, baseline = 'alphabetic' } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (shadow) {
    ctx.shadowColor = shadow.color || 'rgba(0,0,0,.5)';
    ctx.shadowBlur = shadow.blur ?? 12;
    ctx.shadowOffsetY = shadow.y ?? 3;
  }
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function drawSpaced(ctx, text, x, y, { size = 12, spacing = 2.2, color = '#ffffff', alpha = 0.9, family = FONT_BOLD } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  let cursor = x;
  for (const char of text) {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + spacing;
  }
  ctx.restore();
}

/**
 * 栏目眉题：小圆点 + 英文栏目名 + 中文主题
 */
export function drawEyebrow(ctx, text, { x = 42, y = 76, color = '#ffffff', dotColor = '#fe2c55', alpha = 0.92, lineColor = null } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.arc(x + 4, y - 5, 4, 0, TAU);
  ctx.fillStyle = dotColor;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,.4)';
  ctx.shadowBlur = 8;
  drawSpaced(ctx, text, x + 18, y, { size: 12, spacing: 1.8, color, alpha: 1 });
  ctx.restore();

  if (lineColor) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    line(ctx, x, y + 17, x + 48, y + 17, lineColor, 2);
    ctx.restore();
  }
}

/**
 * 大标题，每一行可独立指定字号与字体。
 * lines: string[] 或 [{ text, size, family, color }]
 */
export function drawHeadline(ctx, lines, { x = 42, top = 106, size = 56, gap = 16, family = FONT_BOLD, color = '#ffffff', shadow = 'rgba(0,0,0,.38)' } = {}) {
  let cursorY = top;
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  for (const entry of lines) {
    const item = typeof entry === 'string' ? { text: entry } : entry;
    const itemSize = item.size ?? size;
    const itemFamily = item.family ?? family;
    const itemColor = item.color ?? color;
    ctx.font = `${itemSize}px ${itemFamily}`;
    ctx.fillStyle = itemColor;
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 5;
    ctx.fillText(item.text, x + (item.indent ?? 0), cursorY);
    cursorY += itemSize * 1.16 + (item.gapAfter ?? gap);
  }
  ctx.restore();
  return cursorY;
}

export function drawVignette(ctx, strength = 0.45, bottomStrength = 0.3, tint = [0, 0, 0]) {
  ctx.save();
  const [r, g, b] = tint;
  const edge = ctx.createRadialGradient(W / 2, H * 0.47, H * 0.22, W / 2, H * 0.47, H * 0.72);
  edge.addColorStop(0, `rgba(${r},${g},${b},0)`);
  edge.addColorStop(1, `rgba(${r},${g},${b},${strength})`);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);

  if (bottomStrength > 0) {
    const bottom = ctx.createLinearGradient(0, H * 0.66, 0, H);
    bottom.addColorStop(0, `rgba(${r},${g},${b},0)`);
    bottom.addColorStop(1, `rgba(${r},${g},${b},${bottomStrength})`);
    ctx.fillStyle = bottom;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);
  }
  ctx.restore();
}

export function drawTopShade(ctx, strength = 0.28) {
  ctx.save();
  const shade = ctx.createLinearGradient(0, 0, 0, 370);
  shade.addColorStop(0, `rgba(0,0,0,${strength})`);
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, 370);
  ctx.restore();
}

export function drawBirds(ctx, t, { color = 'rgba(20,24,40,.75)', count = 5, x = 120, y = 300, spread = 160, seed = 7 } = {}) {
  const rng = mulberry32(seed);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const bx = x + rng() * spread + Math.sin(t * 0.35 + i) * 22 + t * (4 + rng() * 3);
    const by = y + rng() * 90 + Math.cos(t * 0.5 + i * 1.7) * 10;
    const scale = 0.55 + rng() * 0.6;
    const flap = Math.sin(t * (4.5 + i * 0.3) + i * 1.3) * 5 * scale;
    ctx.lineWidth = 2.1 * scale;
    ctx.beginPath();
    ctx.moveTo(bx - 14 * scale, by + flap);
    ctx.quadraticCurveTo(bx - 6 * scale, by - 6 * scale, bx, by);
    ctx.quadraticCurveTo(bx + 6 * scale, by - 7 * scale, bx + 15 * scale, by + flap * 0.7);
    ctx.stroke();
  }
  ctx.restore();
}
