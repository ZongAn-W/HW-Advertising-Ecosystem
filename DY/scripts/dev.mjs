// 同时启动 Express API（3001）与 Vite 开发服务器（5173），无需额外安装 concurrently。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

if (!fs.existsSync(viteBin)) {
  console.error('未找到 Vite，请先运行 npm install。');
  process.exit(1);
}

const children = [];
let shuttingDown = false;

function start(label, args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, FORCE_COLOR: '1' },
  });
  children.push(child);
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    if (signal) return;
    if (code && code !== 0) {
      console.error(`[${label}] 已退出，退出码 ${code}`);
    }
    shutdown(code ?? 0);
  });
  return child;
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill();
      } catch {
        // 忽略已经退出的进程
      }
    }
  }
  setTimeout(() => process.exit(code), 300).unref();
  process.exitCode = code;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

start('api', ['--watch', '--disable-warning=ExperimentalWarning', 'server/index.js']);
start('web', [viteBin, '--host', '127.0.0.1']);
