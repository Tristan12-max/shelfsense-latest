# ShelfSense v1.0.0 Deployment Checklist

1. Run `npm run check:release` locally and require all checks to pass.
2. Publish the latest `firestore.rules` to Firebase.
3. Run `supabase/storage-policies.sql` in Supabase SQL Editor.
4. Confirm bucket ID is `shelfsense-photos` and the bucket is Public for image delivery.
5. Confirm Supabase Third-Party Auth → Firebase is enabled for `shelfsense-a2ccd`.
6. Add the final Vercel URL/custom domain to Firebase Authentication → Authorized domains.
7. Redeploy the project to Vercel. The included config builds `dist/` automatically.
8. Sign in on the production HTTPS URL with a verified Store Owner.
9. Run **Test Image Storage** → must report `Working`.
10. Run **Release Readiness** → resolve all blocking failures.
11. Test Store Owner, Manager, and Employee in separate browser profiles/devices.
12. Verify product/photo CRUD, restock, sale, void, adjustment, stock history, reports, settings, and backup export.
13. Verify a second browser/device sees the same cloud state after refresh.
14. Export a final backup and keep it securely.

The included Supabase SQL also creates a restrictive Firebase-project guard so older permissive Storage policies cannot bypass the ShelfSense Firebase token requirement.
