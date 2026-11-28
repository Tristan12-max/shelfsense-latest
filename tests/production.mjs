import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let ok = true;
const fail = message => { console.error(message); ok = false; };
const text = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const build = spawnSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, encoding: 'utf8' });
if (build.status !== 0) fail(`Production build failed:\n${build.stderr || build.stdout}`);

const dist = path.join(root, 'dist');
for (const rel of ['index.html','config.js','js/shelfsense.js','js/theme-init.js','css/shelfsense.css','assets/shelfsense-logo.jpg','build-manifest.json']) {
  if (!fs.existsSync(path.join(dist, rel))) fail(`dist missing production file: ${rel}`);
}
for (const rel of ['firestore.rules','server.mjs','README.md','tests','docs','legacy','supabase','firebase.json','package.json']) {
  if (fs.existsSync(path.join(dist, rel))) fail(`Development-only artifact leaked into dist: ${rel}`);
}

const manifest = JSON.parse(text('dist/build-manifest.json'));
if (manifest.version !== '1.0.0') fail(`Unexpected build manifest version: ${manifest.version}`);

const config = text('config.js');
if (!config.includes("bucket: 'shelfsense-photos'")) fail('Production bucket does not match live Supabase bucket.');
if (!config.includes('useFirebaseAuth: true')) fail('Supabase Firebase Third-Party Auth must be enabled in production config.');
if (/sb_secret_|BEGIN PRIVATE KEY|private_key_id\s*[:=]/i.test(config)) fail('Potential private server credential found in browser config.');

const js = text('js/shelfsense.js');
for (const token of [
  "const SHELFSENSE_VERSION = '1.0.0'",
  'product-images/users/${uid}/${currentStoreId}/${product.id}/image-',
  'profile-images/${String(uid).replace',
  'getIdToken(false)',
  'Supabase Firebase-auth mode'
]) if (!js.includes(token)) fail(`Production JS missing: ${token}`);

const sql = text('supabase/storage-policies.sql');
if (!sql.includes("auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'")) fail('Supabase production policy does not pin the Firebase issuer.');
if (!sql.includes("auth.jwt()->>'aud' = 'shelfsense-a2ccd'")) fail('Supabase production policy does not pin the Firebase audience.');
if (!sql.includes('as restrictive') || !sql.includes('ShelfSense Firebase project guard')) fail('Supabase production policy is missing the restrictive Firebase-project guard.');
if (/create policy[\s\S]{0,160}for insert[\s\S]{0,200}bucket_id = 'shelfsense-photos'\s*\n\s*\);/i.test(sql)) fail('Supabase INSERT policy appears bucket-wide without Firebase claim checks.');

const vercel = JSON.parse(text('vercel.json'));
if (vercel.buildCommand !== 'npm run build') fail('Vercel build command mismatch.');
if (vercel.outputDirectory !== 'dist') fail('Vercel output directory mismatch.');
const headerPairs = (vercel.headers || []).flatMap(rule => rule.headers || []).map(h => `${h.key}:${h.value}`);
for (const key of ['Content-Security-Policy:','Strict-Transport-Security:','X-Content-Type-Options:nosniff','X-Frame-Options:DENY','Referrer-Policy:strict-origin-when-cross-origin']) {
  if (!headerPairs.some(pair => pair.startsWith(key))) fail(`Vercel security header missing: ${key}`);
}

const rules = text('firestore.rules');
for (const token of ['validNewOwnerDirectory','validStaffDirectoryCreate','validOpeningProductCreate','validMovementCreate','allow update, delete: if false;']) {
  if (!rules.includes(token)) fail(`Firestore production rule missing: ${token}`);
}

if (!ok) process.exit(1);
console.log('ShelfSense v1.0.0 production deployment checks passed.');
