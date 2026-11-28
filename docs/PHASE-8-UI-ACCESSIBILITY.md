# Phase 8 — UI, Accessibility, and Responsive Polish

Phase 8 keeps the Phase 7.4 Firebase + Firestore + Supabase architecture unchanged and focuses on visual consistency and usability.

## Profile photo cleanup

- All sidebar, profile-popover, and Edit Profile avatars clip images inside circular frames.
- Avatar images use `object-fit: cover`, centered cropping, inherited border radius, and consistent rings/shadows.
- The large profile avatar is slightly larger and more visually balanced.
- The profile popover has bounded height and internal scrolling on short screens.

## Accessibility

- Added a keyboard-visible **Skip to main content** link.
- Main navigation now exposes `aria-current="page"` for the active route.
- Mobile navigation exposes and updates `aria-expanded`.
- Toast notifications are announced using `role="status"`, `aria-live="polite"`, and `aria-atomic="true"`.
- Added consistent `:focus-visible` treatment across controls and stronger form-field focus styling.
- Escape now also closes the mobile navigation drawer.
- Coarse-pointer devices get larger close/action targets.

## Responsive polish

- Profile popover behaves like a predictable inset sheet on tablet/mobile sizes.
- Modal padding and maximum heights are tightened for smaller screens.
- Toasts become full-width inset notifications on narrow phones.
- Scrollable tables and dialogs use contained overscroll behavior.
- High-contrast user preferences receive stronger component borders.

No database schema, Firebase Auth, Firestore rules, or Supabase bucket changes are required for this phase.
