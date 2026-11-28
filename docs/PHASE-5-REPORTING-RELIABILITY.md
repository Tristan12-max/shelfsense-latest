# ShelfSense Phase 5 — Reporting, Backup & Reliability

Phase 5 strengthens reporting, store-setting persistence, export safety, backup visibility, and operational data checks without changing ShelfSense's core inventory/sales architecture.

## Date-aware reporting

The Reports page now includes a report period selector with:

- Last 7 days
- Last 30 days
- Last 90 days
- This year
- All time

The selected period applies to Sales and Stock Activity reports. Inventory, Expiry, and Forecast reports remain current-snapshot/forecast views.

Four report summary cards were added:

- Inventory cost value
- Inventory retail value
- Revenue in the selected period
- Gross profit in the selected period

Inventory exports now include unit cost, selling price, total cost value, and total retail value. Sales exports include the user who recorded the transaction.

## Safer CSV and printable/PDF exports

CSV downloads now:

- include UTF-8 BOM for spreadsheet compatibility;
- use CRLF rows;
- include store, location, period, and generated-at metadata;
- use store/date-based filenames; and
- protect cells beginning with spreadsheet-formula prefixes (`=`, `+`, `-`, `@`) by exporting them as literal text.

Printable/PDF reports now HTML-escape report data and metadata before writing to the print window. ShelfSense also detects a blocked popup and displays a useful message rather than failing silently.

## Store Owner backup snapshot

Settings now includes **Export Backup** for the Store Owner. The export is a JSON snapshot containing:

- store metadata/settings;
- products;
- sales/orders;
- append-only stock movements;
- inventory folders;
- alert review/read state; and
- sanitized store user records.

No authentication password, Firebase token, Supabase token, or browser session credential is included.

The exported file includes a SHA-256 checksum when the browser supports Web Crypto. The checksum is calculated from the canonical JSON payload and can be used later to detect accidental modification/corruption.

Phase 5 intentionally provides **export only**, not client-side restore. Restoring a full store safely would need to respect append-only stock history, account ownership, and Firestore transactional/security constraints; that should be implemented as a controlled migration/admin workflow rather than a direct browser overwrite.

## Data & Reliability panel

Authorized system-settings roles can see a Data & Reliability panel showing:

- current health status;
- number of actionable health findings;
- product count;
- sale count;
- last successful cloud refresh; and
- concise data-integrity/operational findings.

Checks include:

- duplicate product/order/movement IDs;
- negative stock;
- inconsistent movement arithmetic;
- product `lastMovementId` references that point to missing movements;
- duplicate barcodes;
- expired products that still have stock; and
- products without an optional barcode.

Store Owner/Admin users can manually request a cloud refresh from this panel. Demo mode clearly explains that its data is local-only.

## Store settings persistence fixes

The following Settings values are now stored as part of store metadata and loaded per store/device:

- low-stock notifications;
- expiry alert window; and
- default forecasting method (existing behavior retained).

Disabling low-stock notifications now actually suppresses low-stock alerts. The expiry alert window now follows the saved store setting after cloud/session reload.

The included Firestore rules add a `canManageSettings()` check so Store Owner and Admin roles match the application's existing `system_settings` permission. Store metadata deletion remains Store Owner-only.

## Validation

Phase 5 source validation includes:

- JavaScript syntax check;
- duplicate HTML-ID check;
- JavaScript-to-static-HTML selector check;
- report/backup/reliability feature presence checks;
- role-boundary checks;
- Firestore settings-rule checks; and
- local Node server/static asset checks.

## Deployment note

`firestore.rules` in the ZIP is source/reference configuration and is not deployed automatically. Deploy the updated rules to the actual Firebase project before testing Admin store-setting updates.

Live end-to-end verification should include Store Owner/Admin settings changes on one browser followed by a cloud refresh/login on another browser.
