# Phase 7.4 — Supabase bucket ID fix

ShelfSense now reads the Supabase Storage bucket ID from `config.js` instead of hard-coding it.

Configured bucket: `shelfsense-photos`

This matches the live Supabase project. Bucket IDs are exact/case-sensitive, so the previous `SHELFSENSE-PHOTOS` value caused `NoSuchBucket`.

Firebase Auth + Firestore remain unchanged. Supabase Storage remains the image backend and uses Firebase third-party auth.
