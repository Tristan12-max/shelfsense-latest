# ShelfSense v1.0.0

ShelfSense is an inventory, sales, stock-audit, reporting, and demand-forecasting web application for small stores. This package is the **Phase 9 production release**.

## Production architecture

- **Firebase Authentication** — accounts, sessions, email verification
- **Cloud Firestore** — store data, products, sales, users, settings, stock movements
- **Supabase Storage** — product and profile images
- **Vercel** — production static hosting

Firebase Storage is not required. Supabase must have Firebase Third-Party Auth enabled for Firebase project `shelfsense-a2ccd`.

## Local development

Requires Node.js 18+.

```bash
npm run dev
```

Open the localhost address shown by the server. Use the local server rather than double-clicking `index.html`, especially for camera/barcode features.

## Validate

```bash
npm run check:syntax
npm run check
npm run check:release
```

## Build for Vercel

```bash
npm run build
```

The production-only static output is written to `dist/`. The included `vercel.json` uses that directory and applies production security/cache headers.

## Required production setup before launch

1. Publish the included `firestore.rules` in Firebase.
2. Run `supabase/storage-policies.sql` in the Supabase SQL Editor.
3. Keep the Supabase bucket ID exactly `shelfsense-photos`. It may remain Public for image display; uploads/deletes are protected by RLS.
4. Confirm Supabase Authentication → Third-Party Auth → Firebase is enabled for `shelfsense-a2ccd`.
5. Add your final Vercel production domain (and any custom domain) to Firebase Authentication → Settings → Authorized domains.
6. Redeploy to Vercel, sign in with a real verified Store Owner, run **Test Image Storage**, then run **Release Readiness**.

See `docs/PHASE-9-FINAL-QA-DEPLOYMENT.md`, `docs/VERCEL-DEPLOYMENT.md`, and `docs/FINAL-QA-CHECKLIST.md`.

## Security

`config.js` contains browser-side Firebase configuration and a Supabase publishable key. These are public client identifiers. Never place Firebase Admin credentials, service-account JSON, passwords, or a Supabase service-role key in this project or in Vercel static files. Authorization is enforced by Firestore Security Rules and Supabase Storage RLS policies.
