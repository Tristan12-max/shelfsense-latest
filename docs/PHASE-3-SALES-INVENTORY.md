# ShelfSense Phase 3 — Sales & Transactional Inventory

Phase 3 turns the previously orphaned Orders screen and developer-only sale helper into a normal store workflow. Sales and restocking now update inventory through explicit operations, with a stock-movement ledger for traceability.

## Implemented

### Sales page

- Added **Sales** to the main navigation and `#/sales` routing.
- Added role permission `sales` and operation permissions `record_sale` / `void_sale`.
- Store Owner, Admin, Manager, and Employee can view Sales and record completed sales.
- Store Owner, Admin, and Manager can cancel/void a completed sale; Employee cannot.
- Added sales summary cards for completed transactions, units sold, and revenue.
- Search, status tabs, date-from/date-to filtering, and clear filters are functional.
- Sale details show line items plus related inventory-movement records when available.

### Recording sales

- Added a **Record Sale** modal with multiple line items.
- Product availability and requested quantities are validated before committing.
- Duplicate product lines are merged before inventory is changed.
- Expired products cannot be recorded as sold after their expiration date.
- Sale totals use integer-cent calculations to avoid normal floating-point currency drift.
- Completed sales automatically deduct stock and immediately refresh Dashboard, Inventory, Alerts, Forecast, Reports, and Sales.
- The existing `window.ShelfSenseData.recordCompletedSale()` helper now routes through the same transaction workflow instead of bypassing it.

### Transactional cloud inventory

When a real Firebase-backed store is active, a completed sale uses a Firestore transaction to:

1. read the current product quantities from Firestore;
2. reject the transaction if stock is no longer sufficient;
3. deduct all sold quantities;
4. create the sale/order document; and
5. append stock-movement audit records.

This prevents two devices from blindly overwriting the same quantity during a normal sale.

The generic Phase 2 `save()` flow no longer re-uploads the entire product/order collection after unrelated UI changes. Product metadata, sales, restocks, and store state now use narrower writes so an alert/profile save cannot overwrite newer stock from another device.

### Restocking

- Added a **Restock** action to each inventory product row for roles with `update_stock`.
- Restocking records quantity, date, user, optional note/reference, quantity-before, and quantity-after.
- Firebase-backed restocks use a Firestore transaction.
- Product quantity is read-only while editing an existing product. Initial quantity is still entered when adding a new product; later stock increases go through Restock so they are auditable.

### Cancelling completed sales

Cancelling a completed sale:

- is restricted to management roles in both the UI permission model and the reference Firestore rules;
- restores every sold quantity to inventory;
- marks the sale `cancelled` rather than deleting history; and
- creates `sale_void` stock-movement records.

### Stock movement ledger

Phase 3 introduces:

`stores/{storeId}/stockMovements/{movementId}`

Movement records are cached locally and loaded with store data. The included Firestore reference rules treat cloud movement records as append-only: active store users may read/create them, but clients cannot update/delete them afterward.

### Reports

The Sales Report now includes:

- Sale ID
- Products
- Units
- Revenue
- Cost
- Profit
- Status
- Date

Dashboard and forecasting continue to consume only completed sales, so cancelled transactions are excluded automatically.

## Firestore rules

`firestore.rules` was updated for Phase 3. The source package cannot deploy rules automatically; deploy/review them in the Firebase project before production testing.

Important Phase 3 rule behavior:

- active staff can create sales and stock-movement records;
- active staff can update product quantities for sale/restock operations;
- only Store Owner / Manager / Admin can update an existing sale (used for cancellation);
- stock-movement records cannot be edited or deleted by clients.

## Deliberate limitations for a later phase

- Sales currently represent completed transactions; there is not yet a full POS checkout/payment-method workflow.
- Pending-order fulfillment is still legacy/demo data rather than a complete order-lifecycle feature.
- Restock handles stock increases. A dedicated damaged/expired/manual-negative adjustment workflow should be added separately instead of abusing sale records.
- Cloud Functions/Admin SDK are still needed for server-trusted administrative operations such as permanently deleting another Firebase Auth user.
- The reference Firestore rules protect store membership/roles, but production rules and Supabase image-storage policies still require deployment/testing against the real backend.
