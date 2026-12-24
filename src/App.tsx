import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChefHat,
  Lock,
  LogOut,
  QrCode,
  Receipt,
  ShoppingBag,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
  increment,
} from 'firebase/firestore';
import type {
  AdminTab,
  AppView,
  DeliveryChannel,
  DiningTable,
  InventoryLog,
  Invoice,
  LoyaltyCustomer,
  MenuItem,
  Order,
  OrderItem,
  OrderSource,
  OrderStatus,
  PaidMethod,
  RestaurantSettings,
  Reward,
  StaffMember,
  StaffRole,
} from './types';
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeId,
  testConnection,
} from './lib/firebase';
import {
  computeTier,
  DEFAULT_SETTINGS,
  STARTER_DELIVERY_CHANNELS,
  STARTER_LOYALTY_CUSTOMERS,
  STARTER_MENU_ITEMS,
  STARTER_REWARDS,
  STARTER_TABLES,
} from './lib/constants';
import { playKitchenChime, requestNotificationPermission, sendKitchenPushNotification } from './lib/notifications';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { GuestMenuView } from './components/GuestMenuView';
import { CashierView } from './components/CashierView';
import { KitchenDisplayView } from './components/KitchenDisplayView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { ReceiptModal } from './components/ReceiptModal';
import { PasscodeModal } from './components/PasscodeModal';
import type { DishFormPayload } from './components/DishEditorModal';
import { makeDishImageRef, setCachedDishImage } from './lib/imageUtils';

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
    return { isMenuLink: false, tableId: null, tableName: null, mode: 'dinein' as const };
  }
  const params = new URLSearchParams(window.location.search);
  const isMenuLink = params.get('menu') === '1' || params.has('table');
  return {
    isMenuLink,
    tableId: params.get('table'),
    tableName: params.get('name'),
    mode: params.get('mode') === 'delivery' ? ('delivery' as const) : ('dinein' as const),
  };
}

function RestaurantApp() {
  const urlInit = useMemo(() => getInitialUrlParams(), []);

  const [staffUnlocked, setStaffUnlocked] = useState(false);
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);

  const [view, setView] = useState<AppView>(urlInit.isMenuLink ? 'menu' : 'cashier');
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [guestTableId, setGuestTableId] = useState<string | null>(urlInit.tableId);
  const [guestTableName, setGuestTableName] = useState<string | null>(urlInit.tableName);
  const [guestMode, setGuestMode] = useState<'dinein' | 'delivery'>(urlInit.mode);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<LoyaltyCustomer[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [deliveryChannels, setDeliveryChannels] = useState<DeliveryChannel[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_SETTINGS);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [receiptView, setReceiptView] = useState<{ invoice: Invoice; order?: Order } | null>(null);

  const isOnline = useOnlineStatus();
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const ordersHydratedRef = useRef(false);

  useEffect(() => {
    testConnection();
  }, []);

  const isAdmin = staffUnlocked;
  const canAccessStaffData = staffUnlocked;

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    const menuQuery = staffUnlocked
      ? query(collection(db, 'menuItems'), limit(120))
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
        query(collection(db, 'diningTables'), limit(60)),
        (snap) => {
          setTables(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DiningTable, 'id'>) })));
        },
        (err) => console.warn('Tables listener error:', err.message)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'main'),
        (snap) => {
          if (snap.exists()) {
            setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as RestaurantSettings) });
          }
        },
        () => {}
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [staffUnlocked]);

  useEffect(() => {
    if (!staffUnlocked) {
      setOrders([]);
      setInvoices([]);
      setCustomers([]);
      setRewards([]);
      setDeliveryChannels([]);
      setStaffMembers([]);
      setInventoryLogs([]);
      ordersHydratedRef.current = false;
      knownOrderIdsRef.current.clear();
      return;
    }

    const unsubscribers: Array<() => void> = [];

    if (staffUnlocked) {
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'orders'), limit(160)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
            if (ordersHydratedRef.current) {
              list.forEach((o) => {
                if (o.status === 'new' && !knownOrderIdsRef.current.has(o.id)) {
                  if (soundEnabled) playKitchenChime();
                  sendKitchenPushNotification(
                    `Commande ${o.orderNumber}`,
                    o.deliveryPlace || o.tableName || o.customerName || 'Caisse'
                  );
                }
              });
            }
            knownOrderIdsRef.current = new Set(list.map((o) => o.id));
            ordersHydratedRef.current = true;
            setOrders(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'invoices'), limit(140)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Invoice, 'id'>) }));
            list.sort((a, b) => {
              const ta = (a.issuedAt as { toMillis?: () => number })?.toMillis?.() || 0;
              const tb = (b.issuedAt as { toMillis?: () => number })?.toMillis?.() || 0;
              return tb - ta;
            });
            setInvoices(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'invoices')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'loyaltyCustomers'), limit(80)),
          (snap) => setCustomers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LoyaltyCustomer, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'loyaltyCustomers')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'rewards'), limit(40)),
          (snap) => setRewards(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reward, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'rewards')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'deliveryChannels'), limit(20)),
          (snap) => setDeliveryChannels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DeliveryChannel, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'deliveryChannels')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'staff'), limit(50)),
          (snap) => setStaffMembers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'staff')
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'inventoryLogs'), limit(40)),
          (snap) => {
            const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryLog, 'id'>) }));
            list.sort((a, b) => {
              const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
              const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() || 0;
              return tb - ta;
            });
            setInventoryLogs(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'inventoryLogs')
        )
      );
    }

    return () => unsubscribers.forEach((u) => u());
  }, [staffUnlocked, soundEnabled]);

  const handleLoadStarterData = async () => {
    if (!staffUnlocked || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      STARTER_MENU_ITEMS.forEach((item, idx) => {
        batch.set(doc(db, 'menuItems', `dish_${idx + 1}`), { ...item, updatedAt: serverTimestamp() });
      });
      STARTER_TABLES.forEach((table) => {
        batch.set(doc(db, 'diningTables', `table_${table.number}`), { ...table, updatedAt: serverTimestamp() });
      });
      STARTER_REWARDS.forEach((reward, idx) => {
        batch.set(doc(db, 'rewards', `reward_${idx + 1}`), { ...reward, updatedAt: serverTimestamp() });
      });
      STARTER_DELIVERY_CHANNELS.forEach((ch) => {
        batch.set(doc(db, 'deliveryChannels', sanitizeId(ch.name.toLowerCase())), { ...ch, updatedAt: serverTimestamp() });
      });
      STARTER_LOYALTY_CUSTOMERS.forEach((c) => {
        batch.set(doc(db, 'loyaltyCustomers', sanitizeId(c.memberCode)), { ...c, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      batch.set(doc(db, 'settings', 'main'), { ...DEFAULT_SETTINGS, updatedAt: serverTimestamp() });
      batch.set(doc(db, 'staff', 'owner_main'), {
        displayName: 'Propriétaire',
        role: 'admin',
        station: 'Direction',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'starter-setup');
    } finally {
      setSeeding(false);
    }
  };

  const createOrder = async (payload: {
    source: OrderSource;
    table?: DiningTable;
    deliveryPlace?: string;
    items: OrderItem[];
    notes: string;
    customerId?: string;
    customerName?: string;
    discount: number;
    paymentMethod?: PaidMethod | 'unpaid';
  }): Promise<{ orderId: string; orderNumber: string; orderData: Order } | null> => {
    const orderId = `ord_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const orderNumber = makeOrderNumber();
    const subtotal = payload.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const taxRate = settings.taxRate / 100;
    const taxAmount = Number(((subtotal * taxRate) / (1 + taxRate)).toFixed(2));
    const discount = Math.max(0, Math.min(subtotal, payload.discount));
    const total = Number(Math.max(0, subtotal - discount).toFixed(2));

    const newOrderDoc = {
      orderNumber,
      source: payload.source,
      ...(payload.table ? { tableId: payload.table.id, tableName: payload.table.name } : {}),
      ...(payload.deliveryPlace ? { deliveryPlace: payload.deliveryPlace.slice(0, 140) } : {}),
      ...(payload.customerName ? { customerName: payload.customerName.slice(0, 80) } : {}),
      ...(payload.customerId ? { customerId: payload.customerId } : {}),
      status: 'new' as OrderStatus,
      items: payload.items.slice(0, 30),
      subtotal: Number(subtotal.toFixed(2)),
      taxAmount,
      discount: Number(discount.toFixed(2)),
      total,
      paymentMethod: payload.paymentMethod || 'unpaid',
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
      return {
        orderId,
        orderNumber,
        orderData: { id: orderId, ...newOrderDoc, createdAt: new Date(), updatedAt: new Date() },
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
    }
  };

  const handleGuestOrderSubmit = async (payload: {
    mode: 'dinein' | 'delivery';
    table?: DiningTable;
    deliveryPlace: string;
    customerName: string;
    items: OrderItem[];
    paymentMethod: PaidMethod;
    notes: string;
  }): Promise<string | null> => {
    const res = await createOrder({
      source: payload.mode === 'dinein' && payload.table ? 'table' : 'kiosk',
      table: payload.table,
      deliveryPlace: payload.mode === 'delivery' ? payload.deliveryPlace : '',
      customerName: payload.customerName,
      items: payload.items,
      discount: 0,
      paymentMethod: payload.paymentMethod,
      notes: payload.notes,
    });
    return res ? res.orderNumber : null;
  };

  const handleUpdateOrderStatus = async (order: Order, status: OrderStatus) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), { status, updatedAt: serverTimestamp() });
      if (order.tableId) {
        if (status === 'ready') {
          batch.update(doc(db, 'diningTables', order.tableId), { status: 'bill', currentOrderId: order.id, updatedAt: serverTimestamp() });
        } else if (status === 'served' || status === 'paid' || status === 'cancelled') {
          batch.update(doc(db, 'diningTables', order.tableId), { status: 'free', currentOrderId: '', updatedAt: serverTimestamp() });
        }
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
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
      ...(order.deliveryPlace || order.tableName ? { tableName: (order.deliveryPlace || order.tableName || '').slice(0, 40) } : {}),
      subtotal: order.subtotal,
      taxAmount: order.taxAmount,
      discount: order.discount,
      total: order.total,
      paymentMethod: method,
      issuedBy: 'staff-passcode',
      issuedAt: serverTimestamp(),
    };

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
        batch.update(doc(db, 'diningTables', table.id), { status: 'free', currentOrderId: '', updatedAt: serverTimestamp() });
      }
      await batch.commit();
      return { id: invoiceId, ...invoicePayload, issuedAt: new Date() };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `invoices/${invoiceId}`);
    }
  };

  const handleAdjustStock = async (item: MenuItem, delta: number, reason: string) => {
    if (!staffUnlocked) return;
    const nextStock = Math.max(0, item.stock + delta);
    const logId = `log_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'menuItems', item.id), {
        stock: nextStock,
        available: nextStock > 0 ? item.available : false,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'inventoryLogs', logId), {
        itemId: item.id,
        itemName: item.name,
        delta,
        newStock: nextStock,
        reason: reason.slice(0, 120),
        updatedBy: 'staff-passcode',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `menuItems/${item.id}`);
    }
  };

  const handleToggleItemAvailable = async (item: MenuItem) => {
    try {
      await updateDoc(doc(db, 'menuItems', item.id), { available: !item.available, updatedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleSaveMenuItem = async (payload: DishFormPayload): Promise<{ localImageOnly?: boolean }> => {
    const itemId = payload.id ? sanitizeId(payload.id) : `dish_${Date.now()}`;
    const imageId = payload.uploadedImage ? sanitizeId(`img_${itemId}_${Date.now()}`) : null;
    let finalImageUrl = payload.imageUrl?.trim() || undefined;

    if (payload.uploadedImage && imageId) {
      setCachedDishImage(imageId, payload.uploadedImage.dataUrl);
      finalImageUrl = makeDishImageRef(imageId);
    }

    const menuDoc: Record<string, unknown> = {
      name: payload.name.slice(0, 80),
      category: payload.category,
      price: payload.price,
      stock: payload.stock,
      lowStockThreshold: payload.lowStockThreshold,
      unit: payload.unit.slice(0, 20),
      prepMinutes: payload.prepMinutes,
      available: payload.available,
      updatedAt: serverTimestamp(),
    };
    if (payload.description) {
      menuDoc.description = payload.description.slice(0, 240);
    }
    if (finalImageUrl) {
      menuDoc.imageUrl = finalImageUrl.slice(0, 500);
    }

    try {
      const batch = writeBatch(db);
      if (payload.uploadedImage && imageId) {
        batch.set(doc(db, 'menuImages', imageId), {
          dataUrl: payload.uploadedImage.dataUrl,
          mimeType: payload.uploadedImage.mimeType,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'menuItems', itemId), menuDoc);
      await batch.commit();
      return {};
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (payload.uploadedImage && imageId && msg.includes('permission')) {
        try {
          await setDoc(doc(db, 'menuItems', itemId), menuDoc);
          return { localImageOnly: true };
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.WRITE, `menuItems/${itemId}`);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, `menuItems/${itemId}`);
    }
  };

  const handleAddCustomer = async (displayName: string, memberCode: string, _phone?: string) => {
    const id = sanitizeId(memberCode);
    try {
      await setDoc(doc(db, 'loyaltyCustomers', id), {
        displayName: displayName.slice(0, 80),
        memberCode,
        points: 0,
        visits: 0,
        tier: 'Bronze',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `loyaltyCustomers/${id}`);
    }
  };

  const handleAddReward = async (reward: Omit<Reward, 'id' | 'updatedAt'>) => {
    const id = `reward_${Date.now()}`;
    try {
      await setDoc(doc(db, 'rewards', id), { ...reward, updatedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rewards/${id}`);
    }
  };

  const handleBonusPoints = async (customer: LoyaltyCustomer, pts: number) => {
    const nextPts = Math.max(0, customer.points + pts);
    try {
      await updateDoc(doc(db, 'loyaltyCustomers', customer.id), {
        points: nextPts,
        tier: computeTier(nextPts),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `loyaltyCustomers/${customer.id}`);
    }
  };

  const handleUpdateDeliveryChannel = async (channel: DeliveryChannel, patch: Partial<DeliveryChannel>) => {
    try {
      await updateDoc(doc(db, 'deliveryChannels', channel.id), { ...patch, updatedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `deliveryChannels/${channel.id}`);
    }
  };

  const handleCreateDeliveryOrder = async (source: OrderSource, customerName: string, itemId: string, qty: number) => {
    const dish = menuItems.find((m) => m.id === itemId);
    if (!dish) return;
    const result = await createOrder({
      source,
      deliveryPlace: `${source} · ${customerName}`,
      items: [{ menuItemId: dish.id, name: dish.name, price: dish.price, quantity: qty }],
      notes: '',
      customerName,
      discount: 0,
      paymentMethod: 'online',
    });
    if (!result) return;
    const ch = deliveryChannels.find((c) => c.id === source);
    if (ch) {
      try {
        await updateDoc(doc(db, 'deliveryChannels', ch.id), {
          ordersCount: increment(1),
          revenue: increment(result.orderData.total),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `deliveryChannels/${ch.id}`);
      }
    }
  };

  const handleUpsertStaffMember = async (uid: string, displayName: string, role: StaffRole, active: boolean, _email?: string) => {
    const cleanUid = sanitizeId(uid);
    try {
      await setDoc(doc(db, 'staff', cleanUid), {
        displayName: displayName.slice(0, 80),
        role,
        active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staff/${cleanUid}`);
    }
  };

  const handleUpdateSettings = async (patch: Partial<RestaurantSettings>) => {
    try {
      await setDoc(doc(db, 'settings', 'main'), { ...settings, ...patch, updatedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/main');
    }
  };

  const openGuestMenuForTable = (table?: DiningTable) => {
    setGuestTableId(table?.id || null);
    setGuestTableName(table?.name || null);
    setGuestMode(table ? 'dinein' : 'delivery');
    setView('menu');
  };

  const liveOrdersCount = orders.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).length;
  const activeKitchenCount = orders.filter((o) => ['new', 'preparing'].includes(o.status)).length;

  // PUBLIC GUEST MENU (Phones / Tablets / QR)
  if (!canAccessStaffData) {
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
            tables={tables}
            settings={settings}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            presetMode={guestMode}
            onSubmitOrder={handleGuestOrderSubmit}
          />
        </main>

        {showPasscodeModal && (
          <PasscodeModal
            onClose={() => setShowPasscodeModal(false)}
            onSuccess={() => {
              setStaffUnlocked(true);
              setShowPasscodeModal(false);
              if (!urlInit.isMenuLink) {
                setView('cashier');
              }
            }}
          />
        )}
      </div>
    );
  }

  // AUTHENTICATED STAFF / ADMIN (Frosted White + Emerald)
  const navItems: Array<{ id: AppView; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'menu', label: 'Menu QR', icon: <QrCode className="w-4 h-4" /> },
    { id: 'cashier', label: 'Caissier', icon: <Receipt className="w-4 h-4" />, badge: liveOrdersCount || undefined },
    { id: 'kitchen', label: 'Cuisine', icon: <ChefHat className="w-4 h-4" />, badge: activeKitchenCount || undefined },
    { id: 'admin', label: 'Admin', icon: <BarChart3 className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
      <OfflineBanner />

      <header className="no-print sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xl sm:text-2xl font-semibold text-[#065F46] whitespace-nowrap">
              {settings.restaurantName}
            </span>
            {isOnline ? (
              <Wifi className="w-4 h-4 text-[#059669] shrink-0" />
            ) : (
              <WifiOff className="w-4 h-4 text-[#D97706] shrink-0" />
            )}
          </div>

          <nav className="hidden lg:flex items-center gap-1 bg-[#F1F5F9] p-1 rounded-full">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`min-h-[38px] px-4 rounded-full text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-all ${
                    active
                      ? 'bg-[#059669] text-white shadow-sm'
                      : 'text-[#475569] hover:text-[#065F46]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className={`font-mono tabular-nums ${active ? 'text-[#D1FAE5]' : 'text-[#059669]'}`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <div className="hidden sm:block text-right">
              <div className="text-xs font-semibold text-[#1E293B]">Équipe</div>
              <div className="text-[10px] text-[#059669] font-medium">Admin</div>
            </div>
            <button
              type="button"
              onClick={() => setStaffUnlocked(false)}
              className="min-h-[38px] min-w-[38px] rounded-full border border-[#E2E8F0] bg-white flex items-center justify-center text-[#64748B] hover:text-[#1E293B]"
              aria-label="Verrouiller"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-12">
        {dataLoaded && menuItems.length === 0 && isAdmin && (
          <div className="mb-6 bg-white border border-[#A7F3D0] rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
            <h2 className="font-display text-xl font-semibold text-[#1E293B]">
              Carte vide
            </h2>
            <button
              type="button"
              disabled={seeding}
              onClick={handleLoadStarterData}
              className="min-h-[44px] px-6 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{seeding ? 'Chargement...' : 'Charger le menu'}</span>
            </button>
          </div>
        )}

        {view === 'menu' && (
          <GuestMenuView
            menuItems={menuItems}
            tables={tables}
            settings={settings}
            presetTableId={guestTableId}
            presetTableName={guestTableName}
            presetMode={guestMode}
            onSubmitOrder={handleGuestOrderSubmit}
          />
        )}

        {view === 'cashier' && (
          <CashierView
            tables={tables}
            orders={orders}
            settings={settings}
            onUpdateStatus={handleUpdateOrderStatus}
            onMarkDeliveredAndPaid={handleMarkDeliveredAndPaid}
            onOpenQrHub={() => {
              setAdminTab('qr');
              setView('admin');
            }}
            onViewReceipt={(invoice, order) => setReceiptView({ invoice, order })}
          />
        )}

        {view === 'kitchen' && (
          <KitchenDisplayView
            orders={orders}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            onEnablePush={async () => {
              await requestNotificationPermission();
              playKitchenChime();
            }}
            onUpdateStatus={handleUpdateOrderStatus}
          />
        )}

        {view === 'admin' && (
          <AdminDashboardView
            tab={adminTab}
            onTabChange={setAdminTab}
            tables={tables}
            menuItems={menuItems}
            orders={orders}
            invoices={invoices}
            customers={customers}
            rewards={rewards}
            deliveryChannels={deliveryChannels}
            staffMembers={staffMembers}
            inventoryLogs={inventoryLogs}
            settings={settings}
            isAdmin={isAdmin}
            onOpenGuestMenu={openGuestMenuForTable}
            onAdjustStock={handleAdjustStock}
            onToggleItemAvailable={handleToggleItemAvailable}
            onSaveMenuItem={handleSaveMenuItem}
            onAddCustomer={handleAddCustomer}
            onAddReward={handleAddReward}
            onBonusPoints={handleBonusPoints}
            onUpdateDeliveryChannel={handleUpdateDeliveryChannel}
            onCreateDeliveryOrder={handleCreateDeliveryOrder}
            onUpsertStaffMember={handleUpsertStaffMember}
            onUpdateSettings={handleUpdateSettings}
            onViewReceipt={(invoice, order) => setReceiptView({ invoice, order })}
          />
        )}
      </main>

      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] grid grid-cols-4 pb-safe">
        {navItems.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`min-h-[58px] flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors ${
                active ? 'text-[#059669]' : 'text-[#64748B]'
              }`}
            >
              {item.icon}
              <span>
                {item.label}
                {item.badge !== undefined ? ` (${item.badge})` : ''}
              </span>
            </button>
          );
        })}
      </nav>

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
