/**
 * Security Rules Test Spec — Dirty Dozen Payloads
 * Intended for execution against the Firebase Emulator Suite (`@firebase/rules-unit-testing`).
 */
export const dirtyDozenCases = [
  { id: 1, name: 'Self-role escalation on /staff/{uid}', path: '/staff/waiter1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Non-admin creating /admins/{uid}', path: '/admins/waiter1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Shadow field injection on /menuItems', path: '/menuItems/burger1', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified admin email spoof', path: '/orders/ord1', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Cross-user PII read on /staff/{other}/private/info', path: '/staff/other/private/info', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Order createdBy spoofing', path: '/orders/ord1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Client-forged createdAt timestamp', path: '/orders/ord1', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Oversized/invalid document ID poisoning', path: '/menuItems/bad!id', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Mutating terminal paid order as waiter', path: '/orders/paid1', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Non-admin tampering with finalized invoice', path: '/invoices/inv1', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Unbounded order items array (>30)', path: '/orders/bomb1', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unauthenticated write to /settings/main', path: '/settings/main', expected: 'PERMISSION_DENIED' },
] as const;
