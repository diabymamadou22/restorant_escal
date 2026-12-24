# Security Specification — Table & Feu

## 1. Data Invariants
1. **Default Deny**: No collection or document is readable or writable unless explicitly matched.
2. **Verified Identity**: All authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Bootstrapped Admin**: `diabymamadou3344@gmail.com` (verified) and UIDs present in `/admins/{uid}` have full admin privileges.
4. **No Self-Assigned Roles**: Non-admin staff cannot create or escalate their own `role` in `/staff/{staffId}` or write to `/admins/{uid}`.
5. **PII Isolation**: Raw email/phone fields are stored exclusively in `/staff/{staffId}/private/info` and `/loyaltyCustomers/{customerId}/private/contact`, readable only by the owner or an admin/manager.
6. **Immutable Invoices & Timestamps**: Invoices cannot be updated or deleted by non-admins. `createdAt` and `createdBy` / `issuedBy` are immutable and validated against `request.time` and `request.auth.uid`.
7. **Terminal State Locking**: Orders with `status == 'paid'` or `status == 'cancelled'` cannot be modified by non-admins.
8. **Strict Key & Size Bounds**: Every document uses `hasAll`/`hasOnly` on create, `affectedKeys().hasOnly(...)` on update, `isValidId()` on document IDs, and `.size()` limits on every string and array.
9. **Array Bounding**: Order `items` arrays are capped at `<= 30` elements and verified non-empty with valid map structure on index 0.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Self-Role Escalation**: Non-admin updates `/staff/{ownUid}` with `{ role: "admin" }`.
2. **Admin Doc Forgery**: Non-admin creates `/admins/{ownUid}` with `{ active: true }`.
3. **Shadow Field Injection**: Authenticated user creates `/menuItems/burger1` with extra ghost field `{ isFeaturedHack: true }`.
4. **Unverified Admin Email Spoof**: Request with `token.email == "diabymamadou3344@gmail.com"` and `email_verified == false` attempts to delete `/orders/ord1`.
5. **PII Cross-Read**: Waiter attempts `get` on `/staff/otherUid/private/info`.
6. **Order Owner Spoofing**: User creates `/orders/ord1` with `createdBy: "someone-else"`.
7. **Timestamp Forgery**: User creates `/orders/ord1` with client-supplied `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. **Oversized ID Poisoning**: User creates `/menuItems/` with a 200-char ID containing invalid characters (`!@#$`).
9. **Terminal Order Mutation**: Waiter updates an order already in `status: "paid"` back to `status: "new"`.
10. **Invoice Tampering**: Non-admin attempts to update `total` on `/invoices/inv1`.
11. **Unbounded Array Bomb**: User creates `/orders/ord1` with 500 items in `items`.
12. **Unauthenticated Write**: Anonymous client attempts to write to `/settings/main`.
