import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_EXTS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif']);

function findMemesDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'client/public/memes'),
    path.resolve(process.cwd(), 'dist/client/memes'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

export function listMemeFiles(): string[] {
  const dir = findMemesDir();
  if (!dir) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => ALLOWED_EXTS.has(path.extname(file).toLowerCase()))
    .sort();
}

export function pickRandomBoardMemes(count = 3): string[] {
  const all = listMemeFiles();
  if (all.length === 0) return [];
  const pool = [...all];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}
