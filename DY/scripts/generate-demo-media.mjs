import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import ffmpegPath from 'ffmpeg-static';
import { W, H, FPS, DURATION, TOTAL_FRAMES } from './media/canvas-kit.mjs';
import { synthesizeAudio, writeWav } from './media/audio.mjs';
import { SCENES } from './media/scenes.mjs';
import { seedUsers } from '../server/seed-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = path.join(ROOT, 'public', 'media');
const VIDEO_DIR = path.join(MEDIA, 'videos');
const COVER_DIR = path.join(MEDIA, 'covers');
const AVATAR_DIR = path.join(MEDIA, 'avatars');

for (const dir of [VIDEO_DIR, COVER_DIR, AVATAR_DIR]) fs.mkdirSync(dir, { recursive: true });

const escapeXml = (value) => String(value).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

function avatarSvg(initial, accent, variant = 0) {
  const [c1, c2] = accent;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="1" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="240" height="240" rx="56" fill="url(#g)"/>
  <circle cx="${variant % 2 ? 200 : 36}" cy="34" r="82" fill="#ffffff" fill-opacity=".16"/>
  <circle cx="${variant % 2 ? 30 : 210}" cy="218" r="70" fill="#000000" fill-opacity=".12"/>
  <circle cx="120" cy="120" r="84" fill="#ffffff" fill-opacity=".12"/>
  <text x="120" y="152" text-anchor="middle" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif" font-weight="700" font-size="100" fill="#ffffff" fill-opacity=".96">${escapeXml(initial)}</text>
</svg>`;
}

function writeAvatars() {
  for (const user of seedUsers) {
    const initial = Array.from(user.nickname)[0] || user.username[0].toUpperCase();
    fs.writeFileSync(path.join(AVATAR_DIR, `${user.username}.svg`), avatarSvg(initial, user.accent));
  }
  const presets = [
    ['映', ['#fe2c55', '#ff7a59']],
    ['晴', ['#f6d365', '#fda085']],
    ['风', ['#43cea2', '#185a9d']],
    ['山', ['#4b6cb7', '#182848']],
    ['海', ['#2193b0', '#6dd5ed']],
    ['星', ['#8e2de2', '#4a00e0']],
  ];
  presets.forEach(([initial, accent], index) => {
    fs.writeFileSync(path.join(AVATAR_DIR, `preset-${index + 1}.svg`), avatarSvg(initial, accent, index));
  });
  const defaultCover = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#172032"/>
      <stop offset=".55" stop-color="#0e121b"/>
      <stop offset="1" stop-color="#1c1122"/>
    </linearGradient>
  </defs>
  <rect width="540" height="960" fill="url(#g)"/>
  <circle cx="430" cy="190" r="190" fill="#fe2c55" fill-opacity=".14"/>
  <circle cx="100" cy="760" r="230" fill="#25f4ee" fill-opacity=".1"/>
  <rect x="186" y="392" width="168" height="168" rx="52" fill="none" stroke="#ffffff" stroke-opacity=".4" stroke-width="5"/>
  <path d="M246 446 L316 476 L246 506 Z" fill="#ffffff" fill-opacity=".8"/>
  <text x="270" y="628" text-anchor="middle" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif" font-size="26" fill="#ffffff" fill-opacity=".62">映刻 · 发现此刻</text>
</svg>`;
  fs.writeFileSync(path.join(COVER_DIR, 'default.svg'), defaultCover);
}

function generateCover(scene) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  scene.draw(ctx, scene.coverT);
  fs.writeFileSync(path.join(COVER_DIR, `${scene.slug}.jpg`), canvas.toBuffer('image/jpeg', 88));
}

function generateVideo(scene) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const wavPath = path.join(os.tmpdir(), `yingke-${scene.slug}-${process.pid}.wav`);
  const outPath = path.join(VIDEO_DIR, `${scene.slug}.mp4`);

  const seed = SCENES.findIndex((s) => s.slug === scene.slug) + 3;
  const audio = synthesizeAudio(scene.audio, seed);
  writeWav(wavPath, audio);

  const args = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-i', wavPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-profile:v', 'high', '-level', '4.0', '-g', String(FPS * 2),
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
    '-t', String(DURATION), '-movflags', '+faststart',
    outPath,
  ];

  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    ffmpeg.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    ffmpeg.stdin.on('error', () => {});
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      fs.rmSync(wavPath, { force: true });
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with ${code}: ${stderr.slice(-800)}`));
    });

    (async () => {
      try {
        for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
          ctx.save();
          scene.draw(ctx, frame / FPS);
          ctx.restore();
          if (ffmpeg.stdin.destroyed) break;
          const ok = ffmpeg.stdin.write(canvas.data());
          if (!ok) await new Promise((res) => ffmpeg.stdin.once('drain', res));
        }
        ffmpeg.stdin.end();
      } catch (error) {
        ffmpeg.stdin.destroy();
        reject(error);
      }
    })();
  });
}

async function main() {
  writeAvatars();
  console.log('✓ 头像与默认封面已生成');

  const requested = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const scenes = requested.length ? SCENES.filter((scene) => requested.includes(scene.slug)) : SCENES;

  for (const scene of scenes) {
    const start = Date.now();
    generateCover(scene);
    await generateVideo(scene);
    const size = (fs.statSync(path.join(VIDEO_DIR, `${scene.slug}.mp4`)).size / 1024 / 1024).toFixed(2);
    console.log(`✓ ${scene.slug}  ${size} MB  ${((Date.now() - start) / 1000).toFixed(1)}s`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
