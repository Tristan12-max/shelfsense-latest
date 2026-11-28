# Deploy ShelfSense v1.0.0 to Vercel

## Vercel project settings

The repository includes `vercel.json`, so the intended settings are:

- Build command: `npm run build`
- Output directory: `dist`
- Framework preset: Other / static

The build script copies only the browser files required by ShelfSense into `dist/`.

## Before redeploying

- Publish the latest Firestore rules.
- Run the production Supabase Storage policy SQL.
- Confirm Supabase Firebase Third-Party Auth is enabled.
- Add the final Vercel domain to Firebase Authentication authorized domains.

## After redeploying

1. Open the exact production URL over HTTPS.
2. Sign in with a verified Store Owner account.
3. Open Settings → Data & Reliability.
4. Run **Test Image Storage** and require `Working`.
5. Run **Release Readiness** and resolve all blocking items.
6. Test the role matrix in separate browser profiles/devices.
7. Export a final Store Owner backup.

If you later attach a custom domain, add that custom domain to Firebase authorized domains as well.
