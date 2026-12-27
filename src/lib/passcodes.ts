import type { AccessRole, CashierAccount } from '../types';
import { tenantStorageKey } from './tenant';

export const PASSCODE_LENGTH = 5;
const PASSCODE_SALT = 'table-et-feu:';
const STORAGE_KEY = 'tf_role_passcode_hashes_v1';
const CASHIERS_STORAGE_KEY = 'tf_cashiers_v1';

// Pure-JS SHA-256 so verification works on HTTPS, localhost, offline PWA, and LAN HTTP tablets
export function sha256Hex(ascii: string): string {
  const rightRotate = (value: number, amount: number) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isComposite: Record<number, boolean> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = true;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export function hashPasscode(pin: string): string {
  return sha256Hex(`${PASSCODE_SALT}${pin}`);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Existing owner admin hash preserved intact for legacy root restaurant only
const DEFAULT_ADMIN_HASH = '1b3cd4d413addac49d0a83064791fda950f3f0a65d71f29cf07acaf6d7827a9f';
export const DEFAULT_CASHIER_PIN = '11223';

interface StoredHashes {
  admin?: string;
  cashier?: string;
}

function getHashesKey(tenantId?: string | null): string {
  return tenantStorageKey(STORAGE_KEY, tenantId);
}

function getCashiersKey(tenantId?: string | null): string {
  return tenantStorageKey(CASHIERS_STORAGE_KEY, tenantId);
}

function loadStoredHashes(tenantId?: string | null): StoredHashes {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(getHashesKey(tenantId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredHashes;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function isValidCashierEntry(val: unknown): val is CashierAccount {
  if (!val || typeof val !== 'object') return false;
  const c = val as Partial<CashierAccount>;
  return (
    typeof c.id === 'string' &&
    c.id.trim().length > 0 &&
    typeof c.name === 'string' &&
    c.name.trim().length > 0 &&
    typeof c.pinHash === 'string' &&
    /^[a-f0-9]{64}$/i.test(c.pinHash) &&
    typeof c.active === 'boolean'
  );
}

export function loadCashiers(tenantId?: string | null): CashierAccount[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(getCashiersKey(tenantId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidCashierEntry).map((c) => ({
      ...c,
      name: c.name.trim().slice(0, 60),
      pinHash: c.pinHash.toLowerCase(),
    }));
  } catch {
    return [];
  }
}

export function saveCashiers(list: CashierAccount[], tenantId?: string | null): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(getCashiersKey(tenantId), JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
}

export function parseSyncedCashiers(jsonStr?: string): CashierAccount[] | null {
  if (!jsonStr) return null;
  try {
    const parsed = JSON.parse(jsonStr) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(isValidCashierEntry).map((c) => ({
      ...c,
      name: c.name.trim().slice(0, 60),
      pinHash: c.pinHash.toLowerCase(),
    }));
  } catch {
    return null;
  }
}

export function getRoleHashes(tenantId?: string | null): Record<AccessRole, string> {
  const stored = loadStoredHashes(tenantId);
  return {
    // Tenant restaurants strictly use their own synced adminPinHash (never the legacy owner hash)
    admin: stored.admin || (tenantId ? '' : DEFAULT_ADMIN_HASH),
    cashier: stored.cashier || hashPasscode(DEFAULT_CASHIER_PIN),
  };
}

export function isUsingDefaultPin(role: 'cashier', tenantId?: string | null): boolean {
  const stored = loadStoredHashes(tenantId);
  return !stored[role];
}

export function setRolePasscode(role: AccessRole, newPin: string, tenantId?: string | null): void {
  if (!/^\d{5}$/.test(newPin)) {
    throw new Error('Le code doit contenir exactement 5 chiffres.');
  }
  const stored = loadStoredHashes(tenantId);
  stored[role] = hashPasscode(newPin);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(getHashesKey(tenantId), JSON.stringify(stored));
    }
  } catch {
    throw new Error("Impossible d'enregistrer le code sur cet appareil.");
  }
}

export interface PasscodeMatch {
  role: AccessRole;
  cashierId?: string;
  cashierName?: string;
}

export function verifyPasscodeWithIdentity(
  pin: string,
  cashiersList?: CashierAccount[],
  tenantId?: string | null,
  overrideHashes?: { admin?: string; cashier?: string }
): PasscodeMatch | null {
  if (!/^\d{5}$/.test(pin)) return null;
  const digest = hashPasscode(pin);
  const storedHashes = getRoleHashes(tenantId);
  const adminHash = overrideHashes?.admin || storedHashes.admin;
  const cashierHash = overrideHashes?.cashier || storedHashes.cashier;

  if (adminHash && constantTimeEqual(digest, adminHash.toLowerCase())) {
    return { role: 'admin' };
  }

  const cashiers = cashiersList ?? loadCashiers(tenantId);
  if (cashiers.length > 0) {
    const matched = cashiers.find(
      (c) => c.active && constantTimeEqual(digest, c.pinHash.toLowerCase())
    );
    return matched
      ? { role: 'cashier', cashierId: matched.id, cashierName: matched.name }
      : null;
  }

  // Fallback to default/legacy cashier PIN only when no named cashier accounts exist
  if (cashierHash && constantTimeEqual(digest, cashierHash.toLowerCase())) {
    return { role: 'cashier' };
  }
  return null;
}

export function verifyRolePasscode(pin: string, tenantId?: string | null): AccessRole | null {
  return verifyPasscodeWithIdentity(pin, undefined, tenantId)?.role ?? null;
}

export function applySyncedRoleHashes(
  hashes: { adminPinHash?: string; cashierPinHash?: string },
  tenantId?: string | null
): void {
  const stored = loadStoredHashes(tenantId);
  let changed = false;
  if (
    hashes.adminPinHash &&
    /^[a-f0-9]{64}$/i.test(hashes.adminPinHash) &&
    stored.admin !== hashes.adminPinHash.toLowerCase()
  ) {
    stored.admin = hashes.adminPinHash.toLowerCase();
    changed = true;
  }
  if (
    hashes.cashierPinHash &&
    /^[a-f0-9]{64}$/i.test(hashes.cashierPinHash) &&
    stored.cashier !== hashes.cashierPinHash.toLowerCase()
  ) {
    stored.cashier = hashes.cashierPinHash.toLowerCase();
    changed = true;
  }
  if (changed) {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(getHashesKey(tenantId), JSON.stringify(stored));
      }
    } catch {
      // ignore storage errors
    }
  }
}

export const ACCESS_ROLE_LABELS: Record<AccessRole, string> = {
  admin: 'Admin',
  cashier: 'Caissier',
};
