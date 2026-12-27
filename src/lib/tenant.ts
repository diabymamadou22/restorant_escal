import { collection, doc, type CollectionReference, type DocumentReference } from 'firebase/firestore';
import { db } from './firebase';

const RESERVED_SLUGS = new Set([
  'admin',
  'caisse',
  'menu',
  'staff',
  'equipe',
  'superadmin',
  'default',
  'api',
  'new',
  'login',
]);

export function slugifyRestaurantName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

export function isValidRestaurantSlug(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const slug = raw.trim().toLowerCase();
  if (slug.length < 2 || slug.length > 40) return false;
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return false;
  return !RESERVED_SLUGS.has(slug);
}

export function getTenantFromUrl(): string | null {
  if (typeof window === 'undefined') return null;

  const pathname = window.location.pathname.toLowerCase();
  const pathMatch = pathname.match(/^\/r\/([a-z0-9][a-z0-9-]*[a-z0-9])(?:\/|$)/);
  if (pathMatch && isValidRestaurantSlug(pathMatch[1])) {
    return pathMatch[1];
  }

  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.slice(window.location.hash.indexOf('?'));
  }
  const params = new URLSearchParams(search);
  const fromQuery = (params.get('resto') || params.get('r') || '').trim().toLowerCase();
  if (isValidRestaurantSlug(fromQuery)) {
    return fromQuery;
  }

  const hashMatch = window.location.hash
    .toLowerCase()
    .match(/^#\/r\/([a-z0-9][a-z0-9-]*[a-z0-9])(?:[/?]|$)/);
  if (hashMatch && isValidRestaurantSlug(hashMatch[1])) {
    return hashMatch[1];
  }

  return null;
}

export function isSuperAdminFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const pathname = window.location.pathname.toLowerCase();
  const hashLower = window.location.hash.toLowerCase();
  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.slice(window.location.hash.indexOf('?'));
  }
  const params = new URLSearchParams(search);
  return (
    pathname === '/superadmin' ||
    pathname.startsWith('/superadmin/') ||
    hashLower.startsWith('#/superadmin') ||
    params.get('superadmin') === '1' ||
    params.get('superadmin') === 'true'
  );
}

/**
 * Returns a Firestore collection reference scoped strictly to the tenant
 * restaurant when `tenantId` is set, or the legacy root collection when null.
 * Keeping null mapped to root collections guarantees 0 impact on the first
 * live restaurant deployment.
 */
export function tenantCol(tenantId: string | null, colName: string): CollectionReference {
  if (tenantId && isValidRestaurantSlug(tenantId)) {
    return collection(db, 'restaurants', tenantId, colName);
  }
  return collection(db, colName);
}

export function tenantDoc(
  tenantId: string | null,
  colName: string,
  docId: string
): DocumentReference {
  if (tenantId && isValidRestaurantSlug(tenantId)) {
    return doc(db, 'restaurants', tenantId, colName, docId);
  }
  return doc(db, colName, docId);
}

export function tenantStorageKey(baseKey: string, tenantId?: string | null): string {
  if (tenantId && isValidRestaurantSlug(tenantId)) {
    return `tf_t_${tenantId}_${baseKey}`;
  }
  return baseKey;
}

export function buildRestaurantUrl(
  baseOrigin: string,
  tenantId: string | null,
  mode: 'menu' | 'caisse',
  table?: { id: string; name: string }
): string {
  const origin = baseOrigin.replace(/\/+$/, '');
  const params = new URLSearchParams();
  if (tenantId && isValidRestaurantSlug(tenantId)) {
    params.set('resto', tenantId);
  }
  if (mode === 'menu') {
    params.set('menu', '1');
    if (table) {
      params.set('table', table.id);
      params.set('name', table.name);
    }
  } else {
    params.set('caisse', '1');
  }
  return `${origin}/?${params.toString()}`;
}
