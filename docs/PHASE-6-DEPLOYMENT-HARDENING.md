> **Superseded image-storage note:** Phase 6.2 keeps Supabase Storage for pictures. Firebase Storage migration steps in this document no longer apply. See `PHASE-6-2-SUPABASE-IMAGES.md`.

# ShelfSense Phase 6 — Deployment & Security Hardening

Phase 6 prepares the existing ShelfSense application for real hosted use. It does not redesign the interface or replace the Phase 3–5 inventory model. The work focuses on authentication boundaries, cloud consistency, image security, runtime recovery, and deployable Firebase configuration.

## What changed

### Firebase session and multi-device handling

- Firebase Auth remains the authority for non-demo accounts.
- A persistent auth observer now reacts to external sign-out/session changes after startup.
- Active cloud sessions refresh in the background while the app is visible and after reconnect/focus events.
- Role, status, and store assignment are re-read from `userDirectory`; an inactive user is signed out instead of continuing from stale local state.
- The connection indicator can be clicked to request a secure cloud refresh.
- Startup now has a blocking loading/error state instead of briefly exposing stale UI while authentication is unresolved.

### Cloud data is authoritative

For authenticated stores, an empty Firestore collection now means empty. ShelfSense no longer treats old localStorage data as a reason to repopulate an empty cloud collection. This prevents deleted cloud products, orders, or state from being resurrected by a stale browser cache.

localStorage remains a cache/UI preference layer and continues to back the bundled demo mode.

### Safer account bootstrap

New Store Owner IDs use the deterministic form:

`store-<firebase uid>`

The Firestore rules only allow a new owner to bootstrap the store bound to their own Firebase UID. Browser-local profiles are no longer automatically attached to arbitrary authenticated Firebase users when `userDirectory` is missing.

### Firebase Storage replaces anonymous image writes

New product and Store Owner profile photos are uploaded to authenticated Firebase Storage. `storage.rules` checks the caller against Firestore `userDirectory` and limits uploads to JPEG, PNG, or WebP images up to 5 MB.

New image uploads use versioned object paths. ShelfSense updates Firestore first and deletes the previous object only after the metadata save succeeds. If the metadata write fails, the new object is removed as a best-effort rollback. This avoids broken image references during partial failures.

Legacy Supabase-hosted image keys remain readable during migration, but the browser no longer contains a Supabase anon key and no longer performs Supabase writes/deletes.

The Store Owner can use **Settings → Data & Reliability → Migrate Legacy Images**. ShelfSense copies legacy public images into Firebase Storage and updates the relevant records. The old Supabase object is intentionally not deleted by the browser. After all legacy-image warnings disappear, the old public bucket can be archived/locked/deleted separately.

### Stricter Firestore rules

The Phase 6 rules add stronger checks for:

- UID-bound Store Owner bootstrap.
- Store Owner-only staff directory provisioning.
- Allowed staff roles/status values.
- Store-user identity/store preservation.
- Product opening-stock audit movements.
- Quantity changes tied to an append-only stock movement in the same transaction.
- Zero-stock requirement before product deletion.
- Completed sale creation identity and limited cancellation fields.
- Employee store-state updates limited to alert-review fields.
- Owner/Admin system settings boundaries.

### Production runtime and hosting

- `server.mjs` sends basic security headers and cache-control suitable for local/Node deployment.
- `firebase.json` provides Firebase Hosting configuration, route fallback, cache behavior, and security headers.
- `config.js` contains only browser-safe Firebase web configuration plus the temporary legacy Supabase public URL.
- `.env.example` documents that private service-account credentials, service-role keys, passwords, and similar secrets must never be shipped to the browser.

## Required deployment actions

Phase 6 changes both Firestore and Firebase Storage security policy. Before testing new image uploads against the real project:

1. Publish the new `firestore.rules` in **Firebase Console → Firestore Database → Rules**.
2. Publish `storage.rules` in **Firebase Console → Storage → Rules**.
3. Test with a real Store Owner account, then a Manager/Employee account.
4. Test product creation with opening stock, restock, sale, adjustment, cancellation, product image upload, and Store Owner avatar upload.
5. Test in a second browser/device and confirm status/role changes are picked up after refresh/focus.

The Phase 5 Firestore rules that were previously deployed are not the final Phase 6 rules; publish the Phase 6 file before production use.

## Firebase Hosting

If Firebase CLI is installed and authenticated, the included configuration can be used with the correct project selected. Review `.firebaserc.example`, then deploy the rules/hosting from your own trusted development machine. Do not put Admin SDK/service-account credentials in this source tree.

## Legacy Supabase cleanup

Do not remove the `legacySupabase.url` block until all stores show no legacy-image warning in Data Health and the images have been visually checked. Once migration is complete, the legacy public bucket should no longer be needed by ShelfSense.


## Phase 6.1 profile-photo reliability fix

The Phase 6.1 patch hardens the profile-photo path discovered during live testing:

- New authenticated profile photos now upload to `profiles/<firebase uid>/...` instead of a store-scoped profile path.
- The UID-owned path is authorized directly by Firebase Authentication, so a user's own avatar does not depend on a cross-service Firestore role lookup.
- The original `stores/<storeId>/profiles/<uid>/...` rule remains read/write-compatible for first-Phase-6 avatars.
- Demo Store Owner profile photos are stored locally as optimized data URLs so demo mode no longer attempts an impossible cloud upload.
- Manager/other roles with `manage_own_account` may update their own profile photo; the file path can only use their own authenticated UID.
- Firebase Storage permission/network/setup failures now show a specific profile-photo error instead of the generic profile-save message.

For real Firebase accounts, **the latest `storage.rules` still must be published** in Firebase Console → Storage → Rules. This patch cannot bypass server-side Storage policy from browser code.
