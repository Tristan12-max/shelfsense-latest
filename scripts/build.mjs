import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const include = ['index.html', 'config.js', 'css', 'js', 'assets'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const entry of include) {
  const src = path.join(root, entry);
  const dest = path.join(out, entry);
  if (!fs.existsSync(src)) throw new Error(`Missing production asset: ${entry}`);
  const stat = fs.statSync(src);
  if (stat.isDirectory()) fs.cpSync(src, dest, { recursive: true });
  else fs.copyFileSync(src, dest);
}

// Vercel serves the contents of dist. No development docs, Firestore rules,
// source-only tests, or local server files are copied into the public output.
const manifest = {
  name: 'ShelfSense',
  version: '1.0.0',
  generatedAt: new Date().toISOString(),
  files: include
};
fs.writeFileSync(path.join(out, 'build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`ShelfSense production build created at ${out}`);
