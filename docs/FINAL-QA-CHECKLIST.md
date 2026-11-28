# ShelfSense v1.0.0 Final QA Checklist

## Store Owner
- Sign in / sign out / refresh session
- Profile photo upload, replacement, removal
- Add/edit/delete product (delete only at zero stock)
- Product photo upload, replacement, removal
- Restock inventory
- Record and cancel sale
- Damaged / expired / shrinkage / count adjustment
- Stock Activity and reports
- Store settings and categories
- Create, edit, deactivate staff
- Backup export

## Manager
- Can use inventory, sales, forecasting, reports
- Can restock, adjust stock, record/cancel sales
- Cannot manage users or owner-only operations

## Employee
- Can use allowed inventory/sales actions
- Cannot void sales, manually adjust stock, manage users, or system settings

## Multi-device
- Quantity changes appear on second browser/device
- Sales and stock movements persist after refresh
- Role/status changes invalidate or restrict the affected session

## Production
- HTTPS
- Firebase production domain authorized
- Supabase Test Image Storage = Working
- Release Readiness = no blocking failures
- CSP/nosniff/frame/referrer/HSTS headers present
- Final Store Owner backup exported
