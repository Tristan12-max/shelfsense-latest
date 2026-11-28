# ShelfSense Phase 9 — Final QA & Production Deployment

Phase 9 promotes ShelfSense from release candidate to **v1.0.0** and prepares the static client for Vercel production hosting.

## Production architecture

- Firebase Authentication: account identity and email verification
- Cloud Firestore: store, users, products, orders, stock movements, settings, alerts
- Supabase Storage: public image delivery with Firebase-token-protected uploads/deletes
- Vercel: static web hosting/CDN

## Phase 9 changes

- Final version: `1.0.0`
- Vercel production build (`npm run build` → `dist/`)
- Vercel security/cache headers in `vercel.json`
- Deploy output excludes tests, rules, docs, legacy source, and local server files
- New Supabase image paths are owned by the Firebase uploader UID
- Production Supabase Storage RLS migration included at `supabase/storage-policies.sql`
- Legacy image URLs stay readable; own legacy images can be cleaned up when replaced
- Release Readiness verifies Firebase token issuer/audience/subject and production host state
- Final production QA script added

## Required production actions

1. Publish this release's `firestore.rules` in Firebase.
2. Run `supabase/storage-policies.sql` in Supabase SQL Editor.
3. Keep `shelfsense-photos` public for display URLs, while writes remain RLS-protected.
4. Confirm Firebase is enabled under Supabase Authentication → Third-Party Auth.
5. Add the Vercel production domain to Firebase Authentication → Settings → Authorized domains.
6. Deploy using the included Vercel configuration.
7. Run Release Readiness on the deployed URL and complete the final QA matrix.

Do not deploy a Supabase service-role key, Firebase Admin key, or service-account file to the browser or Vercel static output.

The included Supabase SQL also creates a restrictive Firebase-project guard so older permissive Storage policies cannot bypass the ShelfSense Firebase token requirement.
