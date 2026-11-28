# Phase 6.2 — Supabase Images

ShelfSense uses **Firebase Authentication + Firestore** for accounts and business data, while **Supabase Storage** remains the image backend for product photos and profile pictures.

## Image backend

- Bucket: `shelfsense-photos`
- Existing Supabase object keys remain readable.
- New product photos stay under the legacy-compatible `product-images/<storeId>/<productId>/...` family.
- New profile photos stay in the legacy-compatible `user_<firebaseUid>_avatar_...` naming family.
- New objects use versioned names so replacing a picture does not overwrite the previous object before Firestore saves the new reference.
- New uploads use `upsert: false`. This means a normal new-image upload requires only an INSERT Storage policy rather than SELECT + UPDATE permissions required by upsert.
- Old objects are deleted only after the corresponding Firestore update succeeds. A failed cleanup leaves an orphaned image instead of breaking a valid product/profile record.
- Demo profile photos may remain browser-local.

## Built-in image-storage test

Store Owner/Admin can open **Settings → Data & Reliability → Test Image Storage**.

The test:

1. uploads a tiny PNG to the same Supabase bucket,
2. verifies that its public URL is readable,
3. attempts to delete the test object.

Possible results include:

- **Working** — upload, public read, and cleanup are available.
- **Upload works** — upload/read succeeded but DELETE is blocked; normal image uploads work, but replaced images may leave orphaned objects.
- **Needs attention** — ShelfSense will display the Supabase-related error message.

## Bucket requirements for the current compatibility mode

The current ShelfSense image renderer uses Supabase `getPublicUrl()`, so `shelfsense-photos` must be a **public bucket** unless the app is later changed to signed/private URLs.

Storage RLS must allow the operations you expect from the browser:

- INSERT for new images.
- DELETE if ShelfSense should clean up replaced/deleted images.
- UPDATE is not required for new versioned uploads in Phase 6.2.

The Supabase publishable key is safe to expose in browser code, but it is not authorization by itself. Never place a service-role key in `config.js`.

## Optional stronger Firebase → Supabase authentication

`config.js` now includes:

```js
useFirebaseAuth: false
```

Leave this `false` for the existing compatibility setup.

For a stronger production setup, Supabase supports Firebase Authentication as a Third-Party Auth provider. After that integration and its required Firebase claims/policies are configured, set `useFirebaseAuth: true`. ShelfSense will then pass the signed-in Firebase user's ID token to the Supabase client for Storage requests.

Do **not** enable this flag before the Supabase/Firebase integration and matching Storage policies are ready, or image uploads may stop working.

## Phase 6.2 reliability changes

- Product deletion now removes the Firestore product first, then treats Supabase image deletion as cleanup. A Storage cleanup error can no longer restore a product whose image was already deleted.
- Product and profile upload errors now explain common Supabase causes such as RLS/permission denial, missing bucket, duplicate object, network failure, and size rejection.
- Firebase Storage is not required by this build.
