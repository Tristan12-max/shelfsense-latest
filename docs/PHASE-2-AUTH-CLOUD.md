# ShelfSense Phase 2 — Firebase Auth + Cloud Foundation

Phase 2 moves real ShelfSense accounts away from browser-local authentication and makes Firebase Authentication the authority for sign-in and passwords. Firestore now stores enough account and store information to restore a user's store on another browser/device.

## Implemented

### Authentication

- Real Store Owner accounts sign in with Firebase `signInWithEmailAndPassword`.
- Firebase's persisted auth session is restored at startup with `onAuthStateChanged` instead of trusting `ss_current_user_id`.
- Unverified Firebase accounts are blocked behind the verification modal until `emailVerified` becomes true.
- Store Owner registration creates a Firebase account, a Firestore store record, a store user profile, and a global `userDirectory/{uid}` lookup record.
- Real account passwords are no longer saved to localStorage.
- Password changes re-authenticate with Firebase and call `updatePassword`.
- The bundled sample/demo accounts remain an explicit local-only exception so the project can still be demonstrated without creating fake Firebase users.
- Existing Phase 1 Store Owners can migrate automatically when they sign in from a browser that still has their local ShelfSense profile.
- Existing Phase 1 Employee/Manager records are intentionally **not** self-migrated, because securely attaching a new Firebase UID to an old browser-only staff record cannot be trusted from the employee client. A Store Owner should remove and re-add that legacy staff account so Firebase can provision it correctly.

### Staff accounts

- A secondary Firebase Auth app provisions Employee/Manager accounts without replacing the Store Owner's signed-in Firebase session.
- New staff accounts receive Firebase verification emails.
- Staff role/status/name changes are synchronized to Firestore.
- Staff login email is intentionally read-only in the browser edit form. Changing another user's Firebase Auth email requires an Admin SDK/backend workflow.
- Removing a real staff user deletes the active store profile and leaves an inactive `userDirectory` tombstone. This blocks ShelfSense access even though the Firebase Auth credential itself still exists. Permanently deleting another user's Firebase Auth record requires a trusted backend/Admin SDK.

### Firestore data

The application now loads and syncs:

- `stores/{storeId}/meta/info` — store settings
- `stores/{storeId}/users/{uid}` — Store Owner/Manager/Employee profiles
- `stores/{storeId}/products/{productId}` — products
- `stores/{storeId}/orders/{orderId}` — sales/orders
- `stores/{storeId}/state/app` — folders and alert state
- `userDirectory/{uid}` — authenticated UID -> store/role/status lookup

localStorage remains as a local cache and for theme/UI/demo data; it is no longer the authority for real account credentials.

## Firebase rules

`firestore.rules` is included as the Phase 2 reference ruleset. It is **not deployed automatically** by this source package. Deploy/review it in the Firebase project before relying on the new multi-device account flow.

The rules are designed to:

- require a signed-in, active user-directory record for store data;
- isolate users to their own `storeId`;
- reserve store metadata and staff management for Store Owners;
- allow active store staff to read/update normal operational data;
- prevent public listing of the global user directory.

## Deliberate limitations still remaining

- Permanent deletion of another Firebase Auth user requires a trusted server/Admin SDK or Cloud Function.
- Changing another staff member's login email requires a trusted server/Admin SDK.
- The current shared `state/app` document combines categories and alert state; future hardening can split these into smaller documents with finer Firestore permissions.
- Supabase image-storage policies are external to this ZIP and still need separate production review.
- Product/order cloud writes currently use straightforward document synchronization rather than offline conflict resolution or transactions.

## Migration note

A Phase 1 Firebase Store Owner whose `userDirectory/{uid}` document does not exist yet should first sign in to Phase 2 from the same browser/profile that still contains the Phase 1 local ShelfSense user record. ShelfSense will use that local record once to create the Firebase directory link. After that, normal cross-device lookup works through Firestore.
