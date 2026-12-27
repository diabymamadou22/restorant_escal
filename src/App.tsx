import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  Loader2,
  Lock,
  LogOut,
  Phone,
  ShoppingBag,
  Store,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AccessRole,
  AdminTab,
  AppView,
  BaseMenuCategory,
  CashierAccount,
  DiningTable,
  Expense,
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  PaidMethod,
  RestaurantRecord,
  RestaurantSettings,
} from './types';
import {
  commitOfflineSafe,
  db,
  handleFirestoreError,
  OperationType,
  reconnectFirestore,
  sanitizeId,
  testConnection,
  toDateOrNull,
} from './lib/firebase';
import { DEFAULT_SETTINGS, formatMoney } from './lib/constants';
import {
  loadCategories,
  mergeCategoriesFromMenuItems,
  saveCategories,
  type CategoryItem,
} from './lib/categories';
import {
  playOrderAlertChime,
  requestNotificationPermission,
  sendOrderPushNotification,
  unlockOrderAlertAudio,
} from './lib/notifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { GuestMenuView } from './components/GuestMenuView';
import { CashierView } from './components/CashierView';
import { AdminDashboardView } from './components/AdminDashboardView';
import type { ExpenseFormPayload } from './components/ExpensesView';
import { ReceiptModal } from './components/ReceiptModal';
import { PasscodeModal } from './components/PasscodeModal';
import type { DishFormPayload } from './components/DishEditorModal';
import type { TableFormPayload } from './components/QrCodeHub';
import { extractDishImageId, isDishImageRef, makeDishImageRef, setCachedDishImage } from './lib/imageUtils';
import {
  ACCESS_ROLE_LABELS,
  applySyncedRoleHashes,
  getRoleHashes,
  hashPasscode,
  loadCashiers,
  parseSyncedCashiers,
  saveCashiers,
} from './lib/passcodes';
import {
  getTenantFromUrl,
  isSuperAdminFromUrl,
  tenantCol,
  tenantDoc,
} from './lib/tenant';
import { TenantProvider } from './lib/TenantContext';
import { SuperAdminView } from './components/SuperAdminView';

function makeOrderNumber(): string {
  return `#${Math.floor(1000 + Math.random() * 8999)}`;
}

function makeInvoiceNumber(): string {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `TF-${y}${m}${d}-${Math.floor(100 + Math.random() * 899)}`;
}

function getInitialUrlParams() {
  if (typeof window === 'undefined') {
    return {
      isMenuLink: false,
      isStaffLink: false,
      tableId: null as string | null,
      tableName: null as string | null,
    };
  }
  const pathname = window.location.pathname.toLowerCase();
  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.slice(window.location.hash.indexOf('?'));
  }
  const params = new URLSearchParams(search);
  const hashLower = window.location.hash.toLowerCase();
  const tableId = params.get('table') || params.get('t');
  const tableName = params.get('name');
  const isStaffPath =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/caisse' ||
    pathname === '/staff' ||
    pathname === '/equipe' ||
    hashLower.startsWith('#/admin') ||
    hashLower.startsWith('#/caisse') ||
    hashLower.startsWith('#/staff');
  const isStaffLink =
    isStaffPath ||
    params.has('admin') ||
    params.has('caisse') ||
    params.has('staff') ||
    params.has('equipe') ||
    params.has('pin');
  const isMenuPath = pathname === '/menu' || pathname.startsWith('/menu/') || hashLower.startsWith('#/menu');
  return {
    isMenuLink:
      !isStaffLink &&
      (isMenuPath ||
        params.get('menu') === '1' ||
        params.get('menu') === 'true' ||
        Boolean(tableId)),
    isStaffLink,
    tableId,
    tableName,
  };
}

function RestaurantApp() {
  const urlInit = useMemo(() => getInitialUrlParams(), []);

  const [tenantId, setTenantId] = useState<string | null>(() => getTenantFromUrl());
  const [superAdminMode, setSuperAdminMode] = useState<boolean>(() => isSuperAdminFromUrl());
  const [tenantStatus, setTenantStatus] = useState<
    'loading' | 'active' | 'suspended' | 'not_found' | 'error'
  >(() => (getTenantFromUrl() ? 'loading' : 'active'));
  const [tenantDisplayName, setTenantDisplayName] = useState<string | null>(null);
  const [appConfigLoaded, setAppConfigLoaded] = useState<boolean>(() => !getTenantFromUrl());
  const [syncedRoleHashes, setSyncedRoleHashes] = useState<{ admin?: string; cashier?: string }>({});
  const syncedRoleHashesRef = useRef<{ admin?: string; cashier?: string }>({});
  const [staffRole, setStaffRole] = useState<AccessRole | null>(null);
  const [activeCashierName, setActiveCashierName] = useState<string | null>(null);
  const [showPasscodeModal, setShowPasscodeModal] = useState(urlInit.isStaffLink);
  const staffTapRef = useRef<{ count: number; timer: number | null }>({ count: 0, timer: null });

  const staffUnlocked = staffRole !== null;
  const [view, setView] = useState<AppView>(urlInit.isMenuLink ? 'menu' : 'cashier');
  const [adminTab, setAdminTab] = useState<AdminTab>('orders');
  const [isQrEntry, setIsQrEntry] = useState<boolean>(urlInit.isMenuLink);
  const [guestTableId, setGuestTableId] = useState<string | null>(urlInit.tableId);
  const [guestTableName, setGuestTableName] = useState<string | null>(urlInit.tableName);
  const [categories, setCategories] = useState<CategoryItem[]>(() => loadCategories(getTenantFromUrl()));
  const [cashiers, setCashiers] = useState<CashierAccount[]>(() => loadCashiers(getTenantFromUrl()));

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_SETTINGS);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuRetryTick, setMenuRetryTick] = useState(0);
  const [receiptView, setReceiptView] = useState<{ invoice: Invoice; order?: Order } | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newOrderAlert, setNewOrderAlert] = useState<{
    orderId: string;
    orderNumber: string;
    tableLabel: string;
    total: number;
    count: number;
  } | null>(null);
  const [waiterCallAlert, setWaiterCallAlert] = useState<DiningTable | null>(null);

  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const currencyRef = useRef(settings.currency || 'XOF');
  currencyRef.current = settings.currency || 'XOF';
  const staffUnlockedRef = useRef(false);
  staffUnlockedRef.current = staffUnlocked;
  const categoriesRef = useRef<CategoryItem[]>(categories);
  categoriesRef.current = categories;
  const cashiersRef = useRef<CashierAccount[]>(cashiers);
  cashiersRef.current = cashiers;
  const menuErrorRef = useRef<string | null>(null);
  menuErrorRef.current = menuError;
  const syncErrorRef = useRef<string | null>(null);
  syncErrorRef.current = syncError;

  const isOnline = useOnlineStatus();
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersHydratedRef = useRef(false);
  const knownBillTableIdsRef = useRef<Set<string>>(new Set());
  const tablesHydratedRef = useRef(false);
  const prevTenantRef = useRef<string | null>(tenantId);

  useEffect(() => {
    if (prevTenantRef.current === tenantId) return;
    prevTenantRef.current = tenantId;
    setStaffRole(null);
    setActiveCashierName(null);
    setMenuItems([]);
    setTables([]);
    setOrders([]);
    setInvoices([]);
    setExpenses([]);
    setSettings(DEFAULT_SETTINGS);
    setDataLoaded(false);
    setMenuError(null);
    setSyncError(null);
    setReceiptView(null);
    setNewOrderAlert(null);
    setWaiterCallAlert(null);
    ordersHydratedRef.current = false;
    tablesHydratedRef.current = false;
    knownOrderIdsRef.current.clear();
    knownBillTableIdsRef.current.clear();
    const nextCats = loadCategories(tenantId);
    setCategories(nextCats);
    categoriesRef.current = nextCats;
    const nextCashiers = loadCashiers(tenantId);
    setCashiers(nextCashiers);
    cashiersRef.current = nextCashiers;
    setAppConfigLoaded(!tenantId);
    syncedRoleHashesRef.current = {};
    setSyncedRoleHashes({});
  }, [tenantId]);

  useEffect(() => {
    if (!tenantId) {
      setTenantStatus('active');
      setTenantDisplayName(null);
      return;
    }
    setTenantStatus('loading');
    const unsub = onSnapshot(
      doc(db, 'restaurants', tenantId),
      (snap) => {
        if (!snap.exists()) {
          setTenantStatus('not_found');
          setTenantDisplayName(null);
          return;
        }
        const data = snap.data() as Partial<RestaurantRecord>;
        setTenantDisplayName(typeof data.name === 'string' && data.name.trim() ? data.name.trim() : tenantId);
        setTenantStatus(data.active === false ? 'suspended' : 'active');
      },
      (err) => {
        console.warn('Tenant status listener error:', err.message);
        setTenantStatus((prev) => (prev === 'active' ? 'active' : 'error'));
      }
    );
    return () => unsub();
  }, [tenantId, menuRetryTick]);

  useEffect(() => {
    void testConnection();
    const wakeSync = () => {
      if (document.visibilityState === 'visible' && (menuErrorRef.current || syncErrorRef.current)) {
        void reconnectFirestore();
        setMenuRetryTick((t) => t + 1);
      }
    };
    const handleOnline = () => {
      void reconnectFirestore();
      if (menuErrorRef.current || syncErrorRef.current) {
        setMenuRetryTick((t) => t + 1);
      }
    };
    const syncFromUrl = () => {
      const next = getInitialUrlParams();
      const nextTenant = getTenantFromUrl();
      const nextSuperAdmin = isSuperAdminFromUrl();
      setTenantId((prev) => (prev === nextTenant ? prev : nextTenant));
      setSuperAdminMode(nextSuperAdmin);
      setIsQrEntry(next.isMenuLink);
      if (next.isStaffLink) {
        if (!staffUnlockedRef.current || nextTenant !== prevTenantRef.current) {
          setShowPasscodeModal(true);
        }
      } else if (next.isMenuLink) {
        setGuestTableId(next.tableId);
        setGuestTableName(next.tableName);
        setView('menu');
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', wakeSync);
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    document.addEventListener('visibilitychange', wakeSync);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', wakeSync);
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
      document.removeEventListener('visibilitychange', wakeSync);
    };
  }, []);

  useEffect(() => {
    if (!staffUnlocked) return;
    const handleUnlock = () => unlockOrderAlertAudio();
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    return () => window.removeEventListener('pointerdown', handleUnlock);
  }, [staffUnlocked]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!staffUnlocked) {
      document.title = settings.restaurantName || 'Menu';
      return;
    }
    const pending = orders.filter((o) =>
      ['new', 'preparing', 'ready', 'served'].includes(o.status)
    ).length;
    document.title =
      pending > 0 ? `(${pending}) ${settings.restaurantName}` : settings.restaurantName;
  }, [orders, staffUnlocked, settings.restaurantName]);

  const isAdmin = staffRole === 'admin';
  const syncedCategories = useMemo(
    () => mergeCategoriesFromMenuItems(categories, menuItems),
    [categories, menuItems]
  );

  useEffect(() => {
    if (superAdminMode) return;
    if (tenantId && tenantStatus !== 'active') return;
    const unsubs: Array<() => void> = [];
    const menuQuery = staffUnlocked
      ? query(tenantCol(tenantId, 'menuItems'), where('available', 'in', [true, false]), limit(150))
      : query(tenantCol(tenantId, 'menuItems'), where('available', '==', true), limit(150));

    setMenuError(null);
    unsubs.push(
      onSnapshot(
        menuQuery,
        (snap) => {
          setMenuItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MenuItem, 'id'>) })));
          setMenuError(null);
          setDataLoaded(true);
        },
        (err) => {
          console.warn('Menu listener error:', err.message);
          // Fallback one-time read in case real-time stream is blocked on a mobile network
          getDocs(menuQuery)
            .then((snap) => {
              setMenuItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MenuItem, 'id'>) })));
              setMenuError(null);
              setDataLoaded(true);
            })
            .catch(() => {
              setMenuError('Impossible de charger la carte. Vérifiez la connexion.');
              setDataLoaded(true);
            });
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(tenantCol(tenantId, 'diningTables'), where('status', 'in', ['free', 'occupied', 'bill']), limit(60)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DiningTable, 'id'>) }));
          const currentBillIds = new Set(list.filter((t) => t.status === 'bill').map((t) => t.id));
          if (tablesHydratedRef.current && staffUnlockedRef.current) {
            const newCall = list.find(
              (t) => t.status === 'bill' && !knownBillTableIdsRef.current.has(t.id)
            );
            if (newCall) {
              if (soundEnabledRef.current) playOrderAlertChime();
              sendOrderPushNotification('Appel serveur', `${newCall.name} demande un serveur.`);
              setWaiterCallAlert(newCall);
            }
          }
          knownBillTableIdsRef.current = currentBillIds;
          tablesHydratedRef.current = true;
          setTables(list);
        },
        (err) => console.warn('Tables listener error:', err.message)
      )
    );

    unsubs.push(
      onSnapshot(
        tenantDoc(tenantId, 'settings', 'main'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as RestaurantSettings;
            setSettings({
              ...DEFAULT_SETTINGS,
              ...raw,
              address: raw.address || '',
              wifiName: raw.wifiName || '',
              currency: raw.currency || 'XOF',
            });
          }
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        tenantDoc(tenantId, 'settings', 'app_config'),
        (snap) => {
          setAppConfigLoaded(true);
          if (!snap.exists()) return;
          const raw = snap.data() as {
            categoriesJson?: string;
            cashiersJson?: string;
            adminPinHash?: string;
            cashierPinHash?: string;
          };
          if (raw.categoriesJson) {
            try {
              const parsed = JSON.parse(raw.categoriesJson) as CategoryItem[];
              if (Array.isArray(parsed) && parsed.length > 0) {
                setCategories(parsed);
                saveCategories(parsed, tenantId);
              }
            } catch {
              // ignore malformed json
            }
          }
          if (raw.cashiersJson !== undefined) {
            const parsedCashiers = parseSyncedCashiers(raw.cashiersJson);
            if (parsedCashiers !== null) {
              setCashiers(parsedCashiers);
              saveCashiers(parsedCashiers, tenantId);
            }
          }
          if (raw.adminPinHash || raw.cashierPinHash) {
            const nextHashes: { admin?: string; cashier?: string } = {
              ...syncedRoleHashesRef.current,
            };
            if (raw.adminPinHash && /^[a-f0-9]{64}$/i.test(raw.adminPinHash)) {
              nextHashes.admin = raw.adminPinHash.toLowerCase();
            }
            if (raw.cashierPinHash && /^[a-f0-9]{64}$/i.test(raw.cashierPinHash)) {
              nextHashes.cashier = raw.cashierPinHash.toLowerCase();
            }
            syncedRoleHashesRef.current = nextHashes;
            setSyncedRoleHashes(nextHashes);
            applySyncedRoleHashes(
              {
                adminPinHash: raw.adminPinHash,
                cashierPinHash: raw.cashierPinHash,
              },
              tenantId
            );
          }
        },
        () => {
          setAppConfigLoaded(true);
        }
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [staffUnlocked, menuRetryTick, tenantId, tenantStatus, superAdminMode]);

  useEffect(() => {
    if (!staffUnlocked || superAdminMode || (tenantId && tenantStatus !== 'active')) {
      setOrders([]);
      setInvoices([]);
      setExpenses([]);
      setSyncError(null);
      setNewOrderAlert(null);
      ordersHydratedRef.current = false;
      knownOrderIdsRef.current.clear();
      return;
    }

    const unsubscribers: Array<() => void> = [];

    const logListenerError = (err: Error, path: 'orders' | 'invoices') => {
      console.error(
        'Firestore Error:',
        JSON.stringify({
          error: err.message,
          authMode: 'passcode',
          operationType: OperationType.LIST,
          path,
        })
      );
      setSyncError(
        path === 'orders'
          ? 'Synchronisation des commandes interrompue.'
          : 'Synchronisation des reçus interrompue.'
      );
    };

    let activeOrdersList: Order[] = [];
    let finalizedOrdersList: Order[] = [];

    const syncMergedOrders = () => {
      const merged = new Map<string, Order>();
      activeOrdersList.forEach((o) => merged.set(o.id, o));
      // Finalized status is terminal in Firestore rules, so it takes precedence during transitions
      finalizedOrdersList.forEach((o) => merged.set(o.id, o));
      setOrders(Array.from(merged.values()));
    };

    unsubscribers.push(
      onSnapshot(
        query(
          tenantCol(tenantId, 'orders'),
          where('status', 'in', ['new', 'preparing', 'ready', 'served']),
          limit(200)
        ),
        (snap) => {
          const list = snap.docs.map((d) => {
            const raw = d.data() as Omit<Order, 'id'>;
            const createdAt = raw.createdAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            const updatedAt = raw.updatedAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            return { id: d.id, ...raw, createdAt, updatedAt };
          });
          if (ordersHydratedRef.current) {
            const freshNewOrders = list.filter(
              (o) =>
                o.status === 'new' &&
                o.createdBy !== 'staff-passcode' &&
                !knownOrderIdsRef.current.has(o.id)
            );
            if (freshNewOrders.length > 0) {
              const latest = freshNewOrders[0];
              const tableLabel = latest.tableName || latest.deliveryPlace || 'Table';
              if (soundEnabledRef.current) playOrderAlertChime();
              sendOrderPushNotification(
                `Nouvelle commande ${latest.orderNumber}`,
                `${tableLabel} · ${formatMoney(latest.total, currencyRef.current)}`
              );
              setNewOrderAlert((prev) => ({
                orderId: latest.id,
                orderNumber: latest.orderNumber,
                tableLabel,
                total: latest.total,
                count: (prev?.count || 0) + freshNewOrders.length,
              }));
            }
          }
          knownOrderIdsRef.current = new Set(list.map((o) => o.id));
          ordersHydratedRef.current = true;
          activeOrdersList = list;
          syncMergedOrders();
          setSyncError(null);
        },
        (err) => logListenerError(err, 'orders')
      )
    );

    unsubscribers.push(
      onSnapshot(
        query(
          tenantCol(tenantId, 'orders'),
          where('status', 'in', ['paid', 'cancelled']),
          limit(500)
        ),
        (snap) => {
          finalizedOrdersList = snap.docs.map((d) => {
            const raw = d.data() as Omit<Order, 'id'>;
            const createdAt = raw.createdAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            const updatedAt = raw.updatedAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            return { id: d.id, ...raw, createdAt, updatedAt };
          });
          syncMergedOrders();
        },
        (err) => logListenerError(err, 'orders')
      )
    );

    unsubscribers.push(
      onSnapshot(
        query(tenantCol(tenantId, 'invoices'), where('total', '>=', 0), limit(500)),
        (snap) => {
          const list = snap.docs.map((d) => {
            const raw = d.data() as Omit<Invoice, 'id'>;
            const issuedAt = raw.issuedAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            return { id: d.id, ...raw, issuedAt };
          });
          list.sort((a, b) => (toDateOrNull(b.issuedAt)?.getTime() || 0) - (toDateOrNull(a.issuedAt)?.getTime() || 0));
          setInvoices(list);
        },
        (err) => logListenerError(err, 'invoices')
      )
    );

    if (isAdmin) {
      unsubscribers.push(
        onSnapshot(
          query(tenantCol(tenantId, 'expenses'), where('amount', '>=', 0), limit(500)),
          (snap) => {
            const list = snap.docs.map((d) => {
              const raw = d.data() as Omit<Expense, 'id'>;
              const createdAt = raw.createdAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
              const updatedAt = raw.updatedAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
              return { id: d.id, ...raw, createdAt, updatedAt };
            });
            setExpenses(list);
          },
          (err) => console.warn('Expenses listener error:', err.message)
        )
      );
    } else {
      setExpenses([]);
    }

    return () => unsubscribers.forEach((u) => u());
  }, [staffUnlocked, isAdmin, menuRetryTick, tenantId, tenantStatus, superAdminMode]);

  const persistAppConfig = async (patch: {
    categories?: CategoryItem[];
    cashiers?: CashierAccount[];
    adminPinHash?: string;
    cashierPinHash?: string;
  }): Promise<boolean> => {
    try {
      const hashes = getRoleHashes(tenantId);
      const resolvedAdminHash = patch.adminPinHash || syncedRoleHashesRef.current.admin || hashes.admin;
      const resolvedCashierHash = patch.cashierPinHash || syncedRoleHashesRef.current.cashier || hashes.cashier;
      if (!/^[a-f0-9]{64}$/i.test(resolvedAdminHash) || !/^[a-f0-9]{64}$/i.test(resolvedCashierHash)) {
        setSyncError('Configuration de sécurité en cours de chargement. Réessayez dans un instant.');
        return false;
      }
      await commitOfflineSafe(
        setDoc(tenantDoc(tenantId, 'settings', 'app_config'), {
          categoriesJson: JSON.stringify(patch.categories || categoriesRef.current),
          cashiersJson: JSON.stringify(patch.cashiers ?? cashiersRef.current),
          adminPinHash: resolvedAdminHash.toLowerCase(),
          cashierPinHash: resolvedCashierHash.toLowerCase(),
          updatedAt: serverTimestamp(),
        })
      );
      return true;
    } catch (err) {
      console.warn('App config sync error:', err);
      setSyncError('Synchronisation de la configuration interrompue.');
      return false;
    }
  };

  const handleSyncPins = async (role: AccessRole, newPin: string): Promise<boolean> => {
    const digest = hashPasscode(newPin);
    const prev = syncedRoleHashesRef.current;
    const next = role === 'admin' ? { ...prev, admin: digest } : { ...prev, cashier: digest };
    syncedRoleHashesRef.current = next;
    setSyncedRoleHashes(next);
    return persistAppConfig(
      role === 'admin' ? { adminPinHash: digest } : { cashierPinHash: digest }
    );
  };

  const handleAddCashier = async (
    name: string,
    pin: string
  ): Promise<{ ok: boolean; synced?: boolean; error?: string }> => {
    const cleanName = name.trim().slice(0, 60);
    const cleanPin = pin.trim();
    if (!cleanName) return { ok: false, error: 'Nom requis.' };
    if (!/^\d{5}$/.test(cleanPin)) return { ok: false, error: '5 chiffres requis pour le PIN.' };

    const digest = hashPasscode(cleanPin);
    const currentAdminHash = syncedRoleHashesRef.current.admin || getRoleHashes(tenantId).admin;
    if (currentAdminHash && digest === currentAdminHash.toLowerCase()) {
      return { ok: false, error: 'Ce PIN est déjà utilisé par l’Admin.' };
    }
    const current = cashiersRef.current;
    if (current.some((c) => c.pinHash.toLowerCase() === digest)) {
      return { ok: false, error: 'Ce PIN est déjà attribué à un autre caissier.' };
    }

    const next: CashierAccount[] = [
      ...current,
      {
        id: `cashier_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        name: cleanName,
        pinHash: digest,
        active: true,
      },
    ];
    cashiersRef.current = next;
    setCashiers(next);
    saveCashiers(next, tenantId);
    const synced = await persistAppConfig({ cashiers: next });
    return { ok: true, synced };
  };

  const handleUpdateCashier = async (
    id: string,
    patch: { name?: string; pin?: string; active?: boolean }
  ): Promise<{ ok: boolean; synced?: boolean; error?: string }> => {
    const current = cashiersRef.current;
    const target = current.find((c) => c.id === id);
    if (!target) return { ok: false, error: 'Caissier introuvable.' };

    const cleanName = patch.name !== undefined ? patch.name.trim().slice(0, 60) : target.name;
    if (!cleanName) return { ok: false, error: 'Nom requis.' };

    let nextPinHash = target.pinHash;
    if (patch.pin !== undefined && patch.pin.trim() !== '') {
      const cleanPin = patch.pin.trim();
      if (!/^\d{5}$/.test(cleanPin)) return { ok: false, error: '5 chiffres requis pour le PIN.' };
      const digest = hashPasscode(cleanPin);
      const currentAdminHash = syncedRoleHashesRef.current.admin || getRoleHashes(tenantId).admin;
      if (currentAdminHash && digest === currentAdminHash.toLowerCase()) {
        return { ok: false, error: 'Ce PIN est déjà utilisé par l’Admin.' };
      }
      if (current.some((c) => c.id !== id && c.pinHash.toLowerCase() === digest)) {
        return { ok: false, error: 'Ce PIN est déjà attribué à un autre caissier.' };
      }
      nextPinHash = digest;
    }

    const next = current.map((c) =>
      c.id === id
        ? {
            ...c,
            name: cleanName,
            pinHash: nextPinHash,
            active: patch.active !== undefined ? patch.active : c.active,
          }
        : c
    );
    cashiersRef.current = next;
    setCashiers(next);
    saveCashiers(next, tenantId);
    const synced = await persistAppConfig({ cashiers: next });
    return { ok: true, synced };
  };

  const handleDeleteCashier = async (
    id: string
  ): Promise<{ ok: boolean; synced?: boolean; error?: string }> => {
    const next = cashiersRef.current.filter((c) => c.id !== id);
    cashiersRef.current = next;
    setCashiers(next);
    saveCashiers(next, tenantId);
    const synced = await persistAppConfig({ cashiers: next });
    return { ok: true, synced };
  };

  const handleAddCategory = (cat: CategoryItem) => {
    const current = categoriesRef.current;
    if (current.some((c) => c.label.toLowerCase() === cat.label.toLowerCase())) return;
    const next = [...current, cat];
    categoriesRef.current = next;
    setCategories(next);
    saveCategories(next, tenantId);
    void persistAppConfig({ categories: next });
  };

  const handleRenameCategory = (cat: CategoryItem, newLabel: string, newBase: BaseMenuCategory) => {
    const clean = newLabel.trim().slice(0, 40);
    if (!clean) return;
    const next = categoriesRef.current.map((c) =>
      c.id === cat.id ? { ...c, label: clean, baseCategory: newBase } : c
    );
    categoriesRef.current = next;
    setCategories(next);
    saveCategories(next, tenantId);
    void persistAppConfig({ categories: next });

    const affectedItems = menuItems.filter(
      (item) => (item.category || '').toLowerCase() === cat.label.toLowerCase()
    );
    if (affectedItems.length > 0) {
      const batch = writeBatch(db);
      affectedItems.forEach((item) => {
        batch.update(tenantDoc(tenantId, 'menuItems', item.id), {
          category: clean,
          updatedAt: serverTimestamp(),
        });
      });
      void commitOfflineSafe(batch.commit()).catch((err) => {
        console.warn('Category rename sync warning:', err);
      });
    }
  };

  const handleDeleteCategory = (cat: CategoryItem) => {
    const current = categoriesRef.current;
    if (current.length <= 1) return;
    const next = current.filter((c) => c.id !== cat.id);
    categoriesRef.current = next;
    setCategories(next);
    saveCategories(next, tenantId);
    void persistAppConfig({ categories: next });
  };

  const handleGuestOrderSubmit = async (payload: {
    table?: DiningTable;
    fallbackTableId?: string | null;
    fallbackTableName?: string | null;
    customerName: string;
    items: OrderItem[];
    paymentMethod: PaidMethod;
    notes: string;
  }): Promise<{ orderId: string; orderNumber: string } | null> => {
    const orderId = sanitizeId(`ord_${Date.now()}_${Math.floor(Math.random() * 999)}`);
    const orderNumber = makeOrderNumber();
    const safeItems = payload.items.slice(0, 30).map((it) => ({
      menuItemId: sanitizeId(it.menuItemId),
      name: String(it.name || '').slice(0, 80),
      price: Math.max(0, Number(it.price) || 0),
      quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
    }));
    if (safeItems.length === 0) {
      throw new Error('Votre panier est vide.');
    }

    const subtotal = safeItems.reduce((s, i) => s + i.price * i.quantity, 0);
    const taxAmount = 0;
    const total = Number(Math.max(0, subtotal).toFixed(2));
    const rawTableId = payload.table?.id || payload.fallbackTableId || '';
    const resolvedTableId = rawTableId ? sanitizeId(rawTableId) : undefined;
    const resolvedTableName = (payload.table?.name || payload.fallbackTableName || '').trim() || undefined;
    const source: OrderSource = resolvedTableId || resolvedTableName ? 'table' : 'kiosk';

    const newOrderDoc = {
      orderNumber,
      source,
      ...(resolvedTableId ? { tableId: resolvedTableId } : {}),
      ...(resolvedTableName ? { tableName: resolvedTableName.slice(0, 40) } : {}),
      ...(payload.customerName ? { customerName: payload.customerName.slice(0, 80) } : {}),
      status: 'new' as OrderStatus,
      items: safeItems,
      subtotal: Number(subtotal.toFixed(2)),
      taxAmount,
      discount: 0,
      total,
      paymentMethod: payload.paymentMethod,
      ...(payload.notes ? { notes: payload.notes.slice(0, 240) } : {}),
      createdBy: staffUnlocked ? 'staff-passcode' : 'guest-qr',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      // Create the order document first so table/stock rules never block a guest order from reaching the cashier
      await commitOfflineSafe(setDoc(tenantDoc(tenantId, 'orders', orderId), newOrderDoc));
    } catch (error) {
      console.error('Guest order submit failed:', error);
      throw new Error("Impossible d'envoyer la commande. Réessayez.");
    }

    // Best-effort table occupancy + stock updates
    try {
      const sideBatch = writeBatch(db);
      let hasSideWrite = false;
      if (payload.table) {
        sideBatch.update(tenantDoc(tenantId, 'diningTables', payload.table.id), {
          status: 'occupied',
          currentOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
        hasSideWrite = true;
      }
      const stockDeltaByItem = new Map<string, number>();
      safeItems.forEach((it) => {
        stockDeltaByItem.set(it.menuItemId, (stockDeltaByItem.get(it.menuItemId) || 0) + it.quantity);
      });
      stockDeltaByItem.forEach((qty, menuItemId) => {
        const menuDoc = menuItems.find((m) => m.id === menuItemId);
        if (menuDoc) {
          const nextStock = Math.max(0, menuDoc.stock - qty);
          sideBatch.update(tenantDoc(tenantId, 'menuItems', menuDoc.id), {
            stock: nextStock,
            available: nextStock > 0 ? menuDoc.available : false,
            updatedAt: serverTimestamp(),
          });
          hasSideWrite = true;
        }
      });
      if (hasSideWrite) {
        await commitOfflineSafe(sideBatch.commit());
      }
    } catch (sideErr) {
      console.warn('Guest order post-update skipped:', sideErr);
    }

    return { orderId, orderNumber };
  };

  const handleAcceptOrder = async (order: Order): Promise<void> => {
    if (!staffUnlocked) return;
    if (order.status !== 'new') return;
    const previousOrder = order;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, status: 'preparing', updatedAt: new Date() } : o
      )
    );
    try {
      await commitOfflineSafe(
        updateDoc(tenantDoc(tenantId, 'orders', order.id), {
          status: 'preparing',
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? previousOrder : o)));
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleMarkDeliveredAndPaid = async (
    order: Order,
    table: DiningTable | undefined,
    method: PaidMethod
  ): Promise<Invoice | null> => {
    if (!staffUnlocked) return null;
    // Deterministic invoice ID prevents duplicate billing when two devices tap simultaneously
    const invoiceId = sanitizeId(`inv_${order.id}`);
    const invoiceNumber = makeInvoiceNumber();

    const safeSubtotal = Number.isFinite(Number(order.subtotal)) ? Math.max(0, Number(order.subtotal)) : 0;
    const safeTaxAmount = 0;
    const safeDiscount = Number.isFinite(Number(order.discount)) ? Math.max(0, Number(order.discount)) : 0;
    const safeTotal = Number.isFinite(Number(order.total)) ? Math.max(0, Number(order.total)) : 0;

    const invoicePayload = {
      invoiceNumber,
      orderId: order.id,
      source: order.source,
      ...(order.deliveryPlace || order.tableName
        ? { tableName: (order.deliveryPlace || order.tableName || '').slice(0, 40) }
        : {}),
      subtotal: safeSubtotal,
      taxAmount: safeTaxAmount,
      discount: safeDiscount,
      total: safeTotal,
      paymentMethod: method,
      issuedBy: activeCashierName ? `cashier:${activeCashierName}`.slice(0, 128) : 'staff-passcode',
      issuedAt: serverTimestamp(),
    };

    const localInvoice: Invoice = { id: invoiceId, ...invoicePayload, issuedAt: new Date() };
    const previousOrder = order;

    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? { ...o, status: 'paid', paymentMethod: method, updatedAt: new Date() }
          : o
      )
    );
    setInvoices((prev) => [
      localInvoice,
      ...prev.filter((inv) => inv.id !== invoiceId && inv.orderId !== order.id),
    ]);
    if (table) {
      setTables((prev) =>
        prev.map((t) =>
          t.id === table.id ? { ...t, status: 'free', currentOrderId: '' } : t
        )
      );
    }

    try {
      const batch = writeBatch(db);
      batch.update(tenantDoc(tenantId, 'orders', order.id), {
        status: 'paid',
        paymentMethod: method,
        discount: safeDiscount,
        total: safeTotal,
        updatedAt: serverTimestamp(),
      });
      batch.set(tenantDoc(tenantId, 'invoices', invoiceId), invoicePayload);
      if (table) {
        batch.update(tenantDoc(tenantId, 'diningTables', table.id), {
          status: 'free',
          currentOrderId: '',
          updatedAt: serverTimestamp(),
        });
      }
      await commitOfflineSafe(batch.commit());
      return localInvoice;
    } catch (error) {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? previousOrder : o)));
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
      if (table) {
        setTables((prev) => prev.map((t) => (t.id === table.id ? table : t)));
      }
      handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
    }
  };

  const handleCancelOrder = async (order: Order): Promise<void> => {
    if (!staffUnlocked) return;
    const previousOrder = order;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, status: 'cancelled', updatedAt: new Date() } : o
      )
    );
    try {
      const batch = writeBatch(db);
      batch.update(tenantDoc(tenantId, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      if (order.tableId) {
        const matchedTable = tables.find((t) => t.id === order.tableId);
        if (matchedTable && matchedTable.currentOrderId === order.id) {
          batch.update(tenantDoc(tenantId, 'diningTables', matchedTable.id), {
            status: 'free',
            currentOrderId: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
      const restoreByItem = new Map<string, number>();
      order.items.forEach((it) => {
        restoreByItem.set(it.menuItemId, (restoreByItem.get(it.menuItemId) || 0) + (Number(it.quantity) || 0));
      });
      restoreByItem.forEach((qty, menuItemId) => {
        const menuDoc = menuItems.find((m) => m.id === menuItemId);
        if (menuDoc && qty > 0) {
          batch.update(tenantDoc(tenantId, 'menuItems', menuDoc.id), {
            stock: menuDoc.stock + qty,
            available: true,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await commitOfflineSafe(batch.commit());
    } catch (error) {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? previousOrder : o)));
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleDeleteInvoice = async (invoice: Invoice): Promise<void> => {
    if (!isAdmin) return;
    const prevInvoices = invoices;
    const prevOrders = orders;
    const linkedOrder = orders.find(
      (o) => o.id === invoice.orderId && (o.status === 'paid' || o.status === 'cancelled')
    );

    setInvoices((prev) => prev.filter((inv) => inv.id !== invoice.id));
    if (linkedOrder) {
      setOrders((prev) => prev.filter((o) => o.id !== linkedOrder.id));
    }
    if (receiptView?.invoice.id === invoice.id) {
      setReceiptView(null);
    }

    try {
      await commitOfflineSafe(deleteDoc(tenantDoc(tenantId, 'invoices', invoice.id)));
    } catch (error) {
      setInvoices(prevInvoices);
      setOrders(prevOrders);
      handleFirestoreError(error, OperationType.DELETE, `invoices/${invoice.id}`);
    }

    // Best-effort cleanup of the linked finalized order doc so it doesn't linger in Rapport Z
    if (linkedOrder) {
      try {
        await commitOfflineSafe(deleteDoc(tenantDoc(tenantId, 'orders', linkedOrder.id)));
      } catch (err) {
        console.warn('Linked order cleanup skipped:', err);
      }
    }
  };

  const handleClearSalesHistory = async (): Promise<number> => {
    if (!isAdmin) return 0;
    const prevInvoices = invoices;
    const prevOrders = orders;

    try {
      const [invSnap, ordSnap] = await Promise.all([
        getDocs(query(tenantCol(tenantId, 'invoices'), where('total', '>=', 0), limit(400))),
        getDocs(
          query(
            tenantCol(tenantId, 'orders'),
            where('status', 'in', ['paid', 'cancelled']),
            limit(400)
          )
        ),
      ]);

      const refsToDelete = [
        ...invSnap.docs.map((d) => d.ref),
        ...ordSnap.docs.map((d) => d.ref),
      ];

      if (refsToDelete.length === 0) return 0;

      const deletedInvIds = new Set(invSnap.docs.map((d) => d.id));
      const deletedOrdIds = new Set(ordSnap.docs.map((d) => d.id));

      setInvoices((prev) => prev.filter((inv) => !deletedInvIds.has(inv.id)));
      setOrders((prev) => prev.filter((o) => !deletedOrdIds.has(o.id)));
      setReceiptView(null);

      // Chunk writes safely under Firestore's 500-op batch limit
      const CHUNK_SIZE = 200;
      for (let i = 0; i < refsToDelete.length; i += CHUNK_SIZE) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
        await commitOfflineSafe(batch.commit());
      }

      return invSnap.docs.length;
    } catch (error) {
      setInvoices(prevInvoices);
      setOrders(prevOrders);
      handleFirestoreError(error, OperationType.DELETE, 'invoices');
    }
  };

  const handleSaveExpense = async (payload: ExpenseFormPayload): Promise<void> => {
    if (!isAdmin) return;
    const isEdit = Boolean(payload.id);
    const expenseId = payload.id ? sanitizeId(payload.id) : sanitizeId(`exp_${Date.now()}_${Math.floor(Math.random() * 999)}`);
    const cleanLabel = payload.label.trim().slice(0, 80);
    const cleanNote = payload.note.trim().slice(0, 240);

    const prevExpenses = expenses;
    if (isEdit) {
      setExpenses((prev) =>
        prev.map((e) =>
          e.id === expenseId
            ? { ...e, label: cleanLabel, category: payload.category, amount: payload.amount, date: payload.date, note: cleanNote, updatedAt: new Date() }
            : e
        )
      );
      try {
        await commitOfflineSafe(
          updateDoc(tenantDoc(tenantId, 'expenses', expenseId), {
            label: cleanLabel,
            category: payload.category,
            amount: payload.amount,
            date: payload.date,
            note: cleanNote,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (error) {
        setExpenses(prevExpenses);
        handleFirestoreError(error, OperationType.UPDATE, `expenses/${expenseId}`);
      }
      return;
    }

    const newExpenseDoc = {
      label: cleanLabel,
      category: payload.category,
      amount: payload.amount,
      date: payload.date,
      note: cleanNote,
      createdBy: 'admin',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const localExpense: Expense = {
      id: expenseId,
      ...newExpenseDoc,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    setExpenses((prev) => [localExpense, ...prev]);

    try {
      await commitOfflineSafe(setDoc(tenantDoc(tenantId, 'expenses', expenseId), newExpenseDoc));
    } catch (error) {
      setExpenses(prevExpenses);
      handleFirestoreError(error, OperationType.CREATE, `expenses/${expenseId}`);
    }
  };

  const handleDeleteExpense = async (expense: Expense): Promise<void> => {
    if (!isAdmin) return;
    const prevExpenses = expenses;
    setExpenses((prev) => prev.filter((e) => e.id !== expense.id));
    try {
      await commitOfflineSafe(deleteDoc(tenantDoc(tenantId, 'expenses', expense.id)));
    } catch (error) {
      setExpenses(prevExpenses);
      handleFirestoreError(error, OperationType.DELETE, `expenses/${expense.id}`);
    }
  };

  const handleCallWaiter = async (table: DiningTable): Promise<void> => {
    try {
      await commitOfflineSafe(
        updateDoc(tenantDoc(tenantId, 'diningTables', table.id), {
          status: 'bill',
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `diningTables/${table.id}`);
    }
  };

  const handleDismissWaiterCall = async (table: DiningTable): Promise<void> => {
    const hasPending = orders.some(
      (o) =>
        o.tableId === table.id &&
        ['new', 'preparing', 'ready', 'served'].includes(o.status)
    );
    try {
      await commitOfflineSafe(
        updateDoc(tenantDoc(tenantId, 'diningTables', table.id), {
          status: hasPending ? 'occupied' : 'free',
          updatedAt: serverTimestamp(),
        })
      );
      setWaiterCallAlert((prev) => (prev?.id === table.id ? null : prev));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `diningTables/${table.id}`);
    }
  };

  const handleDirectCounterSale = async (payload: {
    items: OrderItem[];
    customerName: string;
    notes: string;
    paymentMethod: PaidMethod;
  }): Promise<{ invoice: Invoice; order: Order } | null> => {
    if (!staffUnlocked) return null;
    const orderId = sanitizeId(`ord_${Date.now()}_${Math.floor(Math.random() * 999)}`);
    const orderNumber = makeOrderNumber();
    const safeItems = payload.items.slice(0, 30).map((it) => ({
      menuItemId: sanitizeId(it.menuItemId),
      name: String(it.name || '').slice(0, 80),
      price: Math.max(0, Number(it.price) || 0),
      quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
    }));
    const subtotal = safeItems.reduce((s, i) => s + i.price * i.quantity, 0);
    const taxAmount = 0;
    const total = Number(Math.max(0, subtotal).toFixed(2));

    const newOrderDoc = {
      orderNumber,
      source: 'kiosk' as OrderSource,
      deliveryPlace: 'Comptoir',
      ...(payload.customerName ? { customerName: payload.customerName.slice(0, 80) } : {}),
      status: 'new' as OrderStatus,
      items: safeItems,
      subtotal: Number(subtotal.toFixed(2)),
      taxAmount,
      discount: 0,
      total,
      paymentMethod: payload.paymentMethod,
      ...(payload.notes ? { notes: payload.notes.slice(0, 240) } : {}),
      createdBy: 'staff-passcode',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    let orderCreated = false;
    try {
      const createBatch = writeBatch(db);
      createBatch.set(tenantDoc(tenantId, 'orders', orderId), newOrderDoc);
      const stockDeltaByItem = new Map<string, number>();
      safeItems.forEach((it) => {
        stockDeltaByItem.set(it.menuItemId, (stockDeltaByItem.get(it.menuItemId) || 0) + it.quantity);
      });
      stockDeltaByItem.forEach((qty, menuItemId) => {
        const menuDoc = menuItems.find((m) => m.id === menuItemId);
        if (menuDoc) {
          const nextStock = Math.max(0, menuDoc.stock - qty);
          createBatch.update(tenantDoc(tenantId, 'menuItems', menuDoc.id), {
            stock: nextStock,
            available: nextStock > 0 ? menuDoc.available : false,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await commitOfflineSafe(createBatch.commit());
      orderCreated = true;

      const orderObj: Order = {
        id: orderId,
        ...newOrderDoc,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const invoice = await handleMarkDeliveredAndPaid(orderObj, undefined, payload.paymentMethod);
      if (!invoice) {
        throw new Error(`Commande ${orderNumber} créée, mais le reçu n'a pas pu être généré.`);
      }
      return { invoice, order: { ...orderObj, status: 'paid' } };
    } catch (error) {
      if (orderCreated) {
        console.error('Counter sale invoice finalization error:', error);
        throw new Error(
          `Commande ${orderNumber} enregistrée, mais l'encaissement a échoué. Encaissez-la depuis la file d'attente.`
        );
      }
      console.error('Counter sale create error:', error);
      throw new Error("Impossible d'enregistrer cette vente. Vérifiez votre connexion et réessayez.");
    }
  };

  const handleAdjustStock = async (item: MenuItem, delta: number) => {
    if (!staffUnlocked) return;
    const nextStock = Math.max(0, item.stock + delta);
    try {
      await commitOfflineSafe(
        updateDoc(tenantDoc(tenantId, 'menuItems', item.id), {
          stock: nextStock,
          available: nextStock > 0 ? item.available : false,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleToggleItemAvailable = async (item: MenuItem) => {
    const nextAvailable = !item.available;
    const nextStock = nextAvailable && item.stock <= 0 ? 1 : item.stock;
    try {
      await commitOfflineSafe(
        updateDoc(tenantDoc(tenantId, 'menuItems', item.id), {
          available: nextAvailable,
          stock: nextStock,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleSaveMenuItem = async (payload: DishFormPayload): Promise<void> => {
    const itemId = payload.id ? sanitizeId(payload.id) : `dish_${Date.now()}`;
    const imageId = payload.uploadedImage ? sanitizeId(`img_${itemId}_${Date.now()}`) : null;
    let finalImageUrl = payload.imageUrl?.trim() || undefined;

    if (payload.uploadedImage && imageId) {
      setCachedDishImage(imageId, payload.uploadedImage.dataUrl, tenantId);
      finalImageUrl = makeDishImageRef(imageId);
    }

    const desiredCategory = payload.category.trim().slice(0, 40) || 'Plats';
    const docObj: Record<string, unknown> = {
      name: payload.name.slice(0, 80),
      category: desiredCategory,
      price: payload.price,
      stock: payload.stock,
      lowStockThreshold: payload.lowStockThreshold,
      unit: payload.unit.slice(0, 20),
      prepMinutes: payload.prepMinutes,
      available: payload.available,
      updatedAt: serverTimestamp(),
    };
    if (payload.description) docObj.description = payload.description.slice(0, 240);
    if (finalImageUrl) docObj.imageUrl = finalImageUrl.slice(0, 500);

    try {
      const batch = writeBatch(db);
      const previousItem = payload.id ? menuItems.find((m) => m.id === itemId) : undefined;
      if (
        previousItem?.imageUrl &&
        isDishImageRef(previousItem.imageUrl) &&
        previousItem.imageUrl !== finalImageUrl
      ) {
        const oldImgId = extractDishImageId(previousItem.imageUrl);
        if (oldImgId && oldImgId !== imageId) {
          batch.delete(tenantDoc(tenantId, 'menuImages', oldImgId));
        }
      }
      if (payload.uploadedImage && imageId) {
        batch.set(tenantDoc(tenantId, 'menuImages', imageId), {
          dataUrl: payload.uploadedImage.dataUrl,
          mimeType: payload.uploadedImage.mimeType,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(tenantDoc(tenantId, 'menuItems', itemId), docObj);
      await commitOfflineSafe(batch.commit());
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `menuItems/${itemId}`);
    }
  };

  const handleDeleteMenuItem = async (item: MenuItem): Promise<void> => {
    try {
      const batch = writeBatch(db);
      batch.delete(tenantDoc(tenantId, 'menuItems', item.id));
      if (item.imageUrl && isDishImageRef(item.imageUrl)) {
        const oldImgId = extractDishImageId(item.imageUrl);
        if (oldImgId) batch.delete(tenantDoc(tenantId, 'menuImages', oldImgId));
      }
      await commitOfflineSafe(batch.commit());
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `menuItems/${item.id}`);
    }
  };

  const handleSaveTable = async (payload: TableFormPayload): Promise<string> => {
    const id = payload.id ? sanitizeId(payload.id) : `table_${Date.now()}`;
    const existingTable = tables.find((t) => t.id === id);
    try {
      await commitOfflineSafe(
        setDoc(tenantDoc(tenantId, 'diningTables', id), {
          number: payload.number,
          name: payload.name.slice(0, 40),
          zone: payload.zone,
          seats: payload.seats,
          status: existingTable?.status || 'free',
          ...(existingTable?.currentOrderId ? { currentOrderId: existingTable.currentOrderId } : {}),
          updatedAt: serverTimestamp(),
        })
      );
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `diningTables/${id}`);
    }
  };

  const handleDeleteTable = async (table: DiningTable): Promise<void> => {
    try {
      await commitOfflineSafe(deleteDoc(tenantDoc(tenantId, 'diningTables', table.id)));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `diningTables/${table.id}`);
    }
  };

  const handleUpdateSettings = async (patch: Partial<RestaurantSettings>) => {
    const merged = { ...settings, ...patch };
    try {
      await commitOfflineSafe(
        setDoc(tenantDoc(tenantId, 'settings', 'main'), {
          restaurantName: (merged.restaurantName || 'Mon Restaurant').slice(0, 80),
          address: (merged.address || '').slice(0, 160),
          taxRate: 0,
          currency: merged.currency || 'XOF',
          wifiName: (merged.wifiName || '').slice(0, 60),
          soundAlerts: Boolean(merged.soundAlerts),
          pushAlerts: Boolean(merged.pushAlerts),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/main');
    }
  };

  const openGuestMenuForTable = (table?: DiningTable) => {
    setGuestTableId(table?.id || null);
    setGuestTableName(table?.name || null);
    setView('menu');
  };

  const handleOpenSuperAdmin = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('resto');
      url.searchParams.delete('r');
      url.searchParams.delete('menu');
      url.searchParams.delete('caisse');
      url.searchParams.delete('admin');
      url.searchParams.delete('table');
      url.searchParams.delete('t');
      url.searchParams.delete('name');
      url.searchParams.set('superadmin', '1');
      window.history.pushState({}, '', `${url.pathname}?${url.searchParams.toString()}`);
    }
    setSuperAdminMode(true);
  };

  const handleCloseSuperAdmin = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('superadmin');
      const qs = url.searchParams.toString();
      window.history.pushState({}, '', qs ? `${url.pathname}?${qs}` : url.pathname);
    }
    setSuperAdminMode(false);
  };

  const handleOpenRestaurant = (slug: string | null) => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('superadmin');
      url.searchParams.delete('menu');
      url.searchParams.delete('table');
      url.searchParams.delete('t');
      url.searchParams.delete('name');
      url.searchParams.delete('r');
      if (slug) {
        url.searchParams.set('resto', slug);
      } else {
        url.searchParams.delete('resto');
      }
      url.searchParams.set('caisse', '1');
      const qs = url.searchParams.toString();
      window.history.pushState({}, '', qs ? `/?${qs}` : '/');
    }
    const isChangingTenant = slug !== prevTenantRef.current;
    setSuperAdminMode(false);
    setTenantId(slug);
    setIsQrEntry(false);
    setGuestTableId(null);
    setGuestTableName(null);
    if (isChangingTenant || !staffUnlockedRef.current) {
      setView('cashier');
      setShowPasscodeModal(true);
    }
  };

  const handleReturnToMainApp = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
    setSuperAdminMode(false);
    setTenantId(null);
    setIsQrEntry(false);
    setGuestTableId(null);
    setGuestTableName(null);
    setView('cashier');
  };

  const activeView: AppView =
    staffRole === 'cashier' ? 'cashier' : view === 'menu' ? 'menu' : 'admin';

  // SUPER ADMIN CONSOLE
  if (superAdminMode) {
    return (
      <SuperAdminView
        onBack={handleCloseSuperAdmin}
        onOpenRestaurant={handleOpenRestaurant}
      />
    );
  }

  // TENANT STATUS GATES (isolated restaurants only; root restaurant skips this)
  if (tenantId && tenantStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-4">
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 max-w-sm w-full text-center shadow-sm space-y-3">
          <Loader2 className="w-7 h-7 text-[#059669] animate-spin mx-auto" />
          <p className="text-sm font-semibold text-[#1E293B]">Chargement du restaurant...</p>
        </div>
      </div>
    );
  }

  if (tenantId && (tenantStatus === 'not_found' || tenantStatus === 'error')) {
    const isNetErr = tenantStatus === 'error';
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-4">
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 max-w-sm w-full text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center mx-auto">
            <Store className="w-6 h-6 text-[#059669]" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold text-[#0F172A]">
              {isNetErr ? 'Connexion impossible' : 'Restaurant introuvable'}
            </h1>
            <p className="text-sm text-[#64748B]">
              {isNetErr
                ? 'Vérifiez votre connexion internet puis réessayez.'
                : 'Vérifiez le lien ou le QR code de ce restaurant.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                void reconnectFirestore();
                setMenuRetryTick((t) => t + 1);
              }}
              className="h-10 px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-semibold text-[#1E293B]"
            >
              Réessayer
            </button>
            <button
              type="button"
              onClick={handleReturnToMainApp}
              className="h-10 px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold"
            >
              Accueil
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (tenantId && tenantStatus === 'suspended') {
    const adminPhones = [
      { label: '00223 90 07 03 21', href: 'tel:+22390070321' },
      { label: '00223 60 76 32 88', href: 'tel:+22360763288' },
      { label: '00223 67 34 32 67', href: 'tel:+22367343267' },
    ];
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-4">
        <div className="bg-white border border-[#FDE68A] rounded-3xl p-6 max-w-sm w-full text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#D97706]" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold text-[#0F172A]">
              {tenantDisplayName || 'Restaurant'} suspendu
            </h1>
            <p className="text-sm text-[#64748B]">
              L’accès à cet espace est temporairement désactivé. Contactez l’administrateur de la plateforme.
            </p>
          </div>
          <div className="pt-2 border-t border-[#F1F5F9] space-y-2">
            <p className="text-xs font-semibold text-[#475569]">Appeler l’administrateur :</p>
            <div className="space-y-2">
              {adminPhones.map((phone) => (
                <a
                  key={phone.href}
                  href={phone.href}
                  className="w-full h-11 px-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#065F46] font-mono text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Phone className="w-4 h-4 text-[#059669] shrink-0" />
                  <span>{phone.label}</span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // PUBLIC GUEST MENU (QR Table scan)
  if (!staffUnlocked) {
    return (
      <TenantProvider tenantId={tenantId}>
        <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
          <OfflineBanner />

        {!isQrEntry && (
          <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
            <div className="max-w-7xl mx-auto px-2 sm:px-3 h-12 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setView('menu');
                  const state = staffTapRef.current;
                  state.count += 1;
                  if (state.timer !== null) window.clearTimeout(state.timer);
                  if (state.count >= 5) {
                    state.count = 0;
                    state.timer = null;
                    setShowPasscodeModal(true);
                  } else {
                    state.timer = window.setTimeout(() => {
                      state.count = 0;
                      state.timer = null;
                    }, 1800);
                  }
                }}
                className="font-display text-lg font-semibold text-[#065F46] whitespace-nowrap truncate select-none"
              >
                {settings.restaurantName}
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={() => setShowPasscodeModal(true)}
                  className="h-8 px-3 rounded-full border border-[#CBD5E1] bg-white hover:border-[#059669] text-[#1E293B] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5 text-[#059669]" />
                  <span>Équipe</span>
                </button>
              </div>
            </div>
          </header>
        )}

        <main className={`flex-1 max-w-7xl w-full mx-auto px-2 sm:px-3 py-2 ${isQrEntry ? 'pt-safe' : ''}`}>
          <GuestMenuView
            menuItems={menuItems}
            tables={tables}
            settings={settings}
            categories={syncedCategories}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            loading={!dataLoaded}
            loadError={menuError}
            onRetryLoad={() => {
              void reconnectFirestore();
              setDataLoaded(false);
              setMenuRetryTick((t) => t + 1);
            }}
            onSubmitOrder={handleGuestOrderSubmit}
            onCallWaiter={handleCallWaiter}
          />
        </main>

        {showPasscodeModal && (
          <PasscodeModal
            cashiers={cashiers}
            syncedHashes={syncedRoleHashes}
            loadingConfig={Boolean(tenantId) && !appConfigLoaded && !syncedRoleHashes.admin}
            onClose={() => setShowPasscodeModal(false)}
            onSuccess={(role, cashierName) => {
              setStaffRole(role);
              setActiveCashierName(cashierName || null);
              setShowPasscodeModal(false);
              setView(role === 'cashier' ? 'cashier' : 'admin');
              if (role === 'admin') setAdminTab('orders');
            }}
          />
        )}
      </div>
      </TenantProvider>
    );
  }

  // AUTHENTICATED STAFF / ADMIN
  return (
    <TenantProvider tenantId={tenantId}>
    <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
      <OfflineBanner />

      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-2 sm:px-3 h-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-display text-lg font-semibold text-[#065F46] whitespace-nowrap truncate">
              {settings.restaurantName}
            </span>
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-[#059669] shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isAdmin && activeView === 'menu' && (
              <button
                type="button"
                onClick={() => {
                  setAdminTab('places');
                  setView('admin');
                }}
                className="h-8 px-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>QR</span>
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                unlockOrderAlertAudio();
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) {
                  playOrderAlertChime();
                  await requestNotificationPermission();
                }
              }}
              className={`h-8 px-2.5 rounded-full border text-xs font-semibold flex items-center gap-1 transition-colors ${
                soundEnabled
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B]'
              }`}
              aria-label="Alertes sonores"
            >
              {soundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            </button>
            <PWAInstallButton compact />
            <span className="hidden sm:inline text-[11px] font-semibold text-[#059669] px-1">
              {activeCashierName
                ? `Caissier · ${activeCashierName}`
                : staffRole
                  ? ACCESS_ROLE_LABELS[staffRole]
                  : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setStaffRole(null);
                setActiveCashierName(null);
                setReceiptView(null);
                setNewOrderAlert(null);
                setWaiterCallAlert(null);
                if (!isQrEntry) {
                  setGuestTableId(null);
                  setGuestTableName(null);
                }
              }}
              className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white flex items-center justify-center text-[#64748B] hover:text-[#1E293B]"
              aria-label="Verrouiller"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {waiterCallAlert && (
        <div className="no-print fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1rem)] max-w-md bg-[#B45309] text-white rounded-2xl px-3 py-2 shadow-xl border border-[#FCD34D] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="w-4 h-4 text-[#FEF3C7] shrink-0 animate-pulse" />
            <p className="text-xs font-semibold truncate">
              Appel serveur : {waiterCallAlert.name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleDismissWaiterCall(waiterCallAlert)}
            className="h-7 px-3 rounded-full bg-white text-[#92400E] text-xs font-bold shrink-0"
          >
            OK
          </button>
        </div>
      )}

      {newOrderAlert && !waiterCallAlert && (
        <div className="no-print fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1rem)] max-w-md bg-[#065F46] text-white rounded-2xl px-3 py-2 shadow-xl border border-[#34D399] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-[#A7F3D0] shrink-0 animate-pulse" />
            <p className="text-xs font-semibold truncate">
              {newOrderAlert.tableLabel} · {newOrderAlert.orderNumber} ·{' '}
              <span className="font-mono">{formatMoney(newOrderAlert.total, settings.currency || 'XOF')}</span>
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setNewOrderAlert(null);
                if (isAdmin) {
                  setAdminTab('orders');
                  setView('admin');
                } else {
                  setView('cashier');
                }
              }}
              className="h-7 px-2.5 rounded-full bg-white text-[#065F46] text-xs font-bold"
            >
              Voir
            </button>
            <button
              type="button"
              onClick={() => setNewOrderAlert(null)}
              className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-2 sm:px-3 py-2 pb-20 md:pb-4">
        {syncError && (
          <div className="mb-2 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium px-3 py-1.5 rounded-xl flex items-center justify-between gap-2">
            <span>{syncError}</span>
            <button type="button" onClick={() => setSyncError(null)} className="underline font-semibold shrink-0">
              OK
            </button>
          </div>
        )}

        {dataLoaded && menuItems.length === 0 && isAdmin && activeView === 'admin' && adminTab === 'orders' && (
          <div className="mb-2 bg-white border border-[#A7F3D0] rounded-2xl px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#1E293B]">Ajoutez vos plats pour ouvrir la carte.</span>
            <button
              type="button"
              onClick={() => setAdminTab('inventory')}
              className="h-8 px-3 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Plats</span>
            </button>
          </div>
        )}

        {activeView === 'menu' && (
          <GuestMenuView
            menuItems={menuItems}
            tables={tables}
            settings={settings}
            categories={syncedCategories}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            loading={!dataLoaded}
            loadError={menuError}
            onRetryLoad={() => {
              void reconnectFirestore();
              setDataLoaded(false);
              setMenuRetryTick((t) => t + 1);
            }}
            onSubmitOrder={handleGuestOrderSubmit}
            onCallWaiter={handleCallWaiter}
          />
        )}

        {activeView === 'cashier' && (
          <CashierView
            tables={tables}
            menuItems={menuItems}
            categories={syncedCategories}
            orders={orders}
            invoices={invoices}
            settings={settings}
            onAcceptOrder={handleAcceptOrder}
            onMarkDeliveredAndPaid={handleMarkDeliveredAndPaid}
            onDirectCounterSale={handleDirectCounterSale}
            onCancelOrder={handleCancelOrder}
            onDismissWaiterCall={handleDismissWaiterCall}
            onViewReceipt={(invoice, order) => setReceiptView({ invoice, order })}
          />
        )}

        {activeView === 'admin' && isAdmin && (
          <AdminDashboardView
            tab={adminTab}
            onTabChange={setAdminTab}
            tables={tables}
            menuItems={menuItems}
            categories={syncedCategories}
            orders={orders}
            invoices={invoices}
            expenses={expenses}
            settings={settings}
            onOpenGuestMenu={openGuestMenuForTable}
            onAdjustStock={handleAdjustStock}
            onToggleItemAvailable={handleToggleItemAvailable}
            onSaveMenuItem={handleSaveMenuItem}
            onDeleteMenuItem={handleDeleteMenuItem}
            onAddCategory={handleAddCategory}
            onRenameCategory={handleRenameCategory}
            onDeleteCategory={handleDeleteCategory}
            onSaveTable={handleSaveTable}
            onDeleteTable={handleDeleteTable}
            onUpdateSettings={handleUpdateSettings}
            onAcceptOrder={handleAcceptOrder}
            onMarkDeliveredAndPaid={handleMarkDeliveredAndPaid}
            onDirectCounterSale={handleDirectCounterSale}
            onCancelOrder={handleCancelOrder}
            onDeleteInvoice={handleDeleteInvoice}
            onClearSalesHistory={handleClearSalesHistory}
            onSaveExpense={handleSaveExpense}
            onDeleteExpense={handleDeleteExpense}
            onSyncPins={handleSyncPins}
            cashiers={cashiers}
            onAddCashier={handleAddCashier}
            onUpdateCashier={handleUpdateCashier}
            onDeleteCashier={handleDeleteCashier}
            onViewReceipt={(invoice, order) => setReceiptView({ invoice, order })}
            onOpenSuperAdmin={!tenantId ? handleOpenSuperAdmin : undefined}
          />
        )}
      </main>

      {receiptView && (
        <ReceiptModal
          invoice={receiptView.invoice}
          order={receiptView.order}
          settings={settings}
          onClose={() => setReceiptView(null)}
        />
      )}
    </div>
    </TenantProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RestaurantApp />
    </ErrorBoundary>
  );
}
