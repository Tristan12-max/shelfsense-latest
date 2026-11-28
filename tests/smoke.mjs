import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const required = [
  'index.html',
  'css/shelfsense.css',
  'js/shelfsense.js',
  'js/theme-init.js',
  'assets/shelfsense-logo.jpg',
  'assets/shelfsense-logo.png',
  'config.js',
  'server.mjs',
  'firestore.rules',
  'firebase.json',
  '.env.example',
  'docs/PHASE-2-AUTH-CLOUD.md',
  'docs/PHASE-3-SALES-INVENTORY.md',
  'docs/PHASE-4-INVENTORY-HARDENING.md',
  'docs/PHASE-5-REPORTING-RELIABILITY.md',
  'docs/PHASE-6-DEPLOYMENT-HARDENING.md',
  'docs/PHASE-7-RELEASE-CANDIDATE.md',
  'docs/PHASE-8-UI-ACCESSIBILITY.md',
  'docs/PHASE-9-FINAL-QA-DEPLOYMENT.md',
  'docs/VERCEL-DEPLOYMENT.md',
  'docs/FINAL-QA-CHECKLIST.md',
  'supabase/storage-policies.sql',
  'vercel.json',
  'scripts/build.mjs',
  'docs/DEPLOYMENT-CHECKLIST.md'
];
let ok = true;
for (const f of required) {
  if (!fs.existsSync(new URL(f, root))) {
    console.error('Missing:', f);
    ok = false;
  }
}

const html = fs.readFileSync(new URL('index.html', root), 'utf8');
for (const token of [
  'ShelfSense', './css/shelfsense.css', './js/shelfsense.js', '/assets/shelfsense-logo.jpg',
  'data-page="orders"', 'id="recordSaleBtn"', 'id="recordSaleModal"', 'id="restockModal"',
  'id="stockActivityBtn"', 'id="stockAdjustmentModal"', 'id="stockHistoryModal"',
  'id="adjustmentReason"', 'id="stockHistoryTable"', 'id="syncStatus"',
  'id="reportRange"', 'id="reportInventoryCost"', 'id="dataReliabilityCard"',
  'id="refreshCloudBtn"', 'id="exportBackupBtn"', 'id="dataHealthStatus"',
  'id="appLoading"', 'id="appLoadingTitle"', 'id="appLoadingMessage"', 'id="appReloadBtn"',
  'id="testImageStorageBtn"', 'id="imageStorageStatus"',
  'id="releaseReadinessCard"', 'id="runReleaseCheckBtn"', 'id="releaseCheckList"',
  'class="skip-link"', 'id="mainContent"', 'aria-controls="sidebar"', 'aria-live="polite"'
]) {
  if (!html.includes(token)) {
    console.error('index.html missing reference:', token);
    ok = false;
  }
}
if (!/supabase/i.test(html)) {
  console.error('Supabase client SDK is not loaded by index.html.');
  ok = false;
}

const jsUrl = new URL('js/shelfsense.js', root);
const js = fs.readFileSync(jsUrl, 'utf8');

const htmlIds = [...html.matchAll(/id="([^"]+)"/g)].map(match => match[1]);
const duplicateIds = htmlIds.filter((id, index) => htmlIds.indexOf(id) !== index);
if (duplicateIds.length) {
  console.error('Duplicate HTML ids:', [...new Set(duplicateIds)]);
  ok = false;
}

const directSelectors = [...js.matchAll(/\$\('#([A-Za-z0-9_-]+)'/g)].map(match => match[1]);
const dynamicSelectorIds = new Set(['manualBarcodeMissingBtn','scanAgainBarcodeMissingBtn','scanScannedAgainBtn','scannerResultThumb','viewScannedProductBtn','page-']);
const htmlIdSet = new Set(htmlIds);
const missingStaticSelectors = [...new Set(directSelectors)].filter(id => !htmlIdSet.has(id) && !dynamicSelectorIds.has(id));
if (missingStaticSelectors.length) {
  console.error('JavaScript selectors missing from static HTML:', missingStaticSelectors);
  ok = false;
}

for (const token of [
  'renderDashboard', 'renderInventory', 'renderForecast', 'renderReports', 'renderUsers', 'BarcodeDetector',
  'productImageKeyFor', 'avatarStorageKeyFor', 'putSupabaseImage', 'getSupabaseImage', 'deleteSupabaseImage', 'testSupabaseImageStorage', 'supabaseImageErrorMessage',
  'deleteProductFromCloud', 'sameUserId', 'staffProvisioningAuth', 'userDirectoryRef',
  'resolveFirebaseUserRecord', 'establishFirebaseSession', 'waitForInitialFirebaseUser',
  'refreshSecureCloudSession', 'startPersistentSessionObserver', 'startBackgroundCloudRefresh',
  'runtimeConfigIssues', 'setAppLoading', 'endFirebaseSession',
  'runTransaction', 'commitCompletedSale', 'commitRestock', 'cancelCompletedSale', 'stockMovements',
  'commitStockAdjustment', 'STOCK_ADJUSTMENT_TYPES', 'createProductWithOpeningStock', "opening_stock", 'renderStockHistory', 'openStockHistory',
  'handleInventoryOperationFailure', 'setConnectionStatus', 'lastMovementId', "'adjust_stock'", "id:'stock_activity'",
  "orders:'sales'", 'record_sale', 'void_sale', 'localDateInputValue', 'syncProductToCloud',
  'renderSalesSummary', 'openRecordSale', 'openRestock', 'init().catch',
  'reportRangeStart', 'renderReportSummary', 'csvSafeValue', 'printReportHtml',
  'computeDataHealth', 'renderDataHealth', 'storeBackupPayload', 'sha256Hex', 'exportStoreBackup',
  'refreshCloudDataFromSettings', 'lowStockNotifications', 'expiryAlertDays',
  "function createStoreId(uid){return `store-${String(uid||'').trim()}`",
  'uploadedImageKey', 'deferredDeleteImageKey', 'uploadedAvatarKey', 'deferredDeleteAvatarKey',
  'SHELFSENSE_VERSION', 'runReleasePreflight', 'deploymentChecklistText', 'hasUnsavedImageEdits', 'decodeJwtPayload'
]) {
  if (!js.includes(token)) {
    console.error('app logic missing:', token);
    ok = false;
  }
}

for (const forbidden of [
  'getStorage(app)',
  'upsert:true',
  'firebase-storage.js',
  'saveNewPassword(owner, data.password)',
  'loadProductsFromCloud(); // Fetch from Cloud',
  'Promise.allSettled([syncProductsToCloud(),syncOrdersToCloud(),syncStockMovementsToCloud()',
  'if(local)return migrateLocalUserToFirebase',
  'else if(state.products.length)await syncProductsToCloud()',
  'else if(state.orders.length)await syncOrdersToCloud()',
  'else if(state.movements.length)await syncStockMovementsToCloud()'
]) {
  if (js.includes(forbidden)) {
    console.error('obsolete/unsafe logic still present:', forbidden);
    ok = false;
  }
}

const config = fs.readFileSync(new URL('config.js', root), 'utf8');
if (!config.includes('supabase') || !config.includes('anonKey')) {
  console.error('config.js is missing the Supabase browser storage configuration.');
  ok = false;
}

if (!config.includes("bucket: 'shelfsense-photos'")) {
  console.error('Supabase bucket config must match live bucket shelfsense-photos');
  ok = false;
}
if (!config.includes('useFirebaseAuth')) {
  console.error('config.js is missing the optional Supabase/Firebase third-party auth switch.');
  ok = false;
}
if (/serviceRole|service_role/i.test(config)) {
  console.error('config.js must never contain a Supabase service-role key.');
  ok = false;
}

const managerPermissions = js.match(/'Manager': new Set\(\[([^\]]+)\]\)/)?.[1] || '';
const employeePermissions = js.match(/'Employee': new Set\(\[([^\]]+)\]\)/)?.[1] || '';
if (!managerPermissions.includes("'adjust_stock'") || employeePermissions.includes("'adjust_stock'")) {
  console.error('Stock adjustment role boundary is incorrect.');
  ok = false;
}

const rules = fs.readFileSync(new URL('firestore.rules', root), 'utf8');
for (const token of [
  'userDirectory', 'activeInStore', 'isStoreOwner', 'canManageSales', 'canAdjustStock', 'canManageSettings',
  'validNewOwnerDirectory', "request.resource.data.storeId == 'store-' + uid", 'validStaffDirectoryCreate',
  'matchingMovementAfter', 'validOpeningProductCreate', 'validProductCreate', 'validMovementCreate', 'validAdjustmentMovement',
  'getAfter(', 'lastMovementId', 'resource.data.quantity == 0',
  'match /stores/{storeId}/products/{productId}',
  'match /stores/{storeId}/orders/{orderId}',
  'match /stores/{storeId}/stockMovements/{movementId}',
  'allow update, delete: if false;'
]) {
  if (!rules.includes(token)) {
    console.error('firestore.rules missing:', token);
    ok = false;
  }
}
if (!rules.includes("request.resource.data.type == 'adjustment' && validAdjustmentMovement(storeId)")) {
  console.error('Firestore rules do not enforce the management-only adjustment path.');
  ok = false;
}
if (!rules.includes("'readAlerts', 'clearedAlerts', 'reviewedAlerts', 'updatedAt'")) {
  console.error('Firestore rules do not restrict employee state updates to alert-review fields.');
  ok = false;
}

const css = fs.readFileSync(new URL('css/shelfsense.css', root), 'utf8');
for (const token of [
  '.sales-page-head', '.sale-item-row', '.restock-modal', '.stock-movement-list',
  '.stock-adjustment-modal', '.stock-history-modal', '.movement-delta', '.sync-status',
  '.reports-page-head', '.report-summary-grid', '.data-reliability-card', '.data-health-pill',
  '.app-loading', '.app-loading-spinner', '.sync-status.syncing', '.release-readiness-card', '.release-check-item',
  '.skip-link', '.avatar,.profile-avatar-large,.profile-photo-preview', ':focus-visible', '@media(max-width:760px)'
]) {
  if (!css.includes(token)) {
    console.error('Required CSS missing:', token);
    ok = false;
  }
}

const server = fs.readFileSync(new URL('server.mjs', root), 'utf8');
for (const token of ['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', "'Cache-Control'"]) {
  if (!server.includes(token)) {
    console.error('server.mjs security/cache hardening missing:', token);
    ok = false;
  }
}

const firebaseJson = fs.readFileSync(new URL('firebase.json', root), 'utf8');
for (const token of ['"firestore"', '"hosting"', 'firestore.rules', 'X-Frame-Options']) {
  if (!firebaseJson.includes(token)) {
    console.error('firebase.json deployment config missing:', token);
    ok = false;
  }
}

const syntax = spawnSync(process.execPath, ['--check', fileURLToPath(jsUrl)], { encoding: 'utf8' });
if (syntax.status !== 0) {
  console.error('JavaScript syntax check failed:');
  console.error(syntax.stderr || syntax.stdout);
  ok = false;
}

for (const token of ['isLocalProfileImageKey', 'blobToDataUrl', 'profileImageErrorMessage', 'putSupabaseImage', 'product-images/users/${uid}/${currentStoreId}/${product.id}/image-', 'profile-images/${String(uid).replace']) {
  if (!js.includes(token)) {
    console.error('Profile image hardening missing:', token);
    ok = false;
  }
}

if (!ok) process.exit(1);
console.log('ShelfSense Phase 9 production smoke check passed.');
