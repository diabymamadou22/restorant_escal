import { initializeApp } from 'firebase/app';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch (err) {
    console.warn('Persistent Firestore cache unavailable, using memory cache:', err);
    try {
      return initializeFirestore(
        app,
        { experimentalAutoDetectLongPolling: true },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreClient();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authMode: 'passcode' | 'guest';
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  authMode: 'passcode' | 'guest' = 'passcode'
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authMode,
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore client is currently offline — local cache active.');
      return false;
    }
    // Permission denied on test/connection simply means the server responded.
    return true;
  }
}

export async function reconnectFirestore(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch (err) {
    console.warn('Firestore reconnect skipped:', err);
  }
}

/**
 * With persistentLocalCache enabled, Firestore saves mutations to IndexedDB
 * immediately, but the returned Promise only resolves once the server ACKs it.
 * When offline (or on a dead connection), we let the write stay queued in
 * IndexedDB so the UI responds immediately and syncs automatically later.
 */
export async function commitOfflineSafe(
  writePromise: Promise<unknown>,
  deadConnectionTimeoutMs = 5000
): Promise<void> {
  const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (isOfflineNow) {
    // Keep a rejection handler attached so a later sync error never becomes unhandled
    writePromise.catch((err) => {
      console.warn('Queued offline write failed on later sync:', err);
    });
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    return;
  }

  let timeoutId: number | undefined;
  let timedOut = false;
  const timeoutPromise = new Promise<void>((resolve) => {
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      resolve();
    }, deadConnectionTimeoutMs);
  });

  try {
    await Promise.race([writePromise, timeoutPromise]);
    if (timedOut) {
      writePromise.catch((err) => {
        console.warn('Slow/offline write failed on later sync:', err);
      });
    }
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export function sanitizeId(input: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

export function toDateOrNull(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function timestampToDate(value: unknown): Date {
  return toDateOrNull(value) ?? new Date();
}
