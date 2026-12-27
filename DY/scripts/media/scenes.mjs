import {
  W, H, TAU, FONT_BODY, FONT_BOLD, FONT_KAI,
  mod, clamp, lerp, mulberry32,
  linear, radial, roundRect, fillRoundRect, strokeRoundRect, circle, line, polygon,
  drawText, drawSpaced, drawEyebrow, drawHeadline, drawVignette, drawTopShade, drawBirds,
} from './canvas-kit.mjs';

/* ───────────────────────────── 通用小工具 ───────────────────────────── */

function sky(ctx, stops, y0 = 0, y1 = H) {
  ctx.save();
  ctx.fillStyle = linear(ctx, 0, y0, 0, y1, stops);
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function glow(ctx, x, y, radius, colorStops) {
  ctx.save();
  ctx.fillStyle = radial(ctx, x, y, 0, x, y, radius, colorStops);
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

function softEllipse(ctx, x, y, rx, ry, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function drawCloud(ctx, x, y, scale, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(x, y, 46 * scale, 14 * scale, 0, 0, TAU);
  ctx.ellipse(x + 26 * scale, y - 10 * scale, 28 * scale, 16 * scale, 0, 0, TAU);
  ctx.ellipse(x - 22 * scale, y - 6 * scale, 22 * scale, 12 * scale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/* ───────────────────────────── 1. 城市夜行 ───────────────────────────── */

const cityBack = (() => {
  const rng = mulberry32(41);
  const list = [];
  let x = -30;
  while (x < 560) {
    const w = 44 + rng() * 54;
    const top = 292 + rng() * 170;
    const windows = [];
    const colCount = Math.max(2, Math.floor(w / 16));
    const rowCount = Math.floor((720 - top) / 22);
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        if (rng() < 0.42) {
          windows.push({
            dx: 9 + c * ((w - 12) / colCount),
            dy: 14 + r * 22,
            w: 5 + rng() * 4,
            h: 8 + rng() * 5,
            color: rng() < 0.6 ? '255,196,120' : rng() < 0.5 ? '130,220,255' : '255,130,190',
            phase: rng() * TAU,
            speed: 0.6 + rng() * 1.6,
          });
        }
      }
    }
    list.push({ x, w, top, color: rng() < 0.5 ? '#1d1745' : '#221a52', windows });
    x += w + 3 + rng() * 6;
  }
  return list;
})();

const cityFront = [
  { x: -30, w: 118, top: 470, color: '#120e2c' },
  { x: 94, w: 86, top: 548, color: '#171233' },
  { x: 184, w: 132, top: 430, color: '#0e0b26' },
  { x: 316, w: 74, top: 520, color: '#141030' },
  { x: 390, w: 110, top: 464, color: '#100c29' },
  { x: 500, w: 80, top: 520, color: '#141030' },
];

const rainDrops = (() => {
  const rng = mulberry32(97);
  return Array.from({ length: 150 }, () => ({
    x: rng() * 640,
    phase: rng() * 1100,
    len: 12 + rng() * 22,
    speed: 520 + rng() * 300,
    width: 0.7 + rng() * 1.1,
    alpha: 0.1 + rng() * 0.28,
  }));
})();

function drawUmbrellaPerson(ctx, x, groundY, scale, walk, coat, umbA, umbB, accent) {
  ctx.save();
  ctx.translate(x, groundY);
  ctx.scale(scale, scale);
  const bob = Math.sin(walk * 2) * 3;
  const stride = Math.sin(walk) * 11;

  // 地面倒影
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = radial(ctx, 10, 4, 0, 10, 4, 92, [
    [0, 'rgba(0,0,0,.55)'],
    [0.55, accent.replace('ALPHA', '0.25')],
    [1, 'rgba(0,0,0,0)'],
  ]);
  ctx.beginPath();
  ctx.ellipse(10, 4, 94, 20, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // 腿
  ctx.strokeStyle = '#0b0a22';
  ctx.lineCap = 'round';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(-6, -74 + bob);
  ctx.lineTo(-8 + stride, -6);
  ctx.moveTo(10, -74 + bob);
  ctx.lineTo(12 - stride, -6);
  ctx.stroke();

  // 大衣
  ctx.save();
  ctx.shadowColor = accent.replace('ALPHA', '0.65');
  ctx.shadowBlur = 24;
  ctx.fillStyle = linear(ctx, 0, -150 + bob, 0, -62 + bob, [
    [0, coat[0]],
    [1, coat[1]],
  ]);
  roundRect(ctx, -27, -148 + bob, 56, 84, 22);
  ctx.fill();
  ctx.restore();

  // 手臂
  ctx.strokeStyle = coat[1];
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(14, -132 + bob);
  ctx.quadraticCurveTo(30, -118 + bob, 28, -150 + bob);
  ctx.stroke();

  // 头
  circle(ctx, 2, -166 + bob, 17, '#f1c7a5');
  ctx.fillStyle = '#141026';
  ctx.beginPath();
  ctx.arc(2, -169 + bob, 18, Math.PI * 1.02, Math.PI * 2.04);
  ctx.fill();

  // 伞柄
  ctx.strokeStyle = '#d9d4f2';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(20, -252 + bob);
  ctx.lineTo(24, -146 + bob);
  ctx.quadraticCurveTo(25, -138 + bob, 33, -142 + bob);
  ctx.stroke();

  // 伞面
  const ux = 14;
  const uy = -214 + bob;
  const r = 82;
  ctx.save();
  ctx.shadowColor = accent.replace('ALPHA', '0.75');
  ctx.shadowBlur = 30;
  ctx.fillStyle = linear(ctx, ux - r, uy - r, ux + r, uy + 16, [
    [0, umbA],
    [0.55, umbB],
    [1, umbA],
  ]);
  ctx.beginPath();
  ctx.arc(ux, uy, r, Math.PI, 0);
  ctx.quadraticCurveTo(ux + r * 0.82, uy + 12, ux + r * 0.62, uy + 2);
  ctx.quadraticCurveTo(ux + r * 0.42, uy - 8, ux + r * 0.3, uy + 6);
  ctx.quadraticCurveTo(ux, uy - 6, ux - r * 0.3, uy + 6);
  ctx.quadraticCurveTo(ux - r * 0.3, uy + 6, ux - r * 0.62, uy + 2);
  ctx.quadraticCurveTo(ux - r * 0.82, uy + 12, ux - r, uy);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 伞骨与高光
  ctx.strokeStyle = 'rgba(255,255,255,.26)';
  ctx.lineWidth = 1.6;
  for (const k of [-0.72, -0.36, 0, 0.36, 0.72]) {
    ctx.beginPath();
    ctx.moveTo(ux, uy - r);
    ctx.quadraticCurveTo(ux + k * r * 0.86, uy - r * 0.92, ux + k * r, uy - Math.sqrt(1 - k * k) * r * 0.02 - 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.5)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(ux, uy, r - 10, Math.PI * 1.08, Math.PI * 1.36);
  ctx.stroke();
  circle(ctx, ux, uy - r - 5, 4, '#fff2f7');

  // 伞沿雨滴
  for (let k = 0; k < 4; k++) {
    const dropT = mod(walk * 0.5 + k * 0.37, 1);
    const dx = ux + [-56, -18, 30, 60][k];
    const dy = uy + 6 + dropT * 42;
    ctx.globalAlpha = (1 - dropT) * 0.7;
    circle(ctx, dx, dy, 2, '#d6e8ff');
  }
  ctx.restore();
}

const cityNight = {
  slug: 'city-night',
  coverT: 3.1,
  audio: {
    chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 59, 64], [55, 59, 62, 67]],
    scale: [57, 60, 62, 64, 67, 69, 72, 76],
    bpm: 74,
    density: 0.42,
    wave: 'soft',
    padGain: 0.17,
    melodyGain: 0.125,
    noise: 'rain',
    noiseGain: 0.03,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#070a1f'],
      [0.3, '#171140'],
      [0.55, '#3a1b5e'],
      [0.7, '#4b2364'],
      [0.74, '#241443'],
      [1, '#090a1b'],
    ]);
    glow(ctx, 402, 250, 230, [
      [0, 'rgba(190,150,255,.22)'],
      [0.5, 'rgba(150,100,255,.08)'],
      [1, 'rgba(120,80,255,0)'],
    ]);
    circle(ctx, 402, 250, 44, 'rgba(235,222,255,.16)');
    circle(ctx, 402, 250, 36, 'rgba(240,230,255,.28)');
    ctx.save();
    ctx.globalAlpha = 0.5;
    circle(ctx, 390, 240, 7, 'rgba(190,170,240,.25)');
    circle(ctx, 414, 262, 5, 'rgba(190,170,240,.22)');
    ctx.restore();

    // 远景楼群
    for (const b of cityBack) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.top, b.w, 760 - b.top);
      line(ctx, b.x, b.top, b.x + b.w, b.top, 'rgba(170,150,255,.18)', 1.5);
      for (const wdw of b.windows) {
        const twinkle = 0.5 + 0.4 * Math.sin(t * wdw.speed + wdw.phase);
        ctx.fillStyle = `rgba(${wdw.color},${(0.2 + twinkle * 0.45).toFixed(3)})`;
        ctx.fillRect(b.x + wdw.dx, b.top + wdw.dy, wdw.w, wdw.h);
      }
    }

    // 前景楼
    for (const b of cityFront) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.top, b.w, 760 - b.top);
      ctx.fillStyle = 'rgba(255,255,255,.04)';
      ctx.fillRect(b.x, b.top, 3, 760 - b.top);
    }
    // 出租车顶灯与窗
    ctx.fillStyle = 'rgba(255,210,140,.55)';
    ctx.fillRect(120, 588, 14, 20);
    ctx.fillRect(144, 588, 14, 20);
    ctx.fillStyle = 'rgba(110,220,255,.4)';
    ctx.fillRect(210, 486, 18, 26);
    ctx.fillRect(242, 486, 18, 26);
    ctx.fillStyle = 'rgba(255,120,180,.5)';
    ctx.fillRect(332, 566, 14, 20);
    ctx.fillRect(418, 520, 16, 22);
    ctx.fillRect(448, 520, 16, 22);

    // 霓虹竖牌
    ctx.save();
    ctx.shadowColor = 'rgba(255,60,140,.95)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = linear(ctx, 0, 328, 0, 560, [
      [0, '#ff4d9a'],
      [0.55, '#ff3b7f'],
      [1, '#b14bff'],
    ]);
    roundRect(ctx, 428, 322, 62, 200, 14);
    ctx.fill();
    ctx.restore();
    strokeRoundRect(ctx, 435, 329, 48, 186, 10, 'rgba(255,225,240,.75)', 2);
    ['不', '夜', '街'].forEach((c, i) => {
      drawText(ctx, c, 459, 373 + i * 55, { size: 36, family: FONT_BOLD, align: 'center', color: '#fff6fb', shadow: { color: 'rgba(255,255,255,.7)', blur: 10, y: 0 } });
    });

    // 青色横牌
    ctx.save();
    ctx.shadowColor = 'rgba(50,230,255,.9)';
    ctx.shadowBlur = 24;
    fillRoundRect(ctx, 24, 500, 152, 42, 8, 'rgba(12,28,58,.85)');
    strokeRoundRect(ctx, 24, 500, 152, 42, 8, '#35e7ff', 2.5);
    ctx.restore();
    drawSpaced(ctx, 'NIGHT WALK', 38, 527, { size: 16, spacing: 2.5, color: '#8af4ff' });
    drawText(ctx, '24H', 40, 584, { size: 21, family: FONT_BOLD, color: '#ffd27a', shadow: { color: 'rgba(255,170,60,.9)', blur: 14, y: 0 } });
    drawText(ctx, '深夜营业', 36, 606, { size: 13, family: FONT_BODY, color: 'rgba(255,230,190,.85)' });

    // 湿路面
    ctx.save();
    const road = linear(ctx, 0, 740, 0, H, [
      [0, '#241748'],
      [0.4, '#150f34'],
      [1, '#070814'],
    ]);
    ctx.fillStyle = road;
    ctx.fillRect(0, 736, W, H - 736);
    ctx.restore();
    line(ctx, 0, 738, W, 738, 'rgba(255,170,220,.22)', 2);

    // 霓虹倒影
    const reflections = [
      [120, '#ff3b7f'], [224, '#35e7ff'], [330, '#ffb347'], [408, '#b14bff'], [458, '#ff3b7f'], [66, '#35e7ff'],
    ];
    for (const [rx, color] of reflections) {
      ctx.save();
      ctx.globalAlpha = 0.32 + 0.08 * Math.sin(t * 2.2 + rx);
      ctx.fillStyle = linear(ctx, rx, 742, rx, 920, [[0, color], [1, 'rgba(0,0,0,0)']]);
      ctx.beginPath();
      ctx.moveTo(rx - 16, 742);
      ctx.lineTo(rx + 16, 742);
      ctx.lineTo(rx + 44, 920);
      ctx.lineTo(rx - 44, 920);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 路面涟漪
    for (let i = 0; i < 9; i++) {
      const px = 40 + i * 58 + Math.sin(i * 3.1) * 14;
      const cycle = mod(t * 1.1 + i * 0.37, 1);
      ctx.save();
      ctx.globalAlpha = (1 - cycle) * 0.35;
      ctx.strokeStyle = '#c9dcff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(px, 800 + (i % 4) * 30, 8 + cycle * 26, 2.4 + cycle * 7, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // 远景行人
    drawUmbrellaPerson(ctx, 436 - t * 7, 770, 0.52, t * 5, ['#2c4468', '#1c2c4a'], '#2fd4e8', '#167e9c', 'rgba(60,220,255,ALPHA)');
    // 主行人
    drawUmbrellaPerson(ctx, 144 + t * 22, 842, 1.18, t * 5.4, ['#ff6b8a', '#c92a55'], '#ff5c8a', '#c72461', 'rgba(255,80,140,ALPHA)');

    // 雨丝
    ctx.save();
    ctx.lineCap = 'round';
    for (const drop of rainDrops) {
      const y = mod(drop.phase + t * drop.speed, 1100) - 70;
      const x = mod(drop.x - y * 0.16, 640) - 50;
      ctx.strokeStyle = `rgba(205,228,255,${drop.alpha})`;
      ctx.lineWidth = drop.width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - drop.len * 0.16, y + drop.len);
      ctx.stroke();
    }
    ctx.restore();
    drawVignette(ctx, 0.45, 0.4);
    drawTopShade(ctx, 0.3);
    drawEyebrow(ctx, 'CITY NIGHT WALK · 城市夜行');
    drawHeadline(ctx, [
      { text: '雨落下来，', size: 50 },
      { text: '霓虹才真正', size: 50 },
      { text: '亮起。', size: 50, color: '#ffd6e6' },
    ], { top: 104, gap: 12 });
  },
};

/* ───────────────────────────── 2. 海边日落 ───────────────────────────── */

const seaBars = (() => {
  const rng = mulberry32(23);
  return Array.from({ length: 40 }, (_, i) => ({
    y: 668 + i * 6.4,
    w: 24 + i * 4.2 + rng() * 30,
    x: (rng() - 0.5) * 26,
    alpha: 0.16 + rng() * 0.42,
    speed: 1 + rng() * 1.8,
    phase: rng() * TAU,
  }));
})();

const seasideSunset = {
  slug: 'seaside-sunset',
  coverT: 3.2,
  audio: {
    chords: [[50, 57, 62, 66], [55, 59, 62, 67], [59, 62, 66, 69], [57, 59, 64, 69]],
    scale: [62, 64, 66, 69, 71, 74, 76, 78],
    bpm: 70,
    density: 0.5,
    wave: 'bell',
    padGain: 0.155,
    melodyGain: 0.115,
    noise: 'waves',
    noiseGain: 0.06,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#241b58'],
      [0.24, '#6a357f'],
      [0.42, '#c14f7c'],
      [0.56, '#ff825f'],
      [0.67, '#ffc172'],
      [0.74, '#ffe0a0'],
    ]);
    glow(ctx, 335, 575, 420, [
      [0, 'rgba(255,220,150,.55)'],
      [0.35, 'rgba(255,160,100,.25)'],
      [1, 'rgba(255,120,90,0)'],
    ]);
    // 薄云
    for (let i = 0; i < 4; i++) {
      const cx = mod(90 + i * 150 + t * (4 + i), 700) - 80;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = i % 2 ? '#ffb6a6' : '#ffd2a8';
      roundRect(ctx, cx, 372 + i * 34, 120 + i * 24, 9, 5);
      ctx.fill();
      roundRect(ctx, cx + 26, 386 + i * 34, 84 + i * 10, 6, 3);
      ctx.fillStyle = 'rgba(120,60,130,.35)';
      ctx.fill();
      ctx.restore();
    }

    // 落日
    circle(ctx, 335, 566, 96, 'rgba(255,230,160,.16)');
    ctx.save();
    ctx.fillStyle = radial(ctx, 335, 544, 14, 335, 566, 84, [
      [0, '#fffbe6'],
      [0.5, '#ffe08a'],
      [0.85, '#ffab52'],
      [1, '#ff8c4a'],
    ]);
    ctx.shadowColor = 'rgba(255,180,90,.85)';
    ctx.shadowBlur = 50;
    ctx.beginPath();
    ctx.arc(335, 566, 80, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 飞鸟
    drawBirds(ctx, t, { color: 'rgba(58,26,76,.82)', count: 6, x: 48, y: 340, spread: 210, seed: 12 });

    // 远岛
    ctx.save();
    ctx.fillStyle = '#6b316e';
    ctx.beginPath();
    ctx.moveTo(0, 660);
    ctx.quadraticCurveTo(50, 622, 110, 648);
    ctx.quadraticCurveTo(150, 630, 192, 660);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = '#8a3d72';
    ctx.beginPath();
    ctx.moveTo(360, 660);
    ctx.quadraticCurveTo(420, 636, 470, 650);
    ctx.quadraticCurveTo(505, 642, 540, 660);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 海面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 660, 0, 880, [
      [0, '#ffb26e'],
      [0.18, '#e2727e'],
      [0.45, '#8d4a8e'],
      [0.8, '#3f2f78'],
      [1, '#242456'],
    ]);
    ctx.fillRect(0, 660, W, 240);
    ctx.restore();
    line(ctx, 0, 660, W, 660, 'rgba(255,225,170,.55)', 1.6);

    // 海面波光与金色倒影
    for (const bar of seaBars) {
      const dist = (bar.y - 660) / 250;
      const spread = 1 + dist * 1.5;
      const bx = 335 + bar.x * spread + Math.sin(t * bar.speed + bar.phase) * (5 + dist * 14);
      const wiggle = Math.sin(t * bar.speed * 1.3 + bar.phase) * 5;
      ctx.save();
      ctx.globalAlpha = bar.alpha * (0.85 + 0.15 * Math.sin(t * bar.speed + bar.phase));
      fillRoundRect(ctx, bx - (bar.w * spread) / 2, bar.y + wiggle * 0.3, bar.w * spread, 2.2 + dist * 3, 2, '#ffe3ad');
      ctx.restore();
    }
    // 海浪线
    ctx.save();
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 4; k++) {
      ctx.strokeStyle = `rgba(255,225,210,${0.18 + k * 0.05})`;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 12) {
        const y = 712 + k * 42 + Math.sin(x * 0.03 + t * (1 + k * 0.3) + k) * 4;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 沙滩
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 838, 0, H, [
      [0, '#f0b284'],
      [0.35, '#b77b83'],
      [0.75, '#5e4a7e'],
      [1, '#3a3366'],
    ]);
    ctx.beginPath();
    ctx.moveTo(0, 862);
    ctx.bezierCurveTo(120, 832, 300, 846, 540, 818);
    ctx.lineTo(540, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    // 浪花边缘
    ctx.strokeStyle = 'rgba(255,236,220,.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 860);
    for (let x = 0; x <= W; x += 9) {
      const y = 857 - (x / W) * 42 + Math.sin(x * 0.055 - t * 2.2) * 3.4;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,236,220,.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 870);
    for (let x = 0; x <= W; x += 9) {
      const y = 868 - (x / W) * 42 + Math.sin(x * 0.04 - t * 1.5 + 1) * 4;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // 沙滩上的两个人（背影剪影）
    const sitBob = Math.sin(t * 1.2) * 1.5;
    ctx.save();
    ctx.fillStyle = 'rgba(38,26,72,.94)';
    ctx.beginPath();
    ctx.ellipse(104, 902, 34, 16, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(88, 860 + sitBob, 18, 42, 0.12, 0, TAU);
    ctx.fill();
    circle(ctx, 90, 812 + sitBob, 15, 'rgba(38,26,72,.96)');
    ctx.beginPath();
    ctx.ellipse(150, 906, 30, 14, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(143, 868 - sitBob, 16, 36, -0.1, 0, TAU);
    ctx.fill();
    circle(ctx, 143, 826 - sitBob, 13.5, 'rgba(38,26,72,.96)');
    ctx.beginPath();
    ctx.ellipse(145, 828 - sitBob, 18, 9, -0.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 前景沙粒光点
    for (let i = 0; i < 16; i++) {
      const px = (i * 71 + 13) % 540;
      const py = 880 + ((i * 37) % 70);
      const a = 0.15 + 0.2 * (0.5 + 0.5 * Math.sin(t * 2 + i));
      circle(ctx, px, py + Math.sin(t + i) * 2, 1.6, `rgba(255,225,180,${a})`);
    }

    drawVignette(ctx, 0.3, 0.32, [40, 18, 50]);
    drawTopShade(ctx, 0.22);
    drawEyebrow(ctx, 'GOLDEN HOUR · 海边日落');
    drawHeadline(ctx, [
      { text: '把没说完的话，', size: 48, family: FONT_BOLD },
      { text: '交给海风。', size: 66, family: FONT_KAI, color: '#fff1d2' },
    ], { top: 106, gap: 12 });
  },
};

/* ───────────────────────────── 3. 山野露营 ───────────────────────────── */

const stars = (() => {
  const rng = mulberry32(303);
  return Array.from({ length: 130 }, () => ({
    x: rng() * W,
    y: rng() * 590,
    r: 0.6 + rng() * 1.7,
    phase: rng() * TAU,
    speed: 0.8 + rng() * 2.2,
    warm: rng() < 0.25,
  }));
})();

const mountainCamp = {
  slug: 'mountain-camp',
  coverT: 3.6,
  audio: {
    chords: [[45, 57, 60, 64], [53, 57, 60, 64], [48, 55, 60, 64], [43, 55, 59, 62]],
    scale: [57, 60, 62, 64, 67, 69, 72, 74],
    bpm: 66,
    density: 0.4,
    wave: 'bell',
    padGain: 0.19,
    melodyGain: 0.13,
    noise: 'wind',
    noiseGain: 0.022,
    crickets: true,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#050a1e'],
      [0.28, '#0d1b42'],
      [0.52, '#223366'],
      [0.68, '#515a8c'],
      [0.76, '#8e6f8f'],
    ]);
    // 银河
    ctx.save();
    ctx.translate(270, 290);
    ctx.rotate(-0.36);
    ctx.globalAlpha = 0.55;
    const band = ctx.createLinearGradient(0, -150, 0, 150);
    band.addColorStop(0, 'rgba(90,120,220,0)');
    band.addColorStop(0.5, 'rgba(160,160,240,.28)');
    band.addColorStop(1, 'rgba(90,120,220,0)');
    ctx.fillStyle = band;
    ctx.fillRect(-420, -150, 840, 300);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = 'rgba(255,180,220,.16)';
    ctx.fillRect(-320, -56, 640, 104);
    ctx.restore();

    // 星星
    for (const star of stars) {
      const twinkle = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * star.speed + star.phase));
      ctx.save();
      ctx.globalAlpha = twinkle;
      circle(ctx, star.x, star.y, star.r, star.warm ? '#ffe8c2' : '#e6efff');
      if (star.r > 1.7) {
        ctx.globalAlpha = twinkle * 0.35;
        ctx.strokeStyle = '#dfe9ff';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(star.x - star.r * 3, star.y);
        ctx.lineTo(star.x + star.r * 3, star.y);
        ctx.moveTo(star.x, star.y - star.r * 3);
        ctx.lineTo(star.x, star.y + star.r * 3);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 流星
    const meteorCycle = mod(t + 1.2, 8);
    if (meteorCycle < 0.9) {
      const p = meteorCycle / 0.9;
      const mx = lerp(90, 250, p);
      const my = lerp(120, 205, p);
      ctx.save();
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx - 46, my - 30);
      ctx.stroke();
      circle(ctx, mx, my, 2.2, '#ffffff');
      ctx.restore();
    }

    // 月亮
    glow(ctx, 404, 318, 150, [[0, 'rgba(255,244,205,.32)'], [0.5, 'rgba(255,230,180,.1)'], [1, 'rgba(255,230,180,0)']]);
    circle(ctx, 404, 318, 46, '#fff2cc');
    ctx.save();
    ctx.fillStyle = '#162452';
    ctx.beginPath();
    ctx.arc(387, 307, 42, 0, TAU);
    ctx.fill();
    ctx.restore();

    // 远山
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 420, 0, 720, [[0, '#284174'], [1, '#16264b']]);
    ctx.beginPath();
    ctx.moveTo(0, 640);
    ctx.lineTo(0, 548);
    ctx.lineTo(76, 505);
    ctx.lineTo(148, 556);
    ctx.lineTo(236, 470);
    ctx.lineTo(306, 530);
    ctx.lineTo(388, 462);
    ctx.lineTo(470, 536);
    ctx.lineTo(540, 482);
    ctx.lineTo(540, 760);
    ctx.lineTo(0, 760);
    ctx.closePath();
    ctx.fill();
    // 山顶积雪
    ctx.globalAlpha = 0.35;
    polygon(ctx, [[388, 462], [412, 494], [398, 490], [388, 504], [376, 488], [366, 496]], '#cbd9f5');
    polygon(ctx, [[236, 470], [260, 496], [246, 490], [236, 503], [224, 489], [214, 498]], '#cbd9f5');
    ctx.restore();

    // 中景林线
    ctx.save();
    ctx.fillStyle = '#0f1e36';
    ctx.beginPath();
    ctx.moveTo(0, 760);
    ctx.lineTo(0, 628);
    for (let x = 0; x <= 560; x += 28) {
      const h = 34 + ((x * 37) % 34);
      ctx.lineTo(x + 14, 628 - h);
      ctx.lineTo(x + 28, 628);
    }
    ctx.lineTo(540, 760);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 地面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 628, 0, H, [[0, '#122238'], [0.5, '#0d1a2a'], [1, '#080f1c']]);
    ctx.fillRect(0, 654, W, H - 654);
    // 近处草坡
    ctx.fillStyle = '#0a1420';
    ctx.beginPath();
    ctx.moveTo(0, 790);
    ctx.bezierCurveTo(140, 740, 360, 760, 540, 812);
    ctx.lineTo(540, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 松树剪影
    const pine = (x, base, h, color) => {
      ctx.save();
      ctx.fillStyle = color;
      ctx.fillRect(x - 4, base - h * 0.2, 8, h * 0.25);
      for (let k = 0; k < 4; k++) {
        const w = (h * 0.42) * (1 - k * 0.16);
        const top = base - h + k * h * 0.18;
        const bottom = top + h * 0.34;
        polygon(ctx, [[x, top], [x + w, bottom], [x - w, bottom]], color);
      }
      ctx.restore();
    };
    pine(36, 760, 200, '#071120');
    pine(506, 752, 172, '#071120');
    pine(486, 764, 112, '#0a1626');

    // 帐篷
    ctx.save();
    const tentGlow = radial(ctx, 372, 740, 10, 372, 740, 210, [
      [0, 'rgba(255,170,90,.35)'],
      [0.5, 'rgba(255,140,70,.12)'],
      [1, 'rgba(255,140,70,0)'],
    ]);
    ctx.fillStyle = tentGlow;
    ctx.fillRect(150, 520, 440, 430);
    // 帐篷外帐
    ctx.beginPath();
    ctx.moveTo(258, 772);
    ctx.quadraticCurveTo(300, 690, 362, 642);
    ctx.quadraticCurveTo(424, 690, 474, 772);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 258, 650, 474, 772, [[0, '#ff9c57'], [0.5, '#e2694c'], [1, '#9d3a46']]);
    ctx.fill();
    // 亮面
    ctx.beginPath();
    ctx.moveTo(362, 642);
    ctx.quadraticCurveTo(424, 690, 474, 772);
    ctx.lineTo(372, 772);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,210,140,.22)';
    ctx.fill();
    // 门帘
    ctx.beginPath();
    ctx.moveTo(344, 772);
    ctx.quadraticCurveTo(348, 710, 366, 672);
    ctx.quadraticCurveTo(386, 712, 392, 772);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, 0, 672, 0, 772, [[0, '#ffe6a8'], [1, '#ff9f4b']]);
    ctx.shadowColor = 'rgba(255,180,90,.9)';
    ctx.shadowBlur = 30;
    ctx.fill();
    ctx.shadowBlur = 0;
    // 门帘缝
    line(ctx, 368, 680, 370, 772, 'rgba(120,50,30,.4)', 1.5);
    // 地钉与风绳
    line(ctx, 362, 642, 250, 772, 'rgba(255,240,220,.28)', 1.4);
    line(ctx, 362, 642, 484, 772, 'rgba(255,240,220,.28)', 1.4);
    ctx.restore();

    // 篝火
    const fireX = 162;
    const fireY = 806;
    glow(ctx, fireX, fireY - 20, 240, [
      [0, 'rgba(255,170,80,.5)'],
      [0.35, 'rgba(255,120,50,.2)'],
      [1, 'rgba(255,100,40,0)'],
    ]);
    // 石头与木柴
    softEllipse(ctx, fireX, fireY + 14, 72, 12, 'rgba(0,0,0,.4)');
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * TAU + 0.3;
      softEllipse(ctx, fireX + Math.cos(ang) * 56, fireY + 8 + Math.sin(ang) * 12, 13, 8, i % 2 ? '#3b4152' : '#2b3040');
    }
    ctx.save();
    ctx.strokeStyle = '#5a3524';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fireX - 34, fireY + 12);
    ctx.lineTo(fireX + 32, fireY - 6);
    ctx.moveTo(fireX + 34, fireY + 12);
    ctx.lineTo(fireX - 30, fireY - 6);
    ctx.stroke();
    ctx.restore();
    // 火焰
    const flick = (seed) => Math.sin(t * (6 + seed * 1.2) + seed * 2.1) * 7 + Math.sin(t * 11 + seed) * 3;
    const drawFlame = (scale, fill, offset) => {
      ctx.save();
      ctx.translate(fireX + offset, fireY);
      ctx.fillStyle = fill;
      ctx.shadowColor = fill;
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(-34 * scale, 2);
      ctx.bezierCurveTo(-48 * scale, -34 * scale, -18 * scale + flick(1) * 0.4, -58 * scale, -2 * scale + flick(2) * 0.4, -98 * scale);
      ctx.bezierCurveTo(10 * scale, -64 * scale, 46 * scale + flick(3) * 0.4, -42 * scale, 34 * scale, -8 * scale);
      ctx.bezierCurveTo(26 * scale, 14 * scale, -24 * scale, 14 * scale, -34 * scale, 2);
      ctx.fill();
      ctx.restore();
    };
    drawFlame(1.05, 'rgba(255,96,40,.92)', 0);
    drawFlame(0.78, 'rgba(255,160,60,.96)', 0);
    drawFlame(0.46, 'rgba(255,232,150,.98)', 2);
    // 火星
    for (let i = 0; i < 16; i++) {
      const life = mod(t * (0.22 + (i % 5) * 0.035) + i * 0.173, 1);
      const ex = fireX + Math.sin(i * 2.7 + t * 1.4) * (14 + life * 52) + (i - 8) * 4 * life;
      const ey = fireY - 40 - life * 230;
      ctx.save();
      ctx.globalAlpha = (1 - life) * 0.9;
      circle(ctx, ex, ey, 1.3 + (i % 3) * 0.7, i % 2 ? '#ffd27a' : '#ff9a4d');
      ctx.restore();
    }

    // 前景暗角
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 780, 0, H, [[0, 'rgba(4,8,18,0)'], [1, 'rgba(4,8,18,.72)']]);
    ctx.fillRect(0, 760, W, 200);
    ctx.restore();

    drawVignette(ctx, 0.42, 0.28, [4, 8, 22]);
    drawTopShade(ctx, 0.25);
    drawEyebrow(ctx, 'WEEKEND CAMP · 山野露营');
    drawHeadline(ctx, [
      { text: '信号消失的两天，', size: 46 },
      { text: '快乐满格。', size: 68, color: '#ffe28a' },
    ], { top: 104, gap: 12 });
  },
};

/* ───────────────────────────── 4. 周末手冲咖啡 ───────────────────────────── */

const motes = (() => {
  const rng = mulberry32(511);
  return Array.from({ length: 30 }, () => ({
    x: rng() * W,
    y: 260 + rng() * 600,
    r: 1 + rng() * 2.6,
    phase: rng() * TAU,
    speed: 0.2 + rng() * 0.6,
    drift: 6 + rng() * 16,
  }));
})();

function drawSteam(ctx, x, y, t, height, scale = 1, alpha = 0.3, count = 3) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let k = 0; k < count; k++) {
    const ox = (k - (count - 1) / 2) * 12 * scale;
    ctx.strokeStyle = `rgba(255,248,238,${alpha * (0.6 + 0.4 * (k % 2))})`;
    ctx.lineWidth = 5 * scale;
    ctx.beginPath();
    for (let s = 0; s <= 20; s++) {
      const p = s / 20;
      const yy = y - p * height;
      const xx = x + ox + Math.sin(p * 5.2 + t * 1.7 + k * 1.4) * (6 + p * 12) * scale;
      if (s === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

const coffeeMorning = {
  slug: 'coffee-morning',
  coverT: 3.4,
  audio: {
    chords: [[48, 55, 59, 64], [45, 55, 60, 64], [41, 57, 60, 64], [43, 59, 62, 64]],
    scale: [60, 62, 64, 67, 69, 72, 74, 76],
    bpm: 84,
    density: 0.55,
    wave: 'bell',
    padGain: 0.15,
    melodyGain: 0.13,
    noise: 'none',
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#ffe9c9'],
      [0.34, '#ffd3a6'],
      [0.62, '#f3b17f'],
      [0.82, '#d88962'],
    ]);
    // 晨光
    glow(ctx, 470, 250, 420, [
      [0, 'rgba(255,248,220,.85)'],
      [0.35, 'rgba(255,225,170,.35)'],
      [1, 'rgba(255,210,160,0)'],
    ]);

    // 窗
    ctx.save();
    ctx.shadowColor = 'rgba(90,50,20,.25)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    fillRoundRect(ctx, 330, 306, 196, 306, 22, '#fff5e2');
    ctx.restore();
    ctx.save();
    roundRect(ctx, 342, 318, 172, 282, 12);
    ctx.clip();
    ctx.fillStyle = linear(ctx, 0, 318, 0, 600, [[0, '#8fcbe8'], [0.55, '#ffe1b5'], [1, '#ffbd7a']]);
    ctx.fillRect(342, 318, 172, 282);
    glow(ctx, 440, 400, 100, [[0, 'rgba(255,244,200,.95)'], [0.4, 'rgba(255,220,150,.55)'], [1, 'rgba(255,220,150,0)']]);
    circle(ctx, 440, 398, 30, '#fff7d6');
    drawCloud(ctx, mod(400 + t * 5, 520) - 30, 470, 0.8, 0.8);
    drawCloud(ctx, mod(300 + t * 3, 520) - 20, 520, 0.55, 0.65);
    // 窗外树影
    ctx.fillStyle = 'rgba(190,110,80,.38)';
    ctx.beginPath();
    ctx.ellipse(510, 560, 44, 68, -0.3, 0, TAU);
    ctx.ellipse(492, 610, 36, 28, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    // 窗框
    line(ctx, 428, 320, 428, 598, '#fff5e2', 10);
    line(ctx, 344, 462, 512, 462, '#fff5e2', 10);
    strokeRoundRect(ctx, 342, 318, 172, 282, 12, '#fff6e6', 8);

    // 窗台
    ctx.save();
    const sill = ctx.createLinearGradient(0, 608, 0, 640);
    sill.addColorStop(0, '#fff3df');
    sill.addColorStop(1, '#c78e66');
    ctx.fillStyle = sill;
    ctx.fillRect(314, 608, 228, 26);
    ctx.restore();
    // 窗台上的小盆栽
    ctx.save();
    ctx.fillStyle = '#c86a4e';
    ctx.beginPath();
    ctx.moveTo(358, 608);
    ctx.lineTo(368, 574);
    ctx.lineTo(404, 574);
    ctx.lineTo(414, 608);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff3e0';
    ctx.fillRect(365, 584, 42, 5);
    for (let i = 0; i < 6; i++) {
      const ang = -1.9 + i * 0.42 + Math.sin(t * 1.3 + i) * 0.04;
      ctx.save();
      ctx.translate(386, 574);
      ctx.rotate(ang);
      ctx.fillStyle = i % 2 ? '#6f9f62' : '#56864f';
      ctx.beginPath();
      ctx.ellipse(0, -24 - (i % 3) * 6, 8, 22 + (i % 3) * 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 光柱
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = linear(ctx, 500, 310, 30, 840, [
      [0, 'rgba(255,240,200,.28)'],
      [0.55, 'rgba(255,220,170,.08)'],
      [1, 'rgba(255,210,160,0)'],
    ]);
    ctx.beginPath();
    ctx.moveTo(342, 318);
    ctx.lineTo(520, 318);
    ctx.lineTo(210, 880);
    ctx.lineTo(-40, 880);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 木台面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 744, 0, H, [[0, '#9a623f'], [0.25, '#6f4029'], [1, '#2c1810']]);
    ctx.fillRect(0, 744, W, H - 744);
    ctx.fillStyle = 'rgba(255,220,170,.28)';
    ctx.fillRect(0, 744, W, 4);
    ctx.strokeStyle = 'rgba(40,20,10,.25)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      const y = 778 + i * 38;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(160, y + 6, 360, y - 6, 540, y + 3);
      ctx.stroke();
    }
    ctx.restore();

    // 咖啡豆
    for (const [bx, by, rot] of [[52, 786, -0.4], [84, 804, 0.3], [40, 816, 0.8], [458, 792, -0.2]]) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      ctx.fillStyle = '#4a2416';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 8.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,200,150,.45)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.quadraticCurveTo(0, 3.5, 10, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 手冲壶
    ctx.save();
    // 手柄
    ctx.strokeStyle = '#2c2320';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(122, 686);
    ctx.quadraticCurveTo(78, 684, 78, 716);
    ctx.quadraticCurveTo(80, 742, 126, 738);
    ctx.stroke();
    // 鹅颈壶嘴
    ctx.strokeStyle = '#b97a4c';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(222, 700);
    ctx.bezierCurveTo(256, 700, 256, 628, 286, 606);
    ctx.quadraticCurveTo(294, 600, 300, 606);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,225,190,.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(228, 696);
    ctx.bezierCurveTo(260, 694, 260, 624, 288, 604);
    ctx.stroke();
    // 壶身
    ctx.fillStyle = linear(ctx, 108, 650, 230, 750, [[0, '#e7b78a'], [0.35, '#c78a58'], [0.75, '#8d5a38'], [1, '#5f3a26']]);
    ctx.beginPath();
    ctx.moveTo(128, 660);
    ctx.lineTo(212, 660);
    ctx.quadraticCurveTo(234, 700, 222, 744);
    ctx.quadraticCurveTo(170, 760, 118, 744);
    ctx.quadraticCurveTo(106, 700, 128, 660);
    ctx.closePath();
    ctx.fill();
    // 高光
    ctx.strokeStyle = 'rgba(255,240,215,.55)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(134, 678);
    ctx.quadraticCurveTo(124, 710, 134, 736);
    ctx.stroke();
    // 壶盖
    softEllipse(ctx, 170, 660, 44, 11, '#d9a273');
    softEllipse(ctx, 170, 657, 36, 7, '#8a5738');
    circle(ctx, 170, 649, 9, '#2c2320');
    ctx.restore();

    // 水流
    ctx.save();
    const flowAlpha = 0.7 + 0.2 * Math.sin(t * 9);
    ctx.strokeStyle = `rgba(255,246,230,${flowAlpha})`;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,240,210,.8)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(300, 606);
    ctx.quadraticCurveTo(322, 600, 336, 612 + Math.sin(t * 7) * 1.4);
    ctx.stroke();
    ctx.restore();

    // 滤杯与分享壶
    ctx.save();
    // 分享壶玻璃
    fillRoundRect(ctx, 300, 690, 102, 66, 18, 'rgba(255,255,255,.16)');
    // 咖啡液
    ctx.save();
    roundRect(ctx, 300, 690, 102, 66, 18);
    ctx.clip();
    ctx.fillStyle = linear(ctx, 0, 720, 0, 758, [[0, '#7a3d20'], [0.35, '#4b2414'], [1, '#2a130b']]);
    ctx.beginPath();
    ctx.moveTo(296, 724 + Math.sin(t * 2.4) * 1.2);
    ctx.quadraticCurveTo(350, 717 + Math.sin(t * 2.4 + 1) * 1.4, 406, 724);
    ctx.lineTo(406, 760);
    ctx.lineTo(296, 760);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(214,150,90,.5)';
    ctx.beginPath();
    ctx.ellipse(351, 724, 50, 4.5, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    strokeRoundRect(ctx, 300, 690, 102, 66, 18, 'rgba(255,255,255,.62)', 2.6);
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(402, 724, 20, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    // 壶身高光
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(313, 704);
    ctx.lineTo(313, 734);
    ctx.stroke();
    // 滤杯
    ctx.fillStyle = linear(ctx, 290, 610, 416, 686, [[0, '#fffaf0'], [0.6, '#ecd9c2'], [1, '#c8a98a']]);
    ctx.beginPath();
    ctx.moveTo(296, 612);
    ctx.lineTo(408, 612);
    ctx.lineTo(384, 676);
    ctx.quadraticCurveTo(352, 692, 320, 676);
    ctx.closePath();
    ctx.fill();
    // 滤杯纹路
    ctx.strokeStyle = 'rgba(160,110,80,.35)';
    ctx.lineWidth = 2.2;
    for (const k of [-0.6, -0.3, 0, 0.3, 0.6]) {
      ctx.beginPath();
      ctx.moveTo(352 + k * 100, 624);
      ctx.lineTo(352 + k * 56, 672);
      ctx.stroke();
    }
    // 滤纸边与咖啡粉
    softEllipse(ctx, 352, 612, 56, 10, '#8a532f');
    softEllipse(ctx, 352, 614, 44, 6.5, '#4b2816');
    // 滴滤咖啡
    for (let k = 0; k < 3; k++) {
      const dp = mod(t * 2.2 + k * 0.33, 1);
      ctx.save();
      ctx.globalAlpha = (1 - dp) * 0.85;
      ctx.fillStyle = '#4b2414';
      ctx.beginPath();
      ctx.ellipse(352, 684 + dp * 36, 4, 5.5 + dp * 2, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 手冲蒸汽
    drawSteam(ctx, 352, 592, t, 138, 1.15, 0.32, 3);

    // 咖啡杯
    ctx.save();
    // 碟
    softEllipse(ctx, 492, 752, 52, 9, 'rgba(70,35,20,.45)');
    // 杯柄
    ctx.strokeStyle = '#f2dec8';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(518, 726, 16, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    // 杯身
    ctx.fillStyle = linear(ctx, 448, 694, 506, 752, [[0, '#fff6e8'], [0.6, '#ecd4b8'], [1, '#bd9878']]);
    ctx.beginPath();
    ctx.moveTo(454, 698);
    ctx.lineTo(500, 698);
    ctx.quadraticCurveTo(504, 736, 490, 748);
    ctx.quadraticCurveTo(476, 754, 464, 748);
    ctx.quadraticCurveTo(450, 736, 454, 698);
    ctx.closePath();
    ctx.fill();
    softEllipse(ctx, 477, 699, 23, 7.5, '#6b3a1f');
    softEllipse(ctx, 477, 700, 17, 5, '#3a1c0e');
    ctx.restore();
    drawSteam(ctx, 477, 688, t + 1.2, 80, 0.8, 0.34, 2);

    // 漂浮的光尘
    for (const mote of motes) {
      const mx = mod(mote.x + t * mote.drift, W + 20) - 10;
      const my = mote.y + Math.sin(t * mote.speed * 2 + mote.phase) * 14 - mod(t * mote.speed * 6, 40);
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(t * 1.4 + mote.phase));
      circle(ctx, mx, my, mote.r, '#fff3d4');
      ctx.restore();
    }

    drawVignette(ctx, 0.24, 0.34, [110, 55, 20]);
    drawEyebrow(ctx, 'SLOW MORNING · 周末的仪式感', { color: '#562c18', dotColor: '#e0452b' });
    drawHeadline(ctx, [
      { text: '从一杯手冲', size: 56, family: FONT_BOLD, color: '#3f2212' },
      { text: '开始。', size: 68, family: FONT_KAI, color: '#c53d26' },
    ], { top: 104, gap: 10, shadow: 'rgba(255,240,215,.55)' });
  },
};

/* ───────────────────────────── 5. 追风滑板 ───────────────────────────── */

const duskBuildings = (() => {
  const rng = mulberry32(613);
  const arr = [];
  let x = -10;
  while (x < 560) {
    const w = 34 + rng() * 48;
    const h = 40 + rng() * 110;
    arr.push({ x, w, h, color: rng() < 0.5 ? '#2b1842' : '#341c4d' });
    x += w + 4;
  }
  return arr;
})();

function drawSkater(ctx, t) {
  const jump = Math.abs(Math.sin(t * 1.55));
  const cx = 258 + Math.sin(t * 0.7) * 26;
  const groundY = 848;
  const y = groundY - jump * 74;
  const tilt = Math.sin(t * 1.55) * 0.12 - 0.1;

  // 影子
  ctx.save();
  ctx.globalAlpha = 0.45 - jump * 0.2;
  softEllipse(ctx, cx + 18, groundY + 12, 92 - jump * 28, 13 - jump * 4, 'rgba(8,4,20,.9)');
  ctx.restore();

  // 速度线
  ctx.save();
  ctx.strokeStyle = 'rgba(255,210,160,.32)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const sy = y - 20 - i * 18 + Math.sin(t * 6 + i) * 4;
    const len = 44 + ((i * 37) % 60);
    ctx.lineWidth = 2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(cx - 96 - ((t * 180 + i * 47) % 80), sy);
    ctx.lineTo(cx - 96 - len - ((t * 180 + i * 47) % 80), sy);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(cx, y);
  ctx.rotate(tilt);

  // 滑板
  ctx.save();
  ctx.translate(12, 66);
  ctx.rotate(-0.05 + Math.sin(t * 2.2) * 0.03);
  fillRoundRect(ctx, -96, -9, 192, 15, 8, linear(ctx, -96, 0, 96, 0, [[0, '#ffcf6a'], [0.5, '#ff6a5c'], [1, '#fe2c55']]));
  strokeRoundRect(ctx, -96, -9, 192, 15, 8, 'rgba(255,235,210,.55)', 2);
  // 板底高光
  line(ctx, -78, -4, 78, -4, 'rgba(255,255,255,.35)', 2.5);
  // 桥与轮子
  fillRoundRect(ctx, -68, 6, 24, 12, 3, '#c9c4da');
  fillRoundRect(ctx, 46, 6, 24, 12, 3, '#c9c4da');
  circle(ctx, -58, 24, 15, '#221a38');
  circle(ctx, -58, 24, 9, '#ffe9c9');
  circle(ctx, -58, 24, 4, '#221a38');
  circle(ctx, 58, 24, 15, '#221a38');
  circle(ctx, 58, 24, 9, '#ffe9c9');
  circle(ctx, 58, 24, 4, '#221a38');
  ctx.restore();

  // 后腿
  ctx.strokeStyle = '#1a1233';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.moveTo(-30, -20);
  ctx.lineTo(-40, 22);
  ctx.lineTo(-28, 50);
  ctx.stroke();
  // 前腿
  ctx.strokeStyle = '#211640';
  ctx.beginPath();
  ctx.moveTo(16, -22);
  ctx.lineTo(32, 12);
  ctx.lineTo(28, 52);
  ctx.stroke();
  // 鞋子
  fillRoundRect(ctx, -58, 44, 46, 17, 8, '#fff1df');
  fillRoundRect(ctx, 10, 46, 46, 17, 8, '#fff1df');
  fillRoundRect(ctx, -58, 53, 46, 6, 3, '#fe2c55');
  fillRoundRect(ctx, 10, 55, 46, 6, 3, '#fe2c55');

  // 连帽卫衣
  ctx.save();
  ctx.shadowColor = 'rgba(254,44,85,.6)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = linear(ctx, -40, -140, 40, -10, [[0, '#ff7b6f'], [0.55, '#ff4d68'], [1, '#c9204e']]);
  roundRect(ctx, -46, -128, 82, 116, 34);
  ctx.fill();
  ctx.restore();
  // 袖子：后手
  ctx.strokeStyle = '#e23b5e';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(-30, -100);
  ctx.lineTo(-78, -118);
  ctx.lineTo(-100, -88);
  ctx.stroke();
  circle(ctx, -102, -84, 11, '#f5c7a3');
  // 前手
  ctx.strokeStyle = '#ff5d70';
  ctx.beginPath();
  ctx.moveTo(24, -102);
  ctx.lineTo(70, -86);
  ctx.lineTo(96, -112);
  ctx.stroke();
  circle(ctx, 100, -116, 11, '#f5c7a3');
  // 兜帽与头
  softEllipse(ctx, 8, -128, 42, 18, '#ff6b74');
  circle(ctx, 12, -158, 27, '#f3c6a4');
  // 帽子
  ctx.fillStyle = '#20163d';
  ctx.beginPath();
  ctx.arc(12, -163, 29, Math.PI * 1.0, Math.PI * 2.0);
  ctx.lineTo(40, -152);
  ctx.quadraticCurveTo(10, -156, -15, -148);
  ctx.closePath();
  ctx.fill();
  fillRoundRect(ctx, 12, -170, 46, 10, 5, '#ffcf6a');
  ctx.restore();
}

const skateDusk = {
  slug: 'skate-dusk',
  coverT: 2.6,
  audio: {
    chords: [[52, 59, 64, 67], [48, 55, 60, 64], [55, 59, 62, 67], [50, 57, 62, 66]],
    scale: [64, 67, 69, 71, 74, 76, 79, 81],
    bpm: 96,
    density: 0.5,
    wave: 'pluck',
    padGain: 0.13,
    melodyGain: 0.15,
    noise: 'wind',
    noiseGain: 0.016,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#241844'],
      [0.2, '#5d2567'],
      [0.4, '#b53d6d'],
      [0.55, '#f06a62'],
      [0.66, '#ffab5b'],
      [0.74, '#ffd685'],
    ]);
    // 太阳
    glow(ctx, 356, 534, 310, [[0, 'rgba(255,230,160,.65)'], [0.4, 'rgba(255,170,90,.28)'], [1, 'rgba(255,140,80,0)']]);
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 468, 0, 608, [[0, '#fff4c2'], [0.55, '#ffcf6e'], [1, '#ff8a56']]);
    ctx.shadowColor = 'rgba(255,180,100,.8)';
    ctx.shadowBlur = 44;
    ctx.beginPath();
    ctx.arc(356, 540, 78, 0, TAU);
    ctx.fill();
    ctx.restore();
    // 云带
    for (let i = 0; i < 5; i++) {
      const cx = mod(60 + i * 130 + t * (6 + i * 2), 720) - 90;
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = i % 2 ? '#ff9e8e' : '#ffd39a';
      roundRect(ctx, cx, 300 + i * 44, 150 + (i % 3) * 40, 10, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(90,40,100,.35)';
      ctx.beginPath();
      ctx.ellipse(cx + 74, 318 + i * 44, 78 + (i % 3) * 14, 11, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 飞鸟
    drawBirds(ctx, t, { color: 'rgba(30,16,52,.85)', count: 5, x: 80, y: 370, spread: 150, seed: 31 });

    // 城市天际线
    for (const b of duskBuildings) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, 648 - b.h, b.w, b.h);
    }
    // 高压电线塔剪影
    ctx.save();
    ctx.strokeStyle = '#2a1745';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(98, 648);
    ctx.lineTo(84, 470);
    ctx.lineTo(112, 470);
    ctx.lineTo(98, 648);
    ctx.moveTo(70, 500);
    ctx.lineTo(126, 500);
    ctx.moveTo(78, 474);
    ctx.lineTo(118, 474);
    ctx.moveTo(72, 560);
    ctx.lineTo(124, 560);
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 500);
    ctx.quadraticCurveTo(40, 520, 70, 500);
    ctx.quadraticCurveTo(83, 525, 88, 524);
    ctx.quadraticCurveTo(100, 525, 108, 524);
    ctx.quadraticCurveTo(114, 525, 126, 500);
    ctx.quadraticCurveTo(200, 525, 320, 486);
    ctx.stroke();
    ctx.restore();

    // 路面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 640, 0, H, [[0, '#3a2050'], [0.3, '#281739'], [0.7, '#1a1029'], [1, '#0f0a19']]);
    ctx.fillRect(0, 648, W, H - 648);
    // 落日光带
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = linear(ctx, 0, 652, 0, 830, [[0, '#ffbd72'], [1, 'rgba(255,120,90,0)']]);
    ctx.beginPath();
    ctx.moveTo(300, 650);
    ctx.lineTo(420, 650);
    ctx.lineTo(630, 860);
    ctx.lineTo(-60, 860);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 透视道路标线
    ctx.save();
    const scroll = mod(t * 0.85, 1);
    for (let i = 0; i < 7; i++) {
      const p = mod(i / 7 + scroll, 1);
      const y1 = 660 + Math.pow(p, 2.1) * 320;
      const y2 = 660 + Math.pow(Math.min(1, p + 0.065), 2.1) * 320;
      const spread1 = 10 + Math.pow(p, 1.9) * 164;
      const spread2 = 10 + Math.pow(Math.min(1, p + 0.065), 1.9) * 164;
      ctx.globalAlpha = 0.25 + p * 0.5;
      fillRoundRect(ctx, 270 - spread1, y1, spread1 * 2, Math.max(1.5, (y2 - y1) * 0.72), 3, '#ffdc9c');
    }
    ctx.restore();

    // 左侧护栏（透视）
    ctx.save();
    ctx.strokeStyle = '#150d24';
    ctx.fillStyle = '#1c1130';
    ctx.beginPath();
    ctx.moveTo(230, 660);
    ctx.lineTo(0, 840);
    ctx.lineTo(0, 800);
    ctx.lineTo(230, 654);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,170,140,.32)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(230, 658);
    ctx.lineTo(0, 814);
    ctx.stroke();
    ctx.restore();
    // 右侧护栏立柱
    for (let i = 0; i < 5; i++) {
      const p = Math.pow((i + 0.6) / 5.2, 1.7);
      const px = 352 + p * 200;
      const base = 648 + p * 250;
      const h = 22 + p * 110;
      ctx.save();
      ctx.strokeStyle = '#150d24';
      ctx.lineWidth = 4 + p * 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, base);
      ctx.lineTo(px + p * 8, base - h);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,196,120,.95)';
      ctx.shadowColor = 'rgba(255,170,80,.95)';
      ctx.shadowBlur = 18 + p * 10;
      circle(ctx, px + p * 8, base - h, 3 + p * 4, '#ffe3a8');
      ctx.restore();
    }

    // 滑板少年
    drawSkater(ctx, t);

    // 飘动的光点
    for (let i = 0; i < 16; i++) {
      const px = mod(i * 83 + t * (18 + (i % 4) * 8), 600) - 30;
      const py = 420 + ((i * 59) % 360) + Math.sin(t * 2 + i) * 16;
      circle(ctx, px, py, 1.2 + (i % 3) * 0.8, `rgba(255,214,150,${0.2 + 0.25 * (0.5 + 0.5 * Math.sin(t * 2 + i))})`);
    }

    drawVignette(ctx, 0.4, 0.4, [20, 8, 38]);
    drawTopShade(ctx, 0.28);
    drawEyebrow(ctx, 'AFTER WORK · 街头时刻');
    drawHeadline(ctx, [
      { text: '下班后的街头', size: 54 },
      { text: '属于滑板。', size: 66, color: '#ffe066' },
    ], { top: 104, gap: 12 });
  },
};

/* ───────────────────────────── 6. 橘猫年糕 ───────────────────────────── */

function drawCat(ctx, t) {
  const breathe = 1 + Math.sin(t * 2.1) * 0.018;
  const earWiggle = Math.sin(t * 3.3) * 0.05;
  ctx.save();
  ctx.translate(280, 730);

  // 阴影
  softEllipse(ctx, 0, 96, 210, 26, 'rgba(120,60,20,.35)');

  // 尾巴
  ctx.save();
  ctx.strokeStyle = '#f08f33';
  ctx.lineWidth = 34;
  ctx.lineCap = 'round';
  const sway = Math.sin(t * 1.7) * 14;
  ctx.beginPath();
  ctx.moveTo(150, 10);
  ctx.bezierCurveTo(224, 26, 232 + sway * 0.4, 86, 178 + sway, 100);
  ctx.bezierCurveTo(120 + sway, 112, 66 + sway * 0.5, 98, 54 + sway * 0.4, 74);
  ctx.stroke();
  // 尾巴条纹
  ctx.strokeStyle = '#d66c1e';
  ctx.lineWidth = 8;
  for (const [ox, oy, rot] of [[208, 62, 0.5], [170, 104, 0.05], [112, 106, -0.1]]) {
    ctx.save();
    ctx.translate(ox + sway * 0.4, oy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(14, 0);
    ctx.stroke();
    ctx.restore();
  }
  // 尾尖
  circle(ctx, 54 + sway * 0.4, 74, 17, '#ffe3b0');
  ctx.restore();

  // 身体
  ctx.save();
  ctx.scale(1, breathe);
  ctx.fillStyle = linear(ctx, -160, -10, 180, 80, [[0, '#ffbf68'], [0.5, '#f79c3f'], [1, '#e77c26']]);
  ctx.beginPath();
  ctx.ellipse(0, 0, 188, 96, 0, 0, TAU);
  ctx.fill();
  // 腹部浅色
  ctx.fillStyle = linear(ctx, 0, 0, 0, 92, [[0, '#fff0cf'], [1, '#ffd9a0']]);
  ctx.beginPath();
  ctx.ellipse(16, 22, 126, 62, 0, 0, TAU);
  ctx.fill();
  // 背部条纹
  ctx.strokeStyle = '#d86a1c';
  ctx.lineCap = 'round';
  ctx.lineWidth = 13;
  for (const [sx, h] of [[-92, 38], [-46, 50], [2, 46], [50, 42]]) {
    ctx.beginPath();
    ctx.moveTo(sx, -90);
    ctx.quadraticCurveTo(sx + 10, -90 + h * 0.6, sx + 4, -90 + h);
    ctx.stroke();
  }
  ctx.restore();

  // 后腿/肚子上的爪子
  softEllipse(ctx, 110, 56, 46, 30, '#ffd79e');
  softEllipse(ctx, 122, 62, 22, 15, '#ffc982');
  // 前爪
  softEllipse(ctx, -36, 48, 36, 24, '#fff0d2');
  softEllipse(ctx, 22, 58, 34, 22, '#fff0d2');
  // 爪垫线条
  ctx.strokeStyle = 'rgba(190,120,70,.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-52, 56);
  ctx.lineTo(-52, 44);
  ctx.moveTo(-36, 58);
  ctx.lineTo(-36, 46);
  ctx.moveTo(-20, 56);
  ctx.lineTo(-20, 44);
  ctx.stroke();

  // 头
  ctx.save();
  ctx.translate(-118, -58);
  ctx.rotate(-0.1 + Math.sin(t * 1.1) * 0.015);

  // 耳朵
  ctx.save();
  ctx.translate(-32, -50);
  ctx.rotate(-0.06 + earWiggle);
  polygon(ctx, [[-38, 14], [-18, -58], [26, 0]], '#f5983b');
  polygon(ctx, [[-26, 8], [-17, -38], [12, -3]], '#ffb6a0');
  ctx.restore();
  ctx.save();
  ctx.translate(26, -52);
  ctx.rotate(0.05 - earWiggle);
  polygon(ctx, [[-26, 0], [20, -56], [38, 14]], '#f5983b');
  polygon(ctx, [[-12, -2], [17, -36], [26, 8]], '#ffb6a0');
  ctx.restore();

  // 头形
  ctx.fillStyle = linear(ctx, -70, -46, 60, 60, [[0, '#ffc06b'], [0.55, '#f9a147'], [1, '#ec8730']]);
  ctx.beginPath();
  ctx.ellipse(0, 0, 76, 66, 0, 0, TAU);
  ctx.fill();
  // 头顶条纹
  ctx.strokeStyle = '#d86a1c';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  for (const [x, rot] of [[-22, -0.22], [-2, 0], [18, 0.22]]) {
    ctx.save();
    ctx.translate(x, -52);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 20);
    ctx.stroke();
    ctx.restore();
  }
  // 脸颊浅色
  softEllipse(ctx, 0, 22, 46, 32, 'rgba(255,236,205,.92)');
  // 腮红
  softEllipse(ctx, -48, 18, 15, 9, 'rgba(255,120,110,.35)');
  softEllipse(ctx, 48, 18, 15, 9, 'rgba(255,120,110,.35)');
  // 闭眼（眯眼）
  ctx.strokeStyle = '#5a3019';
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-42, 2);
  ctx.quadraticCurveTo(-28, 12, -14, 2);
  ctx.moveTo(14, 2);
  ctx.quadraticCurveTo(28, 12, 42, 2);
  ctx.stroke();
  // 鼻子
  polygon(ctx, [[-8, 16], [8, 16], [0, 25]], '#f0777a');
  // 嘴
  ctx.strokeStyle = '#5a3019';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(0, 25);
  ctx.quadraticCurveTo(0, 36, -12, 34);
  ctx.quadraticCurveTo(-22, 32, -22, 24);
  ctx.moveTo(0, 25);
  ctx.quadraticCurveTo(0, 36, 12, 34);
  ctx.quadraticCurveTo(22, 32, 22, 24);
  ctx.stroke();
  // 胡须
  ctx.strokeStyle = 'rgba(255,246,228,.9)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-34, 22);
  ctx.lineTo(-86, 12);
  ctx.moveTo(-34, 30);
  ctx.lineTo(-88, 34);
  ctx.moveTo(34, 22);
  ctx.lineTo(86, 12);
  ctx.moveTo(34, 30);
  ctx.lineTo(88, 34);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

const orangeCat = {
  slug: 'orange-cat',
  coverT: 3.3,
  audio: {
    chords: [[48, 55, 60, 64], [57, 60, 64, 67], [53, 57, 60, 65], [55, 59, 62, 67]],
    scale: [67, 69, 72, 74, 76, 79, 81, 84],
    bpm: 104,
    density: 0.6,
    wave: 'bell',
    padGain: 0.12,
    melodyGain: 0.135,
    noise: 'none',
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#fff2d2'],
      [0.35, '#ffe0ae'],
      [0.7, '#ffc987'],
      [1, '#f2a45f'],
    ]);
    // 放射阳光
    ctx.save();
    ctx.translate(40, 40);
    for (let i = 0; i < 9; i++) {
      ctx.save();
      ctx.rotate(0.12 + i * 0.16 + Math.sin(t * 0.25 + i) * 0.02);
      ctx.fillStyle = `rgba(255,248,220,${0.16 + (i % 2) * 0.07})`;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(980, -46);
      ctx.lineTo(980, 30 + (i % 3) * 16);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // 窗
    ctx.save();
    ctx.shadowColor = 'rgba(140,80,30,.25)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    fillRoundRect(ctx, 66, 286, 408, 310, 30, '#fff6e4');
    ctx.restore();
    ctx.save();
    roundRect(ctx, 80, 300, 380, 282, 20);
    ctx.clip();
    ctx.fillStyle = linear(ctx, 0, 300, 0, 582, [[0, '#7dc9f0'], [0.55, '#bfe6f5'], [1, '#ffe5ba']]);
    ctx.fillRect(80, 300, 380, 282);
    glow(ctx, 388, 372, 130, [[0, 'rgba(255,248,200,.95)'], [0.4, 'rgba(255,230,150,.5)'], [1, 'rgba(255,230,150,0)']]);
    circle(ctx, 388, 372, 36, '#fff8d8');
    drawCloud(ctx, mod(120 + t * 6, 560) - 40, 372, 1.25, 0.92);
    drawCloud(ctx, mod(310 + t * 3.5, 560) - 40, 448, 0.95, 0.8);
    drawCloud(ctx, mod(40 + t * 4.5, 600) - 40, 510, 0.7, 0.65);
    ctx.restore();
    line(ctx, 270, 304, 270, 578, '#fff6e4', 11);
    line(ctx, 84, 440, 456, 440, '#fff6e4', 11);
    strokeRoundRect(ctx, 80, 300, 380, 282, 20, '#fff6e4', 8);
    // 窗台
    fillRoundRect(ctx, 48, 580, 444, 28, 12, linear(ctx, 0, 580, 0, 608, [[0, '#fff8ea'], [1, '#d59d6b']]));

    // 窗帘
    for (const side of [-1, 1]) {
      ctx.save();
      const baseX = side < 0 ? 40 : 500;
      ctx.fillStyle = linear(ctx, baseX - 30 * side, 0, baseX + 40 * side, 0, [[0, '#ff9e88'], [1, '#e26a63']]);
      ctx.beginPath();
      ctx.moveTo(baseX - 36 * side, 250);
      ctx.lineTo(baseX + 40 * side, 250);
      for (let y = 300; y <= 640; y += 26) {
        ctx.lineTo(baseX + (44 + Math.sin(y * 0.09 + side) * 7) * side, y);
      }
      ctx.quadraticCurveTo(baseX + 18 * side, 660, baseX - 30 * side, 648);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,50,50,.25)';
      ctx.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(baseX + (k * 20 - 4) * side, 258);
        ctx.quadraticCurveTo(baseX + (k * 22 - 14 + Math.sin(t * 0.8 + k) * 3) * side, 450, baseX + (k * 18 - 6) * side, 640);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 窗台木板
    fillRoundRect(ctx, 26, 606, 488, 30, 8, linear(ctx, 0, 606, 0, 636, [[0, '#f1c998'], [1, '#c88b58']]));

    // 地板
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 636, 0, H, [[0, '#d99c63'], [0.35, '#c58552'], [1, '#8a5232']]);
    ctx.fillRect(0, 636, W, H - 636);
    ctx.strokeStyle = 'rgba(90,45,20,.28)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const x = 40 + i * 95;
      ctx.beginPath();
      ctx.moveTo(x + i * 12, 640);
      ctx.lineTo(x - 60 + i * 32, H);
      ctx.stroke();
    }
    // 窗光斑
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#fff4d2';
    ctx.beginPath();
    ctx.moveTo(120, 640);
    ctx.lineTo(420, 640);
    ctx.lineTo(540, 900);
    ctx.lineTo(40, 900);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 猫窝垫子
    softEllipse(ctx, 286, 832, 238, 38, 'rgba(120,60,25,.28)');
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 810, 0, 880, [[0, '#ff9d8e'], [1, '#e2646c']]);
    ctx.beginPath();
    ctx.ellipse(280, 840, 232, 44, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,230,210,.55)';
    ctx.lineWidth = 5;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.ellipse(280, 838, 214, 34, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // 橘猫
    drawCat(ctx, t);

    // 阳光光斑与闪烁
    for (let i = 0; i < 7; i++) {
      const tw = 0.45 + 0.55 * Math.sin(t * (1.8 + i * 0.3) + i * 1.7);
      const px = 60 + i * 72;
      const py = 430 + ((i * 67) % 280);
      ctx.save();
      ctx.globalAlpha = clamp(tw, 0, 1) * 0.75;
      ctx.strokeStyle = '#fffbe8';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - 8, py);
      ctx.lineTo(px + 8, py);
      ctx.moveTo(px, py - 8);
      ctx.lineTo(px, py + 8);
      ctx.stroke();
      ctx.restore();
    }
    // 光尘
    for (let i = 0; i < 20; i++) {
      const px = (i * 97 + t * (8 + (i % 4) * 4)) % 540;
      const py = 330 + ((i * 53) % 380) + Math.sin(t * 1.4 + i) * 16;
      const a = 0.2 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.7 + i * 2));
      circle(ctx, px, py, 1.6 + (i % 3) * 1.1, `rgba(255,250,225,${a})`);
    }

    drawVignette(ctx, 0.22, 0.28, [120, 60, 15]);
    drawEyebrow(ctx, 'CAT DIARY · 猫咪日常', { color: '#6b3a1c', dotColor: '#ff5a3a' });
    drawHeadline(ctx, [
      { text: '晒太阳', size: 78, family: FONT_BOLD, color: '#432414' },
      { text: '才是正经事。', size: 50, family: FONT_BOLD, color: '#d9441f' },
    ], { top: 102, gap: 6, shadow: 'rgba(255,244,220,.6)' });
    drawText(ctx, '—— 年糕的周日下午', 44, 286, { size: 16, family: FONT_KAI, color: 'rgba(95,50,22,.85)' });
  },
};

/* ───────────────────────────── 7. 雨夜书店 ───────────────────────────── */

const bookRain = (() => {
  const rng = mulberry32(777);
  return Array.from({ length: 70 }, () => ({
    x: rng() * 380,
    phase: rng() * 600,
    len: 8 + rng() * 20,
    speed: 240 + rng() * 260,
    alpha: 0.12 + rng() * 0.25,
  }));
})();

const bokeh = (() => {
  const rng = mulberry32(808);
  const palette = ['255,190,110', '255,120,160', '100,220,255', '255,225,160', '190,140,255', '255,150,90'];
  return Array.from({ length: 18 }, () => ({
    x: 92 + rng() * 356,
    y: 345 + rng() * 300,
    r: 7 + rng() * 24,
    color: palette[Math.floor(rng() * palette.length)],
    phase: rng() * TAU,
    speed: 0.5 + rng() * 1.2,
  }));
})();

const rainyBookstore = {
  slug: 'rainy-bookstore',
  coverT: 3.4,
  audio: {
    chords: [[45, 57, 60, 64], [41, 57, 60, 64], [48, 55, 59, 64], [40, 56, 59, 62]],
    scale: [57, 60, 62, 64, 67, 69, 71, 72],
    bpm: 64,
    density: 0.38,
    wave: 'soft',
    padGain: 0.17,
    melodyGain: 0.125,
    noise: 'rain',
    noiseGain: 0.04,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#081218'],
      [0.35, '#0d1f29'],
      [0.7, '#14262c'],
      [1, '#0a1014'],
    ]);
    // 墙面木纹
    ctx.save();
    ctx.strokeStyle = 'rgba(255,220,170,.035)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const x = 20 + i * 46;
      ctx.beginPath();
      ctx.moveTo(x, 250);
      ctx.lineTo(x + Math.sin(i) * 8, 760);
      ctx.stroke();
    }
    ctx.restore();

    // 吊灯
    ctx.save();
    line(ctx, 458, 0, 458, 128, '#05090c', 3);
    const lampGlow = 0.85 + 0.15 * Math.sin(t * 2.3);
    glow(ctx, 458, 168, 210 * lampGlow, [[0, 'rgba(255,190,100,.55)'], [0.35, 'rgba(255,160,80,.22)'], [1, 'rgba(255,150,70,0)']]);
    ctx.fillStyle = linear(ctx, 420, 126, 496, 168, [[0, '#d79a58'], [0.6, '#9c5f33'], [1, '#5e341d']]);
    ctx.beginPath();
    ctx.moveTo(440, 126);
    ctx.lineTo(476, 126);
    ctx.lineTo(500, 166);
    ctx.lineTo(416, 166);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,230,180,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(440, 126);
    ctx.lineTo(476, 126);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(255,200,120,.9)';
    ctx.shadowBlur = 24;
    circle(ctx, 458, 170, 9, '#fff1c0');
    ctx.restore();

    // 窗框阴影与窗外
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    fillRoundRect(ctx, 58, 294, 424, 430, 16, '#2c1d16');
    ctx.restore();
    ctx.save();
    roundRect(ctx, 74, 310, 392, 398, 8);
    ctx.clip();
    ctx.fillStyle = linear(ctx, 0, 310, 0, 708, [[0, '#0c2233'], [0.45, '#1a3d54'], [0.75, '#2a4b5c'], [1, '#3a3f4a']]);
    ctx.fillRect(74, 310, 392, 398);
    // 窗外雨雾
    ctx.fillStyle = 'rgba(120,170,190,.12)';
    ctx.beginPath();
    ctx.ellipse(270, 690, 250, 50, 0, 0, TAU);
    ctx.fill();
    // 窗外模糊灯影
    for (const b of bokeh) {
      const pulse = 0.55 + 0.35 * Math.sin(t * b.speed + b.phase);
      ctx.save();
      ctx.globalAlpha = 0.12 + pulse * 0.2;
      ctx.fillStyle = `rgb(${b.color})`;
      ctx.shadowColor = `rgb(${b.color})`;
      ctx.shadowBlur = 30;
      circle(ctx, b.x, b.y, b.r, `rgb(${b.color})`);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.22;
      circle(ctx, b.x, b.y, b.r * 0.55, 'rgba(255,255,255,.4)');
      ctx.restore();
    }
    // 远处建筑剪影
    ctx.fillStyle = 'rgba(8,25,38,.75)';
    ctx.beginPath();
    ctx.moveTo(74, 708);
    ctx.lineTo(74, 610);
    ctx.lineTo(122, 610);
    ctx.lineTo(122, 582);
    ctx.lineTo(180, 582);
    ctx.lineTo(180, 626);
    ctx.lineTo(232, 626);
    ctx.lineTo(232, 560);
    ctx.lineTo(300, 560);
    ctx.lineTo(300, 606);
    ctx.lineTo(360, 606);
    ctx.lineTo(360, 572);
    ctx.lineTo(412, 572);
    ctx.lineTo(412, 618);
    ctx.lineTo(466, 618);
    ctx.lineTo(466, 708);
    ctx.closePath();
    ctx.fill();
    // 窗外雨丝
    for (const drop of bookRain) {
      const y = 310 + mod(drop.phase + t * drop.speed, 400);
      const x = 74 + mod(drop.x - (y - 310) * 0.18, 392);
      ctx.strokeStyle = `rgba(200,230,245,${drop.alpha})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - drop.len * 0.18, y + drop.len);
      ctx.stroke();
    }
    // 玻璃上的水珠
    for (let i = 0; i < 26; i++) {
      const dx = 86 + ((i * 67) % 360);
      const dy = 324 + ((i * 83) % 360) + ((i % 4) * (t * 9)) % 40;
      ctx.save();
      ctx.globalAlpha = 0.3 + (i % 3) * 0.12;
      ctx.fillStyle = 'rgba(210,235,245,.8)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, 2.6, 4.2, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 玻璃反光
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(120, 310);
    ctx.lineTo(180, 310);
    ctx.lineTo(80, 708);
    ctx.lineTo(74, 708);
    ctx.lineTo(74, 620);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 窗棂
    ctx.save();
    line(ctx, 271, 312, 271, 706, '#2a1b14', 14);
    line(ctx, 76, 504, 464, 504, '#2a1b14', 12);
    line(ctx, 277, 312, 277, 706, 'rgba(255,190,120,.18)', 1.6);
    line(ctx, 76, 498, 464, 498, 'rgba(255,190,120,.14)', 1.6);
    strokeRoundRect(ctx, 74, 310, 392, 398, 8, '#2a1b14', 12);
    ctx.restore();
    // 窗台
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 704, 0, 738, [[0, '#5c3a28'], [1, '#2a1912']]);
    ctx.fillRect(40, 706, 462, 28);
    ctx.fillStyle = 'rgba(255,200,140,.28)';
    ctx.fillRect(40, 706, 462, 3);
    ctx.restore();

    // 两侧书脊
    const spines = [
      { x: 0, w: 24, h: 132, color: '#6e3340', top: 756 },
      { x: 24, w: 18, h: 158, color: '#2f5d5e', top: 730 },
      { x: 42, w: 26, h: 120, color: '#a8793f', top: 768 },
      { x: 68, w: 16, h: 146, color: '#3b4b78', top: 742 },
      { x: 484, w: 22, h: 142, color: '#7a3f4a', top: 746 },
      { x: 506, w: 20, h: 164, color: '#35666a', top: 724 },
      { x: 526, w: 18, h: 124, color: '#b98b4c', top: 766 },
    ];
    for (const b of spines) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.top, b.w, H - b.top + 10);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      ctx.fillRect(b.x + 3, b.top, 3, H - b.top);
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.fillRect(b.x, b.top, b.w, 7);
    }

    // 桌面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 790, 0, H, [[0, '#3c2419'], [0.25, '#241611'], [1, '#0b0706']]);
    ctx.beginPath();
    ctx.moveTo(0, 814);
    ctx.quadraticCurveTo(270, 786, 540, 812);
    ctx.lineTo(540, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 打开的书
    ctx.save();
    const bookBob = Math.sin(t * 1.3) * 2.5;
    glow(ctx, 250, 780 + bookBob, 190, [[0, 'rgba(255,210,130,.55)'], [0.45, 'rgba(255,180,100,.18)'], [1, 'rgba(255,170,90,0)']]);
    ctx.translate(0, bookBob);
    // 书封底
    ctx.fillStyle = '#4f2a22';
    ctx.beginPath();
    ctx.moveTo(116, 778);
    ctx.quadraticCurveTo(186, 756, 250, 786);
    ctx.quadraticCurveTo(316, 758, 388, 776);
    ctx.lineTo(382, 846);
    ctx.quadraticCurveTo(318, 826, 250, 852);
    ctx.quadraticCurveTo(184, 828, 122, 848);
    ctx.closePath();
    ctx.fill();
    // 左页
    ctx.fillStyle = linear(ctx, 132, 0, 250, 0, [[0, '#f9eed8'], [0.75, '#f2ddb8'], [1, '#d9bd92']]);
    ctx.beginPath();
    ctx.moveTo(126, 774);
    ctx.quadraticCurveTo(190, 752, 250, 780);
    ctx.lineTo(250, 842);
    ctx.quadraticCurveTo(190, 818, 132, 840);
    ctx.closePath();
    ctx.fill();
    // 右页
    ctx.fillStyle = linear(ctx, 250, 0, 376, 0, [[0, '#dcc39a'], [0.3, '#f4e2c0'], [1, '#fbf1de']]);
    ctx.beginPath();
    ctx.moveTo(250, 780);
    ctx.quadraticCurveTo(312, 752, 378, 772);
    ctx.lineTo(372, 838);
    ctx.quadraticCurveTo(314, 818, 250, 842);
    ctx.closePath();
    ctx.fill();
    // 文字行
    ctx.strokeStyle = 'rgba(102,72,48,.5)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(154, 790 + i * 9);
      ctx.quadraticCurveTo(198, 782 + i * 9, 236, 794 + i * 9);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(264, 794 + i * 9);
      ctx.quadraticCurveTo(304, 782 + i * 9, 350, 786 + i * 9);
      ctx.stroke();
    }
    line(ctx, 250, 782, 250, 842, 'rgba(110,75,45,.55)', 2.4);
    // 书签
    ctx.strokeStyle = '#e35b6b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(250, 800);
    ctx.quadraticCurveTo(258 + Math.sin(t * 2) * 4, 832, 262 + Math.sin(t * 2) * 6, 868);
    ctx.stroke();
    ctx.restore();

    // 书本上方漂浮的暖光
    for (let i = 0; i < 9; i++) {
      const p = mod(t * 0.18 + i * 0.111, 1);
      const px = 250 + Math.sin(i * 2.1 + t * 0.9) * (40 + p * 90);
      const py = 760 - p * 190;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.8;
      circle(ctx, px, py, 1.6 + (i % 3), i % 2 ? '#ffd58a' : '#ffe8b8');
      ctx.restore();
    }

    // 书堆
    for (let i = 0; i < 3; i++) {
      fillRoundRect(ctx, 396 + (i % 2) * 6, 770 + i * 22, 104 - i * 10, 20, 4, ['#5c7c7a', '#b67654', '#7d5a7a'][i]);
      ctx.fillStyle = 'rgba(255,235,200,.65)';
      ctx.fillRect(402 + (i % 2) * 6, 774 + i * 22, 88 - i * 10, 4);
    }

    drawVignette(ctx, 0.44, 0.36, [4, 10, 14]);
    drawTopShade(ctx, 0.3);
    drawEyebrow(ctx, 'RAINY NIGHT · 雨夜书店', { dotColor: '#ffb347' });
    drawHeadline(ctx, [
      { text: '在文字里', size: 60, family: FONT_KAI, color: '#ffe6bf' },
      { text: '躲一场雨。', size: 60, family: FONT_KAI, color: '#ffcf87' },
    ], { top: 104, gap: 12 });
  },
};

/* ───────────────────────────── 8. 落日骑行 ───────────────────────────── */

function drawCyclist(ctx, t) {
  const bob = Math.sin(t * 4.2) * 3;
  const wheelSpin = t * 6.2;
  const cx = 272;
  const groundY = 858;

  // 地面投影
  ctx.save();
  ctx.globalAlpha = 0.5;
  softEllipse(ctx, cx + 10, groundY + 6, 170, 15, 'rgba(10,5,22,.85)');
  ctx.restore();

  const wheel = (x, y, r) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#1b1026';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,170,.65)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r - 2, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,225,190,.4)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 8; i++) {
      const a = wheelSpin + (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
      ctx.lineTo(Math.cos(a) * (r - 5), Math.sin(a) * (r - 5));
      ctx.stroke();
    }
    circle(ctx, 0, 0, 7, '#2a1838');
    circle(ctx, 0, 0, 3, '#ffd89a');
    ctx.restore();
  };

  ctx.save();
  ctx.translate(0, bob);
  // 后轮与前轮
  wheel(cx - 100, groundY - 58, 56);
  wheel(cx + 104, groundY - 58, 56);

  // 车架
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = linear(ctx, cx - 110, 0, cx + 110, 0, [[0, '#ff8a5c'], [0.5, '#ff5f6d'], [1, '#fe2c55']]);
  ctx.lineWidth = 9;
  ctx.beginPath();
  // 后三角
  ctx.moveTo(cx - 100, groundY - 58);
  ctx.lineTo(cx - 26, groundY - 150);
  ctx.lineTo(cx + 12, groundY - 54);
  ctx.closePath();
  ctx.stroke();
  // 主三角
  ctx.beginPath();
  ctx.moveTo(cx + 12, groundY - 54);
  ctx.lineTo(cx - 26, groundY - 152);
  ctx.lineTo(cx + 68, groundY - 158);
  ctx.lineTo(cx + 12, groundY - 54);
  ctx.stroke();
  // 前叉与车把
  ctx.beginPath();
  ctx.moveTo(cx + 104, groundY - 58);
  ctx.lineTo(cx + 72, groundY - 178);
  ctx.lineTo(cx + 94, groundY - 196);
  ctx.stroke();
  // 坐管
  ctx.beginPath();
  ctx.moveTo(cx - 26, groundY - 152);
  ctx.lineTo(cx - 36, groundY - 184);
  ctx.stroke();
  ctx.restore();
  // 车座
  fillRoundRect(ctx, cx - 62, groundY - 194, 52, 14, 7, '#261733');
  // 把手
  ctx.strokeStyle = '#261733';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 78, groundY - 194);
  ctx.lineTo(cx + 112, groundY - 206);
  ctx.stroke();
  // 曲柄与踏板
  const pedal = wheelSpin;
  const px = cx + 12 + Math.cos(pedal) * 24;
  const py = groundY - 54 + Math.sin(pedal) * 24;
  circle(ctx, cx + 12, groundY - 54, 15, '#2a1838');
  circle(ctx, cx + 12, groundY - 54, 7, '#ffd89a');
  line(ctx, cx + 12, groundY - 54, px, py, '#2a1838', 5);
  fillRoundRect(ctx, px - 14, py - 3, 28, 7, 3, '#1c1028');

  // 围巾（随风飘）
  ctx.save();
  ctx.strokeStyle = '#fe2c55';
  ctx.lineWidth = 15;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 26, groundY - 258);
  ctx.bezierCurveTo(cx - 16, groundY - 266 + Math.sin(t * 5) * 8, cx - 46, groundY - 244 + Math.sin(t * 5 + 1) * 16, cx - 96, groundY - 252 + Math.sin(t * 5 + 2) * 14);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,160,180,.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx + 20, groundY - 256);
  ctx.bezierCurveTo(cx - 16, groundY - 263 + Math.sin(t * 5) * 8, cx - 46, groundY - 241 + Math.sin(t * 5 + 1) * 16, cx - 92, groundY - 249 + Math.sin(t * 5 + 2) * 14);
  ctx.stroke();
  ctx.restore();

  // 骑行者：腿
  const hipX = cx - 28;
  const hipY = groundY - 196;
  const kneeX = cx + 14 + Math.cos(pedal + 0.6) * 24;
  const kneeY = groundY - 110 + Math.sin(pedal + 0.6) * 10;
  ctx.strokeStyle = '#241638';
  ctx.lineWidth = 20;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(px, py - 6);
  ctx.stroke();
  // 另一个腿（稍暗）
  ctx.strokeStyle = '#170e29';
  ctx.beginPath();
  ctx.moveTo(hipX + 4, hipY);
  ctx.lineTo(kneeX - 10, kneeY + 14);
  ctx.lineTo(px - 6, py - 20);
  ctx.stroke();
  // 鞋
  softEllipse(ctx, px - 2, py - 6, 19, 9, '#fff1df');

  // 躯干
  ctx.save();
  ctx.strokeStyle = linear(ctx, hipX, hipY, cx + 60, groundY - 280, [[0, '#4a2c78'], [1, '#2b1a4d']]);
  ctx.lineWidth = 44;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(cx + 34, groundY - 248);
  ctx.stroke();
  ctx.restore();
  // 手臂
  ctx.strokeStyle = '#38215c';
  ctx.lineWidth = 17;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 42, groundY - 252);
  ctx.lineTo(cx + 70, groundY - 218);
  ctx.lineTo(cx + 100, groundY - 200);
  ctx.stroke();
  circle(ctx, cx + 102, groundY - 200, 9, '#f3c6a4');
  // 背的斜挎包
  ctx.strokeStyle = '#ffcf6a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx + 20, groundY - 272);
  ctx.lineTo(cx - 22, groundY - 220);
  ctx.stroke();
  fillRoundRect(ctx, cx - 46, groundY - 234, 38, 30, 9, '#ffcf6a');
  // 头
  circle(ctx, cx + 40, groundY - 286, 23, '#f3c6a4');
  // 头盔
  ctx.fillStyle = '#fff1df';
  ctx.beginPath();
  ctx.arc(cx + 40, groundY - 290, 26, Math.PI * 1.03, Math.PI * 2.04);
  ctx.closePath();
  ctx.fill();
  fillRoundRect(ctx, cx + 40, groundY - 298, 34, 7, 3, '#ff6b6b');
  // 车把前灯
  ctx.save();
  ctx.shadowColor = 'rgba(255,220,150,.95)';
  ctx.shadowBlur = 20;
  circle(ctx, cx + 120, groundY - 186, 6, '#fff1c0');
  ctx.restore();
  ctx.restore();
}

const sunsetCycling = {
  slug: 'sunset-cycling',
  coverT: 3.2,
  audio: {
    chords: [[50, 57, 62, 66], [47, 57, 62, 66], [43, 55, 59, 62], [45, 57, 61, 64]],
    scale: [62, 64, 66, 69, 71, 74, 76, 78],
    bpm: 92,
    density: 0.55,
    wave: 'pluck',
    padGain: 0.14,
    melodyGain: 0.15,
    noise: 'wind',
    noiseGain: 0.018,
  },
  draw(ctx, t) {
    sky(ctx, [
      [0, '#3a2a70'],
      [0.22, '#7c3d7c'],
      [0.42, '#d55a72'],
      [0.58, '#ff8760'],
      [0.71, '#ffc66d'],
      [0.78, '#ffe09a'],
    ]);
    glow(ctx, 398, 566, 360, [[0, 'rgba(255,225,150,.65)'], [0.4, 'rgba(255,150,90,.28)'], [1, 'rgba(255,130,80,0)']]);
    // 云
    for (let i = 0; i < 5; i++) {
      const cx = mod(80 + i * 140 - t * (5 + i), 720) - 90;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = i % 2 ? '#ffb09a' : '#ffd6a0';
      roundRect(ctx, cx, 324 + i * 38, 130 + (i % 3) * 46, 10, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(100,45,110,.32)';
      ctx.beginPath();
      ctx.ellipse(cx + 70, 342 + i * 38, 74 + (i % 3) * 18, 10, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 太阳
    ctx.save();
    ctx.fillStyle = radial(ctx, 398, 540, 10, 398, 566, 84, [[0, '#fffbe2'], [0.45, '#ffe08a'], [0.85, '#ffa957'], [1, '#ff844e']]);
    ctx.shadowColor = 'rgba(255,170,90,.85)';
    ctx.shadowBlur = 52;
    ctx.beginPath();
    ctx.arc(398, 566, 82, 0, TAU);
    ctx.fill();
    ctx.restore();
    drawBirds(ctx, t, { color: 'rgba(40,20,66,.85)', count: 7, x: 70, y: 330, spread: 180, seed: 41 });

    // 远山与城市
    ctx.save();
    ctx.fillStyle = 'rgba(88,48,112,.8)';
    ctx.beginPath();
    ctx.moveTo(0, 642);
    ctx.quadraticCurveTo(70, 590, 150, 632);
    ctx.quadraticCurveTo(220, 606, 300, 642);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    for (const [x, w, h] of [[350, 20, 34], [374, 14, 52], [392, 22, 28], [420, 16, 44], [440, 26, 30], [470, 14, 56], [490, 22, 38], [516, 16, 26]]) {
      ctx.fillStyle = '#3a2350';
      ctx.fillRect(x, 642 - h, w, h);
    }
    // 河面
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 640, 0, 706, [[0, '#ffc27a'], [0.4, '#d76b7a'], [1, '#6a4088']]);
    ctx.fillRect(0, 642, W, 66);
    ctx.restore();
    for (let i = 0; i < 12; i++) {
      const wy = 650 + i * 4.6;
      const ww = 26 + i * 9 + Math.sin(t * 2 + i) * 8;
      ctx.save();
      ctx.globalAlpha = 0.5 - i * 0.025;
      fillRoundRect(ctx, 398 - ww / 2 + Math.sin(t * 1.8 + i) * 5, wy, ww, 2.2, 2, '#fff0c2');
      ctx.restore();
    }

    // 公路
    ctx.save();
    ctx.fillStyle = linear(ctx, 0, 700, 0, H, [[0, '#3b2654'], [0.35, '#231637'], [0.7, '#150e24'], [1, '#0c0815']]);
    ctx.beginPath();
    ctx.moveTo(0, 700);
    ctx.lineTo(W, 700);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // 路面透视线
    ctx.save();
    ctx.strokeStyle = 'rgba(255,200,140,.2)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const tx = 20 + i * 86;
      ctx.beginPath();
      ctx.moveTo(270 + (tx - 270) * 0.16, 702);
      ctx.lineTo(tx - 60, H);
      ctx.stroke();
    }
    ctx.restore();
    // 中央虚线滚动
    ctx.save();
    const scroll = mod(t * 0.52, 1);
    for (let i = 0; i < 7; i++) {
      const p = mod(i / 7 + scroll, 1);
      const y1 = 708 + Math.pow(p, 2.0) * 270;
      const y2 = 708 + Math.pow(Math.min(1, p + 0.065), 2.0) * 270;
      const half1 = 4 + Math.pow(p, 1.9) * 44;
      const half2 = 4 + Math.pow(Math.min(1, p + 0.065), 1.9) * 44;
      ctx.globalAlpha = 0.25 + p * 0.5;
      ctx.fillStyle = '#ffdba6';
      ctx.beginPath();
      ctx.moveTo(270 - half1, y1);
      ctx.lineTo(270 + half1, y1);
      ctx.lineTo(270 + half2, y2);
      ctx.lineTo(270 - half2, y2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 左侧护栏与路灯
    ctx.save();
    // 护栏横杆
    ctx.strokeStyle = '#1b102c';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(250, 704);
    ctx.lineTo(-80, 830);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,190,130,.4)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(250, 698);
    ctx.lineTo(-80, 823);
    ctx.stroke();
    // 护栏立柱
    for (let i = 0; i < 9; i++) {
      const p = Math.pow((i + 0.8) / 9.5, 1.9);
      const px = 250 - p * 330;
      const py = 704 + p * 120;
      ctx.strokeStyle = '#1b102c';
      ctx.lineWidth = 4 + p * 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - p * 4, py - 40 + p * 175);
      ctx.stroke();
    }
    // 路灯
    for (let i = 0; i < 3; i++) {
      const p = Math.pow((i + 1) / 3.4, 1.8);
      const px = 196 - p * 160;
      const baseY = 712 + p * 44;
      const poleH = 130 + p * 230;
      ctx.strokeStyle = '#170d26';
      ctx.lineWidth = 4 + p * 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, baseY);
      ctx.lineTo(px, baseY - poleH);
      ctx.quadraticCurveTo(px + 4, baseY - poleH - 26, px + 34 + p * 14, baseY - poleH - 22);
      ctx.stroke();
      ctx.save();
      ctx.shadowColor = 'rgba(255,190,110,.95)';
      ctx.shadowBlur = 26;
      circle(ctx, px + 36 + p * 14, baseY - poleH - 20, 5 + p * 3, '#ffe2a6');
      ctx.restore();
    }
    ctx.restore();

    // 骑行少年
    drawCyclist(ctx, t);

    // 空中飞絮
    for (let i = 0; i < 18; i++) {
      const px = mod(i * 71 + t * (22 + (i % 4) * 10), 600) - 30;
      const py = 380 + ((i * 67) % 400) + Math.sin(t * 2 + i) * 18;
      ctx.save();
      ctx.globalAlpha = 0.3 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + i));
      ctx.translate(px, py);
      ctx.rotate(t + i);
      ctx.fillStyle = '#ffe3ad';
      ctx.beginPath();
      ctx.ellipse(0, 0, 4, 1.8, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    drawVignette(ctx, 0.34, 0.4, [35, 14, 48]);
    drawTopShade(ctx, 0.26);
    drawEyebrow(ctx, 'SUNSET RIDE · 城市骑行');
    drawHeadline(ctx, [
      { text: '穿过晚风，', size: 54 },
      { text: '穿过落日。', size: 64, color: '#ffe27a' },
    ], { top: 104, gap: 12 });
  },
};

export const SCENES = [
  cityNight,
  seasideSunset,
  mountainCamp,
  coffeeMorning,
  skateDusk,
  orangeCat,
  rainyBookstore,
  sunsetCycling,
];
