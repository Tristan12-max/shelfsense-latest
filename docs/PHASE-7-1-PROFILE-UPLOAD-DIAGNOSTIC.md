# ShelfSense Phase 7.1 — Profile Upload Diagnostic Fix

This patch fixes a misleading profile-photo error path in the Phase 7 release candidate.

## Changes
- Separates Supabase upload errors from later Firestore profile-save errors.
- Shows the actual backend/stage that failed instead of always blaming Supabase when a pending photo exists.
- Adds file extensions to new Supabase profile and product image object names.
- Keeps rollback behavior if a later Firestore save fails after an image upload.

## Architecture
- Firebase Auth: authentication
- Firestore: application/store data
- Supabase Storage: product and profile images

