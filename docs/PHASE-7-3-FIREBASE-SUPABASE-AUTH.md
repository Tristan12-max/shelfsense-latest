# ShelfSense Phase 7.3 — Firebase-to-Supabase Auth Bridge

ShelfSense continues to use Firebase Authentication + Firestore for user and business data and Supabase Storage for images.

Supabase Storage now receives the signed-in Firebase ID token through `supabase-js` `accessToken`. This requires the hosted Supabase project to register the Firebase project under **Authentication > Third-Party Auth > Firebase** with project ID `shelfsense-a2ccd`.

The existing browser-safe Supabase publishable key remains in the `apikey` role while the Firebase ID token is used as the request `Authorization` credential.

For the current compatibility policies, `to public` Storage rules continue to work even before a Firebase `role: authenticated` custom claim is added. A later production security pass should add that custom claim and narrow Storage RLS to authenticated, user-scoped paths.
