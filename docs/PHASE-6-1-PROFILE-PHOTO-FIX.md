> **Superseded:** Phase 6.2 restores Supabase Storage for profile and product pictures. Firebase Storage rules are no longer required for image uploads.

# ShelfSense Phase 6.1 — Profile Photo Fix

This patch was created after live Phase 6 testing exposed a profile-picture upload failure.

## Fixes

- Real authenticated profile photos use `profiles/<firebase uid>/avatar-...`.
- Firebase Storage rules permit only the authenticated UID to read/write/delete that UID's avatar.
- First-Phase-6 store-scoped avatar paths remain supported for backward compatibility.
- Demo mode stores its optimized avatar locally and no longer attempts Firebase Storage.
- Profile-photo upload errors now explain Storage permission, bucket, quota, retry, and offline failures.
- The profile editor uses the existing `manage_own_account` permission instead of hard-coding Store Owner-only photo editing.

## Deployment

Publish the `storage.rules` from this package before testing a real Firebase profile upload. Product-image rules still validate active store membership against Firestore. If Firebase asks to enable cross-service access for Storage Rules to read Firestore, approve that connection for the project.
