import fs from 'node:fs';

const root = new URL('../', import.meta.url);
let ok = true;
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
const requireToken = (where, text, token) => { if (!text.includes(token)) { console.error(`${where} missing:`, token); ok = false; } };

for (const f of [
  'docs/PHASE-7-RELEASE-CANDIDATE.md',
  'docs/PHASE-8-UI-ACCESSIBILITY.md',
  'docs/PHASE-9-FINAL-QA-DEPLOYMENT.md',
  'docs/VERCEL-DEPLOYMENT.md',
  'docs/FINAL-QA-CHECKLIST.md',
  'supabase/storage-policies.sql',
  'vercel.json',
  'scripts/build.mjs',
  'tests/production.mjs'
]) {
  if (!fs.existsSync(new URL(f, root))) { console.error('Missing:', f); ok = false; }
}

const html = read('index.html');
for (const token of ['id="releaseReadinessCard"','id="releaseReadinessStatus"','id="releaseCheckList"','id="runReleaseCheckBtn"','id="copyReleaseChecklistBtn"']) requireToken('index.html', html, token);

const js = read('js/shelfsense.js');
for (const token of [
  "const SHELFSENSE_VERSION = '1.0.0'",
  "const SHELFSENSE_PHASE = 'Phase 9 Final QA & Production Deployment'",
  'runReleasePreflight','productionSecurityHeaderCheck','deploymentChecklistText','copyReleaseChecklist',
  'hasUnsavedImageEdits','window.ShelfSenseBuild','decodeJwtPayload',
  'product-images/users/${uid}/${currentStoreId}/${product.id}/image-',
  'profile-images/${String(uid).replace',
  'Supabase Firebase-auth mode','Firebase token for Supabase'
]) requireToken('js/shelfsense.js', js, token);
if (js.includes('getStorage(app)') || js.includes('firebase-storage.js')) { console.error('Firebase Storage dependency returned unexpectedly.'); ok = false; }

const css = read('css/shelfsense.css');
for (const token of ['.skip-link','.avatar,.profile-avatar-large,.profile-photo-preview','overflow:hidden','border-radius:inherit','@media(max-width:760px)','prefers-contrast:more']) requireToken('css/shelfsense.css', css, token);

const vercel = read('vercel.json');
for (const token of ['"buildCommand": "npm run build"','"outputDirectory": "dist"','Content-Security-Policy','Strict-Transport-Security','X-Frame-Options']) requireToken('vercel.json', vercel, token);

const policies = read('supabase/storage-policies.sql');
for (const token of [
  "bucket_id = 'shelfsense-photos'",
  "https://securetoken.google.com/shelfsense-a2ccd",
  "auth.jwt()->>'aud' = 'shelfsense-a2ccd'",
  "(storage.foldername(name))[1] = 'profile-images'",
  "(storage.foldername(name))[2] = 'users'",
  'ShelfSense Firebase image uploads',
  'ShelfSense Firebase image deletes'
]) requireToken('supabase/storage-policies.sql', policies, token);

const pkg = JSON.parse(read('package.json'));
if (pkg.version !== '1.0.0') { console.error('Unexpected package version:', pkg.version); ok = false; }
for (const script of ['build','check:release','check:production']) if (!pkg.scripts?.[script]) { console.error('Missing script:', script); ok = false; }

if (!ok) process.exit(1);
console.log('ShelfSense v1.0.0 Phase 9 release check passed.');
