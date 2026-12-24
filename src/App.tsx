import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  Lock,
  LogOut,
  ShoppingBag,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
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
  DiningTable,
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  PaidMethod,
  RestaurantSettings,
} from './types';
import {
  db,
  handleFirestoreError,
  OperationType,
  reconnectFirestore,
  sanitizeId,
  testConnection,
} from './lib/firebase';
import { DEFAULT_SETTINGS, formatMoney } from './lib/constants';
import {
  getBaseCategoryForLabel,
  getDishDisplayCategory,
  isBaseMenuCategory,
  loadCategories,
  loadDishCategoryLabels,
  mergeCategoriesFromMenuItems,
  saveCategories,
  saveDishCategoryLabel,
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
import { ReceiptModal } from './components/ReceiptModal';
import { PasscodeModal } from './components/PasscodeModal';
import type { DishFormPayload } from './components/DishEditorModal';
import type { TableFormPayload } from './components/QrCodeHub';
import { makeDishImageRef, setCachedDishImage } from './lib/imageUtils';
import {
  ACCESS_ROLE_LABELS,
  applySyncedRoleHashes,
  getRoleHashes,
  hashPasscode,
} from './lib/passcodes';

const HIDDEN_TABLES_KEY = 'tf_hidden_table_ids_v1';

function loadHiddenTableIds(): string[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(HIDDEN_TABLES_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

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
    return { isMenuLink: false, tableId: null, tableName: null };
  }
  let search = window.location.search;
  if (!search && window.location.hash.includes('?')) {
    search = window.location.hash.slice(window.location.hash.indexOf('?'));
  }
  const params = new URLSearchParams(search);
  const isMenuLink = params.get('menu') === '1' || params.has('table');
  const tableId = params.get('table');
  return {
    isMenuLink,
    tableId,
    tableName: params.get('name'),
  };
}

function RestaurantApp() {
  const urlInit = useMemo(() => getInitialUrlParams(), []);

  const [staffRole, setStaffRole] = useState<AccessRole | null>(null);
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [hiddenTableIds, setHiddenTableIds] = useState<string[]>(() => loadHiddenTableIds());

  const staffUnlocked = staffRole !== null;
  const [view, setView] = useState<AppView>(urlInit.isMenuLink ? 'menu' : 'cashier');
  const [adminTab, setAdminTab] = useState<AdminTab>('orders');
  const [guestTableId, setGuestTableId] = useState<string | null>(urlInit.tableId);
  const [guestTableName, setGuestTableName] = useState<string | null>(urlInit.tableName);
  const [categories, setCategories] = useState<CategoryItem[]>(() => loadCategories());
  const [dishCategoryLabels, setDishCategoryLabels] = useState<Record<string, string>>(() =>
    loadDishCategoryLabels()
  );

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_SETTINGS);
  const [dataLoaded, setDataLoaded] = useState(false);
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
  const [cloudConfigSynced, setCloudConfigSynced] = useState(false);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const currencyRef = useRef(settings.currency || 'XOF');
  currencyRef.current = settings.currency || 'XOF';
  const staffUnlockedRef = useRef(false);
  staffUnlockedRef.current = staffUnlocked;

  const isOnline = useOnlineStatus();
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersHydratedRef = useRef(false);
  const knownBillTableIdsRef = useRef<Set<string>>(new Set());
  const tablesHydratedRef = useRef(false);

  useEffect(() => {
    testConnection();
    const handleOnline = () => {
      void reconnectFirestore();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // Unlock audio context on first tap/click so incoming order bells always ring
  useEffect(() => {
    if (!staffUnlocked) return;
    const handleUnlock = () => unlockOrderAlertAudio();
    window.addEventListener('pointerdown', handleUnlock, { once: true });
    return () => window.removeEventListener('pointerdown', handleUnlock);
  }, [staffUnlocked]);

  // Update browser tab title when pending orders exist for staff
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
      pending > 0
        ? `(${pending}) Nouvelle commande — ${settings.restaurantName}`
        : settings.restaurantName;
  }, [orders, staffUnlocked, settings.restaurantName]);

  const isAdmin = staffRole === 'admin';
  const visibleTables = useMemo(
    () => tables.filter((t) => !hiddenTableIds.includes(t.id)),
    [tables, hiddenTableIds]
  );
  const syncedCategories = useMemo(
    () => mergeCategoriesFromMenuItems(categories, menuItems, dishCategoryLabels),
    [categories, menuItems, dishCategoryLabels]
  );

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    const menuQuery = isAdmin
      ? query(collection(db, 'menuItems'), where('available', 'in', [true, false]), limit(120))
      : query(collection(db, 'menuItems'), where('available', '==', true), limit(120));

    unsubs.push(
      onSnapshot(
        menuQuery,
        (snap) => {
          setMenuItems(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MenuItem, 'id'>) })));
          setDataLoaded(true);
        },
        (err) => {
          console.warn('Menu listener error:', err.message);
          setDataLoaded(true);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'diningTables'), where('status', 'in', ['free', 'occupied', 'bill']), limit(60)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DiningTable, 'id'>) }));
          const currentBillIds = new Set(list.filter((t) => t.status === 'bill').map((t) => t.id));
          if (tablesHydratedRef.current && staffUnlockedRef.current) {
            const newCall = list.find(
              (t) => t.status === 'bill' && !knownBillTableIdsRef.current.has(t.id)
            );
            if (newCall) {
              if (soundEnabledRef.current) {
                playOrderAlertChime();
              }
              sendOrderPushNotification(
                'Appel serveur',
                `${newCall.name} demande un serveur.`
              );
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
        doc(db, 'settings', 'main'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as RestaurantSettings;
            const isLegacySeedAddress = raw.address === '14 rue des Oliviers, Lyon';
            setSettings({
              ...DEFAULT_SETTINGS,
              ...raw,
              address: isLegacySeedAddress ? '' : raw.address || '',
              currency: raw.currency || 'XOF',
            });
          }
        },
        () => {}
      )
    );

    // Optional multi-device sync doc (active once updated Firestore rules are deployed)
    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'app_config'),
        (snap) => {
          if (!snap.exists()) return;
          const raw = snap.data() as {
            categoriesJson?: string;
            adminPinHash?: string;
            cashierPinHash?: string;
          };
          setCloudConfigSynced(true);
          if (raw.categoriesJson) {
            try {
              const parsed = JSON.parse(raw.categoriesJson) as CategoryItem[];
              if (Array.isArray(parsed) && parsed.length > 0) {
                setCategories(parsed);
                saveCategories(parsed);
              }
            } catch {
              // ignore malformed json
            }
          }
          if (raw.adminPinHash || raw.cashierPinHash) {
            applySyncedRoleHashes({
              adminPinHash: raw.adminPinHash,
              cashierPinHash: raw.cashierPinHash,
            });
          }
        },
        () => {
          setCloudConfigSynced(false);
        }
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [isAdmin]);

  useEffect(() => {
    if (!staffUnlocked) {
      setOrders([]);
      setInvoices([]);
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
          ? 'Impossible de lire les commandes en direct (permissions Firestore insuffisantes).'
          : 'Impossible de lire les reçus en direct (permissions Firestore insuffisantes).'
      );
    };

    unsubscribers.push(
      onSnapshot(
        query(
          collection(db, 'orders'),
          where('status', 'in', ['new', 'preparing', 'ready', 'served', 'paid', 'cancelled']),
          limit(160)
        ),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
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
              if (soundEnabledRef.current) {
                playOrderAlertChime();
              }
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
          setOrders(list);
          setSyncError(null);
        },
        (err) => logListenerError(err, 'orders')
      )
    );

    unsubscribers.push(
      onSnapshot(
        query(collection(db, 'invoices'), where('total', '>=', 0), limit(140)),
        (snap) => {
          const list = snap.docs.map((d) => {
            const raw = d.data() as Omit<Invoice, 'id'>;
            const issuedAt = raw.issuedAt ?? (d.metadata.hasPendingWrites ? new Date() : null);
            return { id: d.id, ...raw, issuedAt };
          });
          list.sort((a, b) => {
            const getMs = (val: unknown) => {
              if (!val) return 0;
              if (val instanceof Date) return val.getTime();
              const maybe = val as { toMillis?: () => number };
              return typeof maybe.toMillis === 'function' ? maybe.toMillis() : 0;
            };
            return getMs(b.issuedAt) - getMs(a.issuedAt);
          });
          setInvoices(list);
        },
        (err) => logListenerError(err, 'invoices')
      )
    );

    return () => unsubscribers.forEach((u) => u());
  }, [staffUnlocked]);

  const persistAppConfig = async (patch: {
    categories?: CategoryItem[];
    adminPinHash?: string;
    cashierPinHash?: string;
  }): Promise<boolean> => {
    try {
      const hashes = getRoleHashes();
      await setDoc(doc(db, 'settings', 'app_config'), {
        categoriesJson: JSON.stringify(patch.categories || categories),
        adminPinHash: patch.adminPinHash || hashes.admin,
        cashierPinHash: patch.cashierPinHash || hashes.cashier,
        updatedAt: serverTimestamp(),
      });
      setCloudConfigSynced(true);
      return true;
    } catch {
      return false;
    }
  };

  const handleSyncPins = async (role: AccessRole, newPin: string): Promise<boolean> => {
    const digest = hashPasscode(newPin);
    return persistAppConfig(
      role === 'admin' ? { adminPinHash: digest } : { cashierPinHash: digest }
    );
  };

  const handleAddCategory = (cat: CategoryItem) => {
    setCategories((prev) => {
      if (prev.some((c) => c.label.toLowerCase() === cat.label.toLowerCase())) return prev;
      const next = [...prev, cat];
      saveCategories(next);
      void persistAppConfig({ categories: next });
      return next;
    });
  };

  const handleRenameCategory = (cat: CategoryItem, newLabel: string, newBase: BaseMenuCategory) => {
    const clean = newLabel.trim().slice(0, 40);
    if (!clean) return;
    setCategories((prev) => {
      const next = prev.map((c) =>
        c.id === cat.id ? { ...c, label: clean, baseCategory: newBase } : c
      );
      saveCategories(next);
      void persistAppConfig({ categories: next });
      return next;
    });

    const affectedItems = menuItems.filter(
      (item) =>
        getDishDisplayCategory(item, dishCategoryLabels).toLowerCase() ===
        cat.label.toLowerCase()
    );

    setDishCategoryLabels((prev) => {
      const next = { ...prev };
      affectedItems.forEach((item) => {
        next[item.id] = clean;
        saveDishCategoryLabel(item.id, clean);
      });
      return next;
    });

    if (affectedItems.length > 0) {
      const batch = writeBatch(db);
      affectedItems.forEach((item) => {
        batch.update(doc(db, 'menuItems', item.id), {
          category: clean,
          updatedAt: serverTimestamp(),
        });
      });
      void batch.commit().catch((err) => {
        console.warn('Category rename sync warning:', err);
      });
    }
  };

  const handleDeleteCategory = (cat: CategoryItem) => {
    setCategories((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((c) => c.id !== cat.id);
      saveCategories(next);
      void persistAppConfig({ categories: next });
      return next;
    });
  };

  const handleGuestOrderSubmit = async (payload: {
    mode: 'dinein' | 'delivery';
    table?: DiningTable;
    fallbackTableId?: string | null;
    fallbackTableName?: string | null;
    deliveryPlace: string;
    customerName: string;
    items: OrderItem[];
    paymentMethod: PaidMethod;
    notes: string;
  }): Promise<{ orderId: string; orderNumber: string } | null> => {
    const orderId = `ord_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const orderNumber = makeOrderNumber();
    const subtotal = payload.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const taxRate = settings.taxRate / 100;
    const taxAmount = Number(((subtotal * taxRate) / (1 + taxRate)).toFixed(2));
    const total = Number(Math.max(0, subtotal).toFixed(2));
    const resolvedTableId = payload.table?.id || payload.fallbackTableId || undefined;
    const resolvedTableName = payload.table?.name || payload.fallbackTableName || undefined;
    const source: OrderSource = resolvedTableId || resolvedTableName ? 'table' : 'kiosk';

    const newOrderDoc = {
      orderNumber,
      source,
      ...(resolvedTableId ? { tableId: resolvedTableId.slice(0, 128) } : {}),
      ...(resolvedTableName ? { tableName: resolvedTableName.slice(0, 40) } : {}),
      ...(payload.customerName ? { customerName: payload.customerName.slice(0, 80) } : {}),
      status: 'new' as OrderStatus,
      items: payload.items.slice(0, 30),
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
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), newOrderDoc);

      if (payload.table) {
        batch.update(doc(db, 'diningTables', payload.table.id), {
          status: 'occupied',
          currentOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
      }

      payload.items.forEach((it) => {
        const menuDoc = menuItems.find((m) => m.id === it.menuItemId);
        if (menuDoc) {
          const nextStock = Math.max(0, menuDoc.stock - it.quantity);
          batch.update(doc(db, 'menuItems', menuDoc.id), {
            stock: nextStock,
            available: nextStock > 0 ? menuDoc.available : false,
            updatedAt: serverTimestamp(),
          });
        }
      });

      await batch.commit();
      return { orderId, orderNumber };
    } catch (error) {
      console.error('Guest order submit failed:', error);
      throw new Error(
        "Impossible d'envoyer la commande pour le moment. Réessayez dans un instant."
      );
    }
  };

  const handleMarkDeliveredAndPaid = async (
    order: Order,
    table: DiningTable | undefined,
    method: PaidMethod
  ): Promise<Invoice | null> => {
    if (!staffUnlocked) return null;
    const invoiceId = `inv_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const invoiceNumber = makeInvoiceNumber();

    const invoicePayload = {
      invoiceNumber,
      orderId: order.id,
      source: order.source,
      ...(order.deliveryPlace || order.tableName
        ? { tableName: (order.deliveryPlace || order.tableName || '').slice(0, 40) }
        : {}),
      subtotal: order.subtotal,
      taxAmount: order.taxAmount,
      discount: order.discount,
      total: order.total,
      paymentMethod: method,
      issuedBy: 'staff-passcode',
      issuedAt: serverTimestamp(),
    };

    const localInvoice: Invoice = { id: invoiceId, ...invoicePayload, issuedAt: new Date() };
    const previousOrder = order;

    // Immediately move order out of active list and prepend to history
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
      batch.update(doc(db, 'orders', order.id), {
        status: 'paid',
        paymentMethod: method,
        discount: order.discount,
        total: order.total,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'invoices', invoiceId), invoicePayload);
      if (table) {
        batch.update(doc(db, 'diningTables', table.id), {
          status: 'free',
          currentOrderId: '',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return localInvoice;
    } catch (error) {
      // Revert optimistic move if Firestore rejects the write
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? previousOrder : o))
      );
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceId));
      if (table) {
        setTables((prev) =>
          prev.map((t) => (t.id === table.id ? table : t))
        );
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
      batch.update(doc(db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      if (order.tableId) {
        const matchedTable = tables.find((t) => t.id === order.tableId);
        if (matchedTable && matchedTable.currentOrderId === order.id) {
          batch.update(doc(db, 'diningTables', matchedTable.id), {
            status: 'free',
            currentOrderId: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
      order.items.forEach((it) => {
        const menuDoc = menuItems.find((m) => m.id === it.menuItemId);
        if (menuDoc) {
          batch.update(doc(db, 'menuItems', menuDoc.id), {
            stock: menuDoc.stock + it.quantity,
            available: true,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    } catch (error) {
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? previousOrder : o))
      );
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleCallWaiter = async (table: DiningTable): Promise<void> => {
    try {
      await updateDoc(doc(db, 'diningTables', table.id), {
        status: 'bill',
        updatedAt: serverTimestamp(),
      });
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
      await updateDoc(doc(db, 'diningTables', table.id), {
        status: hasPending ? 'occupied' : 'free',
        updatedAt: serverTimestamp(),
      });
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
    const orderId = `ord_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const orderNumber = makeOrderNumber();
    const subtotal = payload.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const taxRate = settings.taxRate / 100;
    const taxAmount = Number(((subtotal * taxRate) / (1 + taxRate)).toFixed(2));
    const total = Number(Math.max(0, subtotal).toFixed(2));

    const newOrderDoc = {
      orderNumber,
      source: 'kiosk' as OrderSource,
      deliveryPlace: 'Comptoir',
      ...(payload.customerName ? { customerName: payload.customerName.slice(0, 80) } : {}),
      status: 'new' as OrderStatus,
      items: payload.items.slice(0, 30),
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

    try {
      // Step 1: create order as 'new' (matches Firestore allow create rule) & deduct stock
      const createBatch = writeBatch(db);
      createBatch.set(doc(db, 'orders', orderId), newOrderDoc);
      payload.items.forEach((it) => {
        const menuDoc = menuItems.find((m) => m.id === it.menuItemId);
        if (menuDoc) {
          const nextStock = Math.max(0, menuDoc.stock - it.quantity);
          createBatch.update(doc(db, 'menuItems', menuDoc.id), {
            stock: nextStock,
            available: nextStock > 0 ? menuDoc.available : false,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await createBatch.commit();

      // Step 2: immediately mark paid and issue receipt invoice into caisse
      const orderObj: Order = {
        id: orderId,
        ...newOrderDoc,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const invoice = await handleMarkDeliveredAndPaid(
        orderObj,
        undefined,
        payload.paymentMethod
      );
      if (!invoice) return null;
      return {
        invoice,
        order: { ...orderObj, status: 'paid' },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
    }
  };

  const handleAdjustStock = async (item: MenuItem, delta: number, _reason: string) => {
    if (!staffUnlocked) return;
    const nextStock = Math.max(0, item.stock + delta);
    try {
      await updateDoc(doc(db, 'menuItems', item.id), {
        stock: nextStock,
        available: nextStock > 0 ? item.available : false,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleToggleItemAvailable = async (item: MenuItem) => {
    try {
      await updateDoc(doc(db, 'menuItems', item.id), {
        available: !item.available,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleSaveMenuItem = async (
    payload: DishFormPayload
  ): Promise<{ localImageOnly?: boolean; categoryFallback?: boolean }> => {
    const itemId = payload.id ? sanitizeId(payload.id) : `dish_${Date.now()}`;
    const imageId = payload.uploadedImage ? sanitizeId(`img_${itemId}_${Date.now()}`) : null;
    let finalImageUrl = payload.imageUrl?.trim() || undefined;

    if (payload.uploadedImage && imageId) {
      setCachedDishImage(imageId, payload.uploadedImage.dataUrl);
      finalImageUrl = makeDishImageRef(imageId);
    }

    const desiredCategory = payload.category.trim().slice(0, 40) || 'Plats';
    const isCustomCategory = !isBaseMenuCategory(desiredCategory);
    const baseCategory = getBaseCategoryForLabel(desiredCategory, categories);

    const buildMenuDoc = (categoryValue: string): Record<string, unknown> => {
      const docObj: Record<string, unknown> = {
        name: payload.name.slice(0, 80),
        category: categoryValue,
        price: payload.price,
        stock: payload.stock,
        lowStockThreshold: payload.lowStockThreshold,
        unit: payload.unit.slice(0, 20),
        prepMinutes: payload.prepMinutes,
        available: payload.available,
        updatedAt: serverTimestamp(),
      };
      if (payload.description) {
        docObj.description = payload.description.slice(0, 240);
      }
      if (finalImageUrl) {
        docObj.imageUrl = finalImageUrl.slice(0, 500);
      }
      return docObj;
    };

    const recordCustomLabel = () => {
      if (isCustomCategory) {
        saveDishCategoryLabel(itemId, desiredCategory);
        setDishCategoryLabels((prev) => ({ ...prev, [itemId]: desiredCategory }));
      } else {
        saveDishCategoryLabel(itemId, '');
        setDishCategoryLabels((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
      }
    };

    try {
      const batch = writeBatch(db);
      if (payload.uploadedImage && imageId) {
        batch.set(doc(db, 'menuImages', imageId), {
          dataUrl: payload.uploadedImage.dataUrl,
          mimeType: payload.uploadedImage.mimeType,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'menuItems', itemId), buildMenuDoc(desiredCategory));
      await batch.commit();
      recordCustomLabel();
      return {};
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('permission')) {
        let localImageOnly = false;
        let categoryFallback = false;
        const safeCategory = isCustomCategory ? baseCategory : desiredCategory;
        if (isCustomCategory) categoryFallback = true;
        if (payload.uploadedImage && imageId) localImageOnly = true;

        try {
          await setDoc(doc(db, 'menuItems', itemId), buildMenuDoc(safeCategory));
          recordCustomLabel();
          return { localImageOnly, categoryFallback };
        } catch (fallbackErr) {
          if (payload.price > 10000) {
            throw new Error(
              'Les règles Firebase actuelles limitent le prix à 10 000. Déployez les règles Firestore mises à jour pour enregistrer des prix plus élevés en FCFA.'
            );
          }
          handleFirestoreError(fallbackErr, OperationType.WRITE, `menuItems/${itemId}`);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, `menuItems/${itemId}`);
    }
  };

  const handleDeleteMenuItem = async (item: MenuItem): Promise<{ archivedOnly?: boolean }> => {
    try {
      await deleteDoc(doc(db, 'menuItems', item.id));
      return {};
    } catch {
      try {
        await updateDoc(doc(db, 'menuItems', item.id), {
          available: false,
          stock: 0,
          updatedAt: serverTimestamp(),
        });
        return { archivedOnly: true };
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.UPDATE, `menuItems/${item.id}`);
      }
    }
  };

  const handleSaveTable = async (payload: TableFormPayload): Promise<string> => {
    const id = payload.id ? sanitizeId(payload.id) : `table_${Date.now()}`;
    const existingTable = tables.find((t) => t.id === id);
    try {
      await setDoc(doc(db, 'diningTables', id), {
        number: payload.number,
        name: payload.name.slice(0, 40),
        zone: payload.zone,
        seats: payload.seats,
        status: existingTable?.status || 'free',
        ...(existingTable?.currentOrderId ? { currentOrderId: existingTable.currentOrderId } : {}),
        updatedAt: serverTimestamp(),
      });
      if (hiddenTableIds.includes(id)) {
        const next = hiddenTableIds.filter((tid) => tid !== id);
        setHiddenTableIds(next);
        try {
          window.localStorage.setItem(HIDDEN_TABLES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `diningTables/${id}`);
    }
  };

  const handleDeleteTable = async (table: DiningTable): Promise<{ hiddenLocally?: boolean }> => {
    try {
      await deleteDoc(doc(db, 'diningTables', table.id));
      return {};
    } catch {
      const next = [...new Set([...hiddenTableIds, table.id])];
      setHiddenTableIds(next);
      try {
        window.localStorage.setItem(HIDDEN_TABLES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { hiddenLocally: true };
    }
  };

  const handleUpdateSettings = async (patch: Partial<RestaurantSettings>) => {
    try {
      await setDoc(doc(db, 'settings', 'main'), {
        ...settings,
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/main');
    }
  };

  const openGuestMenuForTable = (table?: DiningTable) => {
    setGuestTableId(table?.id || null);
    setGuestTableName(table?.name || null);
    setView('menu');
  };

  const activeView: AppView =
    staffRole === 'cashier' ? 'cashier' : view === 'menu' ? 'menu' : 'admin';

  // PUBLIC GUEST MENU (QR Table scan)
  if (!staffUnlocked) {
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
        <OfflineBanner />

        <header className="no-print sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[#E2E8F0]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setView('menu')}
              className="font-display text-xl sm:text-2xl font-semibold text-[#065F46] whitespace-nowrap shrink-0"
            >
              {settings.restaurantName}
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => setShowPasscodeModal(true)}
                className="min-h-[38px] px-4 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] transition-colors flex items-center gap-1.5 whitespace-nowrap shadow-sm"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Équipe</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <GuestMenuView
            menuItems={menuItems}
            tables={visibleTables}
            settings={settings}
            categories={syncedCategories}
            dishCategoryLabels={dishCategoryLabels}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            presetMode="dinein"
            loading={!dataLoaded}
            onSubmitOrder={handleGuestOrderSubmit}
            onCallWaiter={handleCallWaiter}
          />
        </main>

        {showPasscodeModal && (
          <PasscodeModal
            onClose={() => setShowPasscodeModal(false)}
            onSuccess={(role) => {
              setStaffRole(role);
              setShowPasscodeModal(false);
              setView(role === 'cashier' ? 'cashier' : 'admin');
              if (role === 'admin') {
                setAdminTab('orders');
              }
            }}
          />
        )}
      </div>
    );
  }

  // AUTHENTICATED STAFF / ADMIN (No cluttered Menu QR / Caissier / Cuisine pill bar)
  return (
    <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
      <OfflineBanner />

      <header className="no-print sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xl sm:text-2xl font-semibold text-[#065F46] whitespace-nowrap truncate">
              {settings.restaurantName}
            </span>
            {isOnline ? (
              <Wifi className="w-4 h-4 text-[#059669] shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-[#D97706] shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isAdmin && activeView === 'menu' && (
              <button
                type="button"
                onClick={() => {
                  setAdminTab('places');
                  setView('admin');
                }}
                className="min-h-[38px] px-4 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour Places &amp; QR</span>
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
              className={`min-h-[38px] px-3 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                soundEnabled
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  : 'border-[#E2E8F0] bg-white text-[#64748B]'
              }`}
              title={soundEnabled ? 'Alertes sonores activées' : 'Alertes sonores désactivées'}
              aria-label="Alertes nouvelles commandes"
            >
              {soundEnabled ? (
                <Bell className="w-4 h-4" />
              ) : (
                <BellOff className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{soundEnabled ? 'Alertes' : 'Muet'}</span>
            </button>
            <PWAInstallButton compact />
            <div className="hidden sm:block text-right">
              <div className="text-xs font-semibold text-[#1E293B]">Équipe</div>
              <div className="text-[10px] text-[#059669] font-medium">
                {staffRole ? ACCESS_ROLE_LABELS[staffRole] : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStaffRole(null)}
              className="min-h-[38px] min-w-[38px] rounded-full border border-[#E2E8F0] bg-white flex items-center justify-center text-[#64748B] hover:text-[#1E293B]"
              aria-label="Verrouiller"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Prominent live alert banner when a customer calls a waiter */}
      {waiterCallAlert && (
        <div className="no-print fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md bg-[#B45309] text-white rounded-3xl p-4 shadow-2xl border-2 border-[#FCD34D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0 animate-pulse">
              <BellRing className="w-5 h-5 text-[#FEF3C7]" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-[#FEF3C7]">
                Appel serveur !
              </p>
              <p className="text-sm font-semibold truncate">
                {waiterCallAlert.name} demande un serveur
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleDismissWaiterCall(waiterCallAlert)}
            className="min-h-[36px] px-4 rounded-full bg-white text-[#92400E] text-xs font-bold hover:bg-[#FFFBEB] shrink-0"
          >
            Compris
          </button>
        </div>
      )}

      {/* Prominent live alert banner when a new order arrives */}
      {newOrderAlert && !waiterCallAlert && (
        <div className="no-print fixed top-20 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md bg-[#065F46] text-white rounded-3xl p-4 shadow-2xl border-2 border-[#34D399] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0 animate-pulse">
              <Bell className="w-5 h-5 text-[#A7F3D0]" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-[#A7F3D0]">
                {newOrderAlert.count > 1
                  ? `${newOrderAlert.count} nouvelles commandes !`
                  : 'Nouvelle commande !'}
              </p>
              <p className="text-sm font-semibold truncate">
                {newOrderAlert.tableLabel} · {newOrderAlert.orderNumber} ·{' '}
                <span className="font-mono">
                  {formatMoney(newOrderAlert.total, settings.currency || 'XOF')}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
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
              className="min-h-[36px] px-3.5 rounded-full bg-white text-[#065F46] text-xs font-bold hover:bg-[#ECFDF5]"
            >
              Voir
            </button>
            <button
              type="button"
              onClick={() => setNewOrderAlert(null)}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              aria-label="Fermer l'alerte"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-12">
        {syncError && (
          <div className="mb-5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium px-4 py-3 rounded-2xl flex items-center justify-between gap-3">
            <span>{syncError}</span>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="underline font-semibold shrink-0"
            >
              Fermer
            </button>
          </div>
        )}
        {dataLoaded && menuItems.length === 0 && isAdmin && (
          <div className="mb-6 bg-white border border-[#A7F3D0] rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1E293B]">
                Configurez votre carte
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Ajoutez vos plats, vos tables et imprimez vos codes QR.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAdminTab('settings');
                  setView('admin');
                }}
                className="min-h-[42px] px-5 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-sm font-semibold hover:border-[#059669] hover:text-[#065F46] transition-colors"
              >
                Paramètres
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdminTab('inventory');
                  setView('admin');
                }}
                className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Plats &amp; Catégories</span>
              </button>
            </div>
          </div>
        )}

        {activeView === 'menu' && (
          <GuestMenuView
            menuItems={menuItems}
            tables={visibleTables}
            settings={settings}
            categories={syncedCategories}
            dishCategoryLabels={dishCategoryLabels}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            presetMode="dinein"
            loading={!dataLoaded}
            onSubmitOrder={handleGuestOrderSubmit}
            onCallWaiter={handleCallWaiter}
          />
        )}

        {activeView === 'cashier' && (
          <CashierView
            tables={visibleTables}
            menuItems={menuItems}
            categories={syncedCategories}
            dishCategoryLabels={dishCategoryLabels}
            orders={orders}
            invoices={invoices}
            settings={settings}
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
            tables={visibleTables}
            menuItems={menuItems}
            categories={syncedCategories}
            dishCategoryLabels={dishCategoryLabels}
            orders={orders}
            invoices={invoices}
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
            onMarkDeliveredAndPaid={handleMarkDeliveredAndPaid}
            onDirectCounterSale={handleDirectCounterSale}
            onCancelOrder={handleCancelOrder}
            onSyncPins={handleSyncPins}
            cloudConfigSynced={cloudConfigSynced}
            onViewReceipt={(invoice, order) => setReceiptView({ invoice, order })}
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
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RestaurantApp />
    </ErrorBoundary>
  );
}
