# Phase 7.2 — Supabase Storage Compatibility

Fixes profile/product image uploads for Supabase projects using the new `sb_publishable_*` browser key.

## Root cause
Supabase publishable keys are opaque API keys, not JWTs. Unauthenticated Storage requests that copied the publishable key into the Authorization Bearer header could be rejected by Storage as `Invalid Compact JWS`.

## Fix
- When `useFirebaseAuth` is false and the configured key is `sb_publishable_*`, ShelfSense uses the Storage REST API directly.
- The publishable key is sent only in the `apikey` header.
- No Authorization header is added.
- Public image URLs are built directly.
- Delete requests use the same API-key-only approach.
- Firebase third-party-auth mode still uses the Supabase client with the Firebase JWT.
