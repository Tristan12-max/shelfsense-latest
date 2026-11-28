# ShelfSense Phase 4 — Inventory Adjustments & Operational Hardening

Phase 4 adds controlled inventory write-offs/corrections, a visible stock audit trail, and stronger safeguards around concurrent cloud quantity changes.

## Inventory adjustments

A new **Adjust Inventory** action is available from Inventory for Store Owner, Admin, and Manager roles. Employees do not receive the `adjust_stock` permission.

Supported adjustment reasons:

- Damaged stock — removes a specified quantity.
- Expired stock — removes a specified quantity.
- Lost / shrinkage — removes a specified quantity.
- Physical count correction — replaces the recorded quantity with the actual counted quantity and records the resulting positive or negative delta.

Every manual adjustment requires:

- adjustment type;
- date;
- quantity or physical count; and
- a written reason of at least four characters.

An optional incident/count/disposal reference can also be stored. Manual reductions cannot make stock negative.

## Stock Activity audit viewer

Inventory now includes **Stock Activity** plus a per-product history action. The viewer can filter by:

- product;
- movement type;
- date range; and
- text across product, operator, activity, reason, reference, or sale ID.

It shows movement count, units added, units removed, last activity, before/after quantities, actor name/role, and the reason/reference. Sales, restocks, opening stock for newly added products, cancelled-sale restorations, and manual adjustments appear in the same audit trail.

A **Stock Activity Report** was also added to Reports for viewing/export through the existing report system.

## Alert actions

Operational alerts now connect to the inventory workflow:

- expired products with remaining stock can be opened directly as an `Expired stock` write-off by a management role;
- low/out-of-stock alerts can open Restock for users with the existing `update_stock` permission.

This avoids silently editing quantities just to clear an alert. Newly added products with a non-zero starting quantity also create an `Opening stock` movement. Products with remaining stock cannot be deleted; the Store Owner must first adjust them to zero with an audited reason.

## Cloud concurrency and recovery

Real Firebase-backed stores continue to use Firestore transactions for sales, restocks, sale cancellation, and now manual adjustments.

When an inventory operation fails because another device changed the relevant data, ShelfSense refreshes the store data from Firestore before showing the user a retry message. Network/permission failures are surfaced separately. Validation errors such as an invalid quantity do not incorrectly mark the cloud connection as unhealthy.

A small top-bar connection indicator shows:

- Online
- Offline
- Cloud issue
- Demo mode

For real stores, offline stock-changing operations are rejected rather than being applied locally without a cloud audit trail.

## Stronger Firestore quantity-write contract

Phase 4 tightens the included reference `firestore.rules`.

Every update that changes an existing product's `quantity` must include a `lastMovementId` that points to a matching stock-movement document created in the same atomic transaction. The rules use `getAfter()` to inspect the related movement after the transaction completes but before commit, and verify that:

- the movement belongs to the same product;
- the movement was created by the authenticated user;
- movement `quantityBefore` equals the product's old quantity;
- movement `quantityAfter` equals the product's new quantity; and
- the movement delta exactly matches the quantity change.

Movement records remain append-only.

Additional rule checks enforce:

- Sale movements must reduce quantity and be linked to a completed sale written in the same atomic operation.
- Restock and opening-stock movements must increase quantity.
- Sale-cancellation movements must increase quantity, be performed by Store Owner/Manager/Admin, and be linked to the cancelled sale.
- Manual adjustment movements require Store Owner/Manager/Admin, an allowed adjustment reason code, a non-zero delta, and a written reason.

These rules make accidental or modified-client quantity changes without a corresponding audit record substantially harder.

## Role behavior

- **Store Owner / Admin / Manager:** sales, restocks, sale cancellation, manual inventory adjustments, stock history.
- **Employee:** sales, restocks, stock history; no manual damaged/expired/shrinkage/count adjustment and no completed-sale cancellation.

The existing broader role model is otherwise unchanged.

## Validation performed in the source package

- JavaScript syntax check.
- Static HTML/JavaScript selector coverage.
- Duplicate HTML ID check.
- Phase 4 permission-boundary smoke checks.
- Presence checks for the Firestore movement-binding rule contract.
- Local Node server route/static-asset checks.

## Deployment note

The included `firestore.rules` file is reference source. It is **not automatically deployed** by this package. Deploy and test it against the actual Firebase project before multi-user production use. Existing deployed Phase 3 rules will not enforce the new movement-binding contract until replaced.

Live Firebase/Supabase behavior still needs end-to-end testing using the actual project credentials/rules/storage policies, including Owner → Manager/Employee → two-browser concurrent inventory scenarios.
