export function formatCount(value) {
  const number = Number(value) || 0;
  if (number >= 100000000) return `${trimZero((number / 100000000).toFixed(1))}亿`;
  if (number >= 10000) return `${trimZero((number / 10000).toFixed(1))}万`;
  return String(number);
}

function trimZero(text) {
  return text.replace(/\.0$/, '');
}

export function relativeTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  const minute = 60000;
  const hour = 3600000;
  const day = 86400000;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)}小时前`;
  if (diff < day * 30) return `${Math.floor(diff / day)}天前`;
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const month = date.getMonth() + 1;
  const dayOfMonth = date.getDate();
  return sameYear ? `${month}月${dayOfMonth}日` : `${date.getFullYear()}年${month}月${dayOfMonth}日`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatUploadSize(bytes) {
  const number = Number(bytes) || 0;
  if (number >= 1024 * 1024 * 1024) return `${(number / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (number >= 1024 * 1024) return `${(number / 1024 / 1024).toFixed(1)} MB`;
  if (number >= 1024) return `${(number / 1024).toFixed(0)} KB`;
  return `${number} B`;
}

export function hashAccent(text = '') {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  const palettes = [
    ['#fe2c55', '#ff8a5b'],
    ['#7b5cff', '#25c6f4'],
    ['#11b886', '#8de56b'],
    ['#ff8a3d', '#ffd05b'],
    ['#f857a6', '#ff5858'],
    ['#4776e6', '#8e54e9'],
    ['#0ea5b7', '#52d3a0'],
    ['#f76b8a', '#f8c291'],
  ];
  return palettes[hash % palettes.length];
}

export function parseTagsInput(raw) {
  if (!raw) return [];
  const parts = raw
    .split(/[\s,，#]+/)
    .map((item) => item.replace(/^#+/, '').trim())
    .filter(Boolean);
  return [...new Set(parts)];
}

export function buildVideoLink(id) {
  return `/?v=${encodeURIComponent(id)}`;
}
