# Phase 7 — Release Candidate

Phase 7 turns the Phase 6.2 Supabase-image build into a release candidate without changing the core business model. Firebase Auth + Firestore remain the account/business-data backend and Supabase Storage remains the image backend.

## Release Readiness

Store Owner/Admin can open **Settings → Release Readiness** and run a non-destructive preflight. It checks:

- secure hosting context (HTTPS or localhost for development),
- browser network state,
- Firebase/Supabase runtime configuration,
- real Firebase user/session match,
- verified email,
- Firestore user-directory access and active store binding,
- Firestore store metadata access,
- current ShelfSense data-health findings,
- the result of the explicit Supabase image-storage diagnostic,
- presence of production security headers.

A failed check blocks release readiness. Warnings allow continued testing but should be reviewed before launch. The preflight never creates products, sales, users, or stock movements.

## Production response hardening

Both the local Node server and Firebase Hosting configuration now provide a Content-Security-Policy compatible with the current Firebase, Supabase, Bootstrap, Leaflet, OpenStreetMap and ZXing integrations. JavaScript/CSS are revalidated instead of being held for an hour, reducing stale-code mismatches after deployment. Static logo assets retain a short production cache.

## Unsaved image protection

If a newly selected profile/product image has not yet been saved, browser navigation/reload receives the standard unsaved-changes warning.

## Version

The application exposes `window.ShelfSenseBuild` with release version `1.0.0-rc.1` and Phase 7 identification for support/testing.
