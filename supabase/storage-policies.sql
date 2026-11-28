-- ShelfSense v1.0.0 production Storage policies
-- Backend split:
--   Firebase Auth + Firestore = identity and application data
--   Supabase Storage = public product/profile images
--
-- Prerequisite:
-- Supabase > Authentication > Third-Party Auth > Firebase must be enabled
-- for Firebase project: shelfsense-a2ccd
--
-- The bucket may remain PUBLIC so image URLs can render without signed URLs.
-- These policies protect INSERT/DELETE/metadata operations with the Firebase JWT.

-- Remove the temporary broad policies used while diagnosing Storage uploads.
drop policy if exists "ShelfSense image uploads" on storage.objects;
drop policy if exists "ShelfSense image metadata" on storage.objects;
drop policy if exists "ShelfSense image deletes" on storage.objects;
drop policy if exists "ShelfSense bucket uploads" on storage.objects;
drop policy if exists "ShelfSense bucket reads" on storage.objects;
drop policy if exists "ShelfSense bucket deletes" on storage.objects;
drop policy if exists "ShelfSense Firebase image uploads" on storage.objects;
drop policy if exists "ShelfSense Firebase image metadata" on storage.objects;
drop policy if exists "ShelfSense Firebase image deletes" on storage.objects;
drop policy if exists "ShelfSense Firebase project guard" on storage.objects;

-- Defense-in-depth guard: even if an older permissive policy still exists,
-- operations on the ShelfSense bucket must carry a JWT from this Firebase project.
create policy "ShelfSense Firebase project guard"
on storage.objects
as restrictive
for all
to public
using (
  bucket_id <> 'shelfsense-photos'
  or (
    auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'
    and auth.jwt()->>'aud' = 'shelfsense-a2ccd'
    and coalesce(auth.jwt()->>'sub', '') <> ''
  )
)
with check (
  bucket_id <> 'shelfsense-photos'
  or (
    auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'
    and auth.jwt()->>'aud' = 'shelfsense-a2ccd'
    and coalesce(auth.jwt()->>'sub', '') <> ''
  )
);

-- Supabase Third-Party Auth verifies the Firebase JWT before it reaches RLS.
-- Firebase tokens do not necessarily contain Supabase's `role` custom claim,
-- so these policies intentionally target PUBLIC but require exact issuer,
-- audience, and subject claims from this ShelfSense Firebase project.
create policy "ShelfSense Firebase image uploads"
on storage.objects
for insert
to public
with check (
  bucket_id = 'shelfsense-photos'
  and auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'
  and auth.jwt()->>'aud' = 'shelfsense-a2ccd'
  and coalesce(auth.jwt()->>'sub', '') <> ''
  and (
    (
      (storage.foldername(name))[1] = 'profile-images'
      and (storage.foldername(name))[2] = auth.jwt()->>'sub'
    )
    or
    (
      (storage.foldername(name))[1] = 'product-images'
      and (storage.foldername(name))[2] = 'users'
      and (storage.foldername(name))[3] = auth.jwt()->>'sub'
    )
  )
);

-- Metadata access used by the Supabase client. Public object URLs are still
-- served by the public bucket independently of this policy.
create policy "ShelfSense Firebase image metadata"
on storage.objects
for select
to public
using (
  bucket_id = 'shelfsense-photos'
  and auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'
  and auth.jwt()->>'aud' = 'shelfsense-a2ccd'
  and coalesce(auth.jwt()->>'sub', '') <> ''
);

create policy "ShelfSense Firebase image deletes"
on storage.objects
for delete
to public
using (
  bucket_id = 'shelfsense-photos'
  and auth.jwt()->>'iss' = 'https://securetoken.google.com/shelfsense-a2ccd'
  and auth.jwt()->>'aud' = 'shelfsense-a2ccd'
  and coalesce(auth.jwt()->>'sub', '') <> ''
  and (
    -- Phase 9 profile images: only the Firebase user that owns the folder.
    (
      (storage.foldername(name))[1] = 'profile-images'
      and (storage.foldername(name))[2] = auth.jwt()->>'sub'
    )
    or
    -- Phase 9 product images: uploader-owned folder, then store/product path.
    (
      (storage.foldername(name))[1] = 'product-images'
      and (storage.foldername(name))[2] = 'users'
      and (storage.foldername(name))[3] = auth.jwt()->>'sub'
    )
    or
    -- Legacy profile images from Phases 6-8. Only their original UID can remove them.
    name like ('user_' || (auth.jwt()->>'sub') || '_avatar_%')
    or
    -- Legacy owner product paths. Only the owner UID embedded in store-<uid> can clean them up.
    name like ('product-images/store-' || (auth.jwt()->>'sub') || '/%')
  )
);

-- Review the policies left on storage.objects after this migration. The
-- restrictive project guard protects shelfsense-photos even if another
-- permissive policy remains, but old unused policies can still be removed.
select policyname, permissive, roles, cmd
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
order by policyname;
