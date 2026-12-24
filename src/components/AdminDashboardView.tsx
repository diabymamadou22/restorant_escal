import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Ban,
  CheckCircle2,
  Clock,
  FileBarChart2,
  KeyRound,
  Loader2,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Settings as SettingsIcon,
  ShoppingBag,
  Store,
  Trash2,
  Utensils,
} from 'lucide-react';
import type {
  AccessRole,
  AdminTab,
  BaseMenuCategory,
  CurrencyCode,
  DiningTable,
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import {
  formatMoney,
  formatTime,
  PAYMENT_LABELS,
} from '../lib/constants';
import { getDishDisplayCategory, type CategoryItem } from '../lib/categories';
import {
  DEFAULT_CASHIER_PIN,
  isUsingDefaultPin,
  setRolePasscode,
} from '../lib/passcodes';
import { CategoriesManager } from './CategoriesManager';
import { CounterSaleModal } from './CounterSaleModal';
import { DishEditorModal, type DishFormPayload } from './DishEditorModal';
import { DishImage } from './DishImage';
import { QrCodeHub, type TableFormPayload } from './QrCodeHub';
import { RapportZModal } from './RapportZModal';
import { SalesAnalyticsChart } from './SalesAnalyticsChart';

interface AdminDashboardViewProps {
  tab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  tables: DiningTable[];
  menuItems: MenuItem[];
  categories: CategoryItem[];
  dishCategoryLabels: Record<string, string>;
  orders: Order[];
  invoices: Invoice[];
  settings: RestaurantSettings;
  onOpenGuestMenu: (table?: DiningTable) => void;
  onAdjustStock: (item: MenuItem, delta: number, reason: string) => Promise<void>;
  onToggleItemAvailable: (item: MenuItem) => Promise<void>;
  onSaveMenuItem: (
    payload: DishFormPayload
  ) => Promise<{ localImageOnly?: boolean; categoryFallback?: boolean }>;
  onDeleteMenuItem: (item: MenuItem) => Promise<{ archivedOnly?: boolean }>;
  onAddCategory: (cat: CategoryItem) => void;
  onRenameCategory: (
    cat: CategoryItem,
    newLabel: string,
    newBase: BaseMenuCategory
  ) => void;
  onDeleteCategory: (cat: CategoryItem) => void;
  onSaveTable: (payload: TableFormPayload) => Promise<string>;
  onDeleteTable: (table: DiningTable) => Promise<{ hiddenLocally?: boolean }>;
  onUpdateSettings: (patch: Partial<RestaurantSettings>) => Promise<void>;
  onMarkDeliveredAndPaid: (
    order: Order,
    table: DiningTable | undefined,
    method: PaidMethod
  ) => Promise<Invoice | null>;
  onDirectCounterSale: (payload: {
    items: OrderItem[];
    customerName: string;
    notes: string;
    paymentMethod: PaidMethod;
  }) => Promise<{ invoice: Invoice; order: Order } | null>;
  onCancelOrder: (order: Order) => Promise<void>;
  onSyncPins?: (role: AccessRole, newPin: string) => Promise<boolean>;
  cloudConfigSynced?: boolean;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
}

const ADMIN_TABS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
  { id: 'orders', label: 'Commandes', icon: <Receipt className="w-4 h-4" /> },
  { id: 'places', label: 'Places & QR', icon: <QrCode className="w-4 h-4" /> },
  { id: 'inventory', label: 'Plats & Catégories', icon: <ShoppingBag className="w-4 h-4" /> },
  { id: 'settings', label: 'Paramètres', icon: <SettingsIcon className="w-4 h-4" /> },
];

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  const maybe = value as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') return maybe.toDate();
  return null;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  tab,
  onTabChange,
  tables,
  menuItems,
  categories,
  dishCategoryLabels,
  orders,
  invoices,
  settings,
  onOpenGuestMenu,
  onAdjustStock,
  onToggleItemAvailable,
  onSaveMenuItem,
  onDeleteMenuItem,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  onSaveTable,
  onDeleteTable,
  onUpdateSettings,
  onMarkDeliveredAndPaid,
  onDirectCounterSale,
  onCancelOrder,
  onSyncPins,
  cloudConfigSynced = false,
  onViewReceipt,
}) => {
  const currency = settings.currency || 'XOF';

  // Commandes state
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [counterModalOpen, setCounterModalOpen] = useState(false);
  const [rapportZOpen, setRapportZOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'table' | 'counter'>('all');

  // Plats & Catégories state
  const [dishFilter, setDishFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [dishSearch, setDishSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [confirmDeleteDishId, setConfirmDeleteDishId] = useState<string | null>(null);
  const [dishNotice, setDishNotice] = useState<string | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  // Paramètres form state
  const [restName, setRestName] = useState(settings.restaurantName);
  const [restCurrency, setRestCurrency] = useState<CurrencyCode>(settings.currency || 'XOF');
  const [restTax, setRestTax] = useState(String(settings.taxRate ?? 0));
  const [restAddress, setRestAddress] = useState(settings.address || '');
  const [restWifi, setRestWifi] = useState(settings.wifiName || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (savingSettings) return;
    setRestName(settings.restaurantName);
    setRestCurrency(settings.currency || 'XOF');
    setRestTax(String(settings.taxRate ?? 0));
    setRestAddress(settings.address || '');
    setRestWifi(settings.wifiName || '');
  }, [
    settings.restaurantName,
    settings.currency,
    settings.taxRate,
    settings.address,
    settings.wifiName,
    savingSettings,
  ]);

  // PIN updater state
  const [adminPinInput, setAdminPinInput] = useState('');
  const [cashierPinInput, setCashierPinInput] = useState('');
  const [pinFeedback, setPinFeedback] = useState<Record<AccessRole, { type: 'ok' | 'err'; text: string } | null>>({
    admin: null,
    cashier: null,
  });
  const [cashierIsDefault, setCashierIsDefault] = useState(() => isUsingDefaultPin('cashier'));

  const paidOrderIds = useMemo(
    () => new Set(invoices.map((inv) => inv.orderId)),
    [invoices]
  );

  const pendingOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id)
        )
        .sort((a, b) => {
          const ta = toDate(a.createdAt)?.getTime() || 0;
          const tb = toDate(b.createdAt)?.getTime() || 0;
          return ta - tb;
        }),
    [orders, paidOrderIds]
  );

  const ordersById = useMemo(() => {
    const map = new Map<string, Order>();
    orders.forEach((o) => map.set(o.id, o));
    return map;
  }, [orders]);

  const caisseStats = useMemo(() => {
    const now = new Date();
    let todayTable = 0;
    let todayCounter = 0;
    let allTimeTotal = 0;
    invoices.forEach((inv) => {
      allTimeTotal += inv.total || 0;
      const d = toDate(inv.issuedAt);
      if (d && isSameDay(d, now)) {
        if (inv.source === 'table') todayTable += inv.total || 0;
        else todayCounter += inv.total || 0;
      }
    });
    const pendingTotal = pendingOrders.reduce((s, o) => s + (o.total || 0), 0);
    return {
      todayTotal: todayTable + todayCounter,
      todayTable,
      todayCounter,
      allTimeTotal,
      pendingTotal,
    };
  }, [invoices, pendingOrders]);

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        if (historyFilter === 'table') return inv.source === 'table';
        if (historyFilter === 'counter') return inv.source !== 'table';
        return true;
      }),
    [invoices, historyFilter]
  );

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    return menuItems
      .filter((item) => {
        if (dishFilter === 'active' && !item.available) return false;
        if (dishFilter === 'archived' && item.available) return false;
        if (!q) return true;
        const cat = getDishDisplayCategory(item, dishCategoryLabels).toLowerCase();
        return item.name.toLowerCase().includes(q) || cat.includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [menuItems, dishFilter, dishSearch, dishCategoryLabels]);

  const handleValidateOrder = async (order: Order, method: PaidMethod) => {
    if (busyKey) return;
    setOrderNotice(null);
    setBusyKey(`${order.id}:${method}`);
    try {
      const matchedTable = order.tableId
        ? tables.find((t) => t.id === order.tableId)
        : undefined;
      const invoice = await onMarkDeliveredAndPaid(order, matchedTable, method);
      if (invoice) {
        setOrderNotice({
          type: 'ok',
          text: `Commande ${order.orderNumber} validée et déplacée dans l’historique.`,
        });
        onViewReceipt(invoice, { ...order, status: 'paid', paymentMethod: method });
      }
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : "Impossible de valider le paiement de cette commande.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelOrderConfirm = async (order: Order) => {
    if (cancellingId) return;
    setOrderNotice(null);
    setCancellingId(order.id);
    try {
      await onCancelOrder(order);
      setConfirmCancelId(null);
      setOrderNotice({
        type: 'ok',
        text: `Commande ${order.orderNumber} annulée · stock remis à jour.`,
      });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : "Impossible d'annuler cette commande.",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleDishSave = async (payload: DishFormPayload) => {
    const res = await onSaveMenuItem(payload);
    setEditorOpen(false);
    setEditingDish(null);
    if (res.localImageOnly || res.categoryFallback) {
      const notes: string[] = [];
      if (res.localImageOnly) notes.push('photo enregistrée localement sur cet appareil');
      if (res.categoryFallback) notes.push('catégorie associée sur cet appareil');
      setDishNotice(`Plat enregistré (${notes.join(', ')}).`);
    } else {
      setDishNotice('Plat enregistré.');
    }
  };

  const handleDishDelete = async (item: MenuItem) => {
    const res = await onDeleteMenuItem(item);
    setConfirmDeleteDishId(null);
    setDishNotice(
      res.archivedOnly
        ? `« ${item.name} » a été archivé (masqué du menu client).`
        : `« ${item.name} » a été supprimé.`
    );
  };

  const handleQuickAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = quickName.trim();
    const parsedPrice = Number(quickPrice.replace(/\s+/g, '').replace(',', '.'));
    if (!cleanName || !Number.isFinite(parsedPrice) || parsedPrice < 0) return;
    const chosenCat = quickCategory || categories[0]?.label || 'Plats';
    setQuickSaving(true);
    try {
      await onSaveMenuItem({
        name: cleanName.slice(0, 80),
        category: chosenCat,
        price: currency === 'XOF' ? Math.round(parsedPrice) : Number(parsedPrice.toFixed(2)),
        stock: 99,
        lowStockThreshold: 5,
        unit: 'portions',
        prepMinutes: 10,
        description: '',
        available: true,
      });
      setQuickName('');
      setQuickPrice('');
      setDishNotice(`« ${cleanName} » ajouté à la carte !`);
    } catch (err) {
      setDishNotice(
        err instanceof Error ? err.message : "Impossible d'ajouter ce plat."
      );
    } finally {
      setQuickSaving(false);
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = restName.trim();
    if (!cleanName) {
      setSettingsMsg({ type: 'err', text: 'Indiquez le nom du restaurant.' });
      return;
    }
    const parsedTax = Number(restTax);
    if (Number.isNaN(parsedTax) || parsedTax < 0 || parsedTax > 50) {
      setSettingsMsg({ type: 'err', text: 'La TVA doit être comprise entre 0 et 50 %.' });
      return;
    }
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      await onUpdateSettings({
        restaurantName: cleanName.slice(0, 60),
        currency: restCurrency,
        taxRate: parsedTax,
        address: restAddress.trim().slice(0, 120),
        wifiName: restWifi.trim().slice(0, 60),
      });
      setSettingsMsg({ type: 'ok', text: 'Paramètres enregistrés.' });
    } catch (err) {
      setSettingsMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdatePin = async (role: AccessRole, value: string) => {
    const clean = value.trim();
    if (!/^\d{5}$/.test(clean)) {
      setPinFeedback((prev) => ({
        ...prev,
        [role]: { type: 'err', text: 'Le code doit contenir exactement 5 chiffres.' },
      }));
      return;
    }
    try {
      setRolePasscode(role, clean);
      const synced = onSyncPins ? await onSyncPins(role, clean) : false;
      if (role === 'admin') setAdminPinInput('');
      if (role === 'cashier') {
        setCashierPinInput('');
        setCashierIsDefault(false);
      }
      setPinFeedback((prev) => ({
        ...prev,
        [role]: {
          type: 'ok',
          text: synced
            ? 'Code PIN mis à jour et synchronisé sur tous vos appareils.'
            : 'Code PIN mis à jour sur cet appareil.',
        },
      }));
    } catch (err) {
      setPinFeedback((prev) => ({
        ...prev,
        [role]: {
          type: 'err',
          text: err instanceof Error ? err.message : 'Erreur lors du changement de code.',
        },
      }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Admin header & 5-tab bar */}
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1E293B]">
            Administration
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Gérez vos commandes, vos plats, vos tables, vos codes QR et vos paramètres.
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {ADMIN_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={`min-h-[42px] px-4 rounded-full text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#059669] text-white shadow-sm'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669] hover:text-[#065F46]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.id === 'orders' && pendingOrders.length > 0 && (
                  <span
                    className={`font-mono tabular-nums px-1.5 py-0.5 rounded-full text-[11px] ${
                      active ? 'bg-white/20 text-white' : 'bg-[#ECFDF5] text-[#059669]'
                    }`}
                  >
                    {pendingOrders.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: COMMANDES & CAISSE */}
      {tab === 'orders' && (
        <div className="space-y-6">
          {/* Action header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#64748B]">
              Les commandes <strong className="text-[#065F46]">Tables (QR)</strong> attendent votre validation ; les ventes <strong className="text-[#92400E]">Comptoir</strong> sont encaissées directement.
            </p>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              <button
                type="button"
                onClick={() => setRapportZOpen(true)}
                className="min-h-[44px] px-4 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-sm font-semibold hover:border-[#059669] hover:text-[#065F46] transition-colors flex items-center justify-center gap-2"
              >
                <FileBarChart2 className="w-4 h-4 text-[#059669]" />
                <span>Rapport Z</span>
              </button>
              <button
                type="button"
                onClick={() => setCounterModalOpen(true)}
                className="min-h-[44px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                <Store className="w-4 h-4" />
                <Plus className="w-4 h-4 -ml-1" />
                <span>Vente directe · Comptoir</span>
              </button>
            </div>
          </div>

          {/* Separated Caisse KPI strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
              <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5 text-[#059669]" />
                Tables (QR) · jour
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-[#065F46] tabular-nums mt-1">
                {formatMoney(caisseStats.todayTable, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
              <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-[#D97706]" />
                Comptoir · jour
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-[#B45309] tabular-nums mt-1">
                {formatMoney(caisseStats.todayCounter, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
              <p className="text-xs font-semibold text-[#64748B]">Caisse du jour</p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-[#1E293B] tabular-nums mt-1">
                {formatMoney(caisseStats.todayTotal, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
              <p className="text-xs font-semibold text-[#64748B]">
                En attente QR ({pendingOrders.length})
              </p>
              <p className="font-mono text-xl sm:text-2xl font-bold text-[#D97706] tabular-nums mt-1">
                {formatMoney(caisseStats.pendingTotal, currency)}
              </p>
            </div>
          </div>

          <SalesAnalyticsChart invoices={invoices} currency={currency} />

          {orderNotice && (
            <div
              className={`text-xs font-medium px-4 py-3 rounded-2xl flex items-center justify-between gap-2 border ${
                orderNotice.type === 'ok'
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <span>{orderNotice.text}</span>
              <button
                type="button"
                onClick={() => setOrderNotice(null)}
                className="underline font-semibold shrink-0"
              >
                Fermer
              </button>
            </div>
          )}

          {/* Pending QR table orders */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#065F46] flex items-center gap-2">
              <QrCode className="w-4 h-4" />
              Commandes à table (QR) en attente · {pendingOrders.length}
            </h2>

            {pendingOrders.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-3xl p-8 text-center">
                <p className="font-display text-lg font-semibold text-[#1E293B]">
                  Aucune commande en attente
                </p>
                <p className="text-xs text-[#64748B] mt-1">
                  Les commandes scannées depuis vos tables s’affichent ici en direct.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {pendingOrders.map((order) => {
                  const created = toDate(order.createdAt);
                  const tableLabel = order.tableName || order.deliveryPlace || 'Comptoir';
                  const isOrderBusy = busyKey?.startsWith(`${order.id}:`) || false;

                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-[#E2E8F0] rounded-3xl p-5 flex flex-col justify-between gap-4 shadow-sm"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#065F46] text-white text-xs font-semibold">
                              <Utensils className="w-3.5 h-3.5" />
                              {tableLabel}
                            </span>
                            <span className="font-mono text-sm font-semibold text-[#1E293B]">
                              {order.orderNumber}
                            </span>
                          </div>
                          {created && (
                            <span className="inline-flex items-center gap-1 text-xs text-[#64748B] font-mono tabular-nums">
                              <Clock className="w-3.5 h-3.5" />
                              {formatTime(created)}
                            </span>
                          )}
                        </div>

                        {order.customerName && (
                          <p className="text-xs text-[#475569]">
                            Client : <strong className="text-[#1E293B]">{order.customerName}</strong>
                          </p>
                        )}

                        <ul className="divide-y divide-[#F1F5F9] border-t border-b border-[#F1F5F9] py-1">
                          {order.items.map((item, idx) => (
                            <li
                              key={`${item.menuItemId}-${idx}`}
                              className="py-1.5 flex items-baseline justify-between gap-3 text-sm"
                            >
                              <span className="text-[#1E293B]">
                                <strong className="font-mono text-[#059669] mr-1.5">
                                  {item.quantity}×
                                </strong>
                                {item.name}
                              </span>
                              <span className="font-mono text-xs text-[#475569] tabular-nums shrink-0">
                                {formatMoney(item.price * item.quantity, currency)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {order.notes && (
                          <p className="text-xs bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-3 py-2">
                            Note : {order.notes}
                          </p>
                        )}

                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs text-[#64748B]">
                            Paiement : <strong className="text-[#1E293B]">Espèces</strong>
                          </span>
                          <span className="font-mono text-xl font-bold text-[#065F46] tabular-nums">
                            {formatMoney(order.total, currency)}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-[#F1F5F9]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                            Encaisser &amp; reçu
                          </span>
                          {confirmCancelId === order.id ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={cancellingId === order.id}
                                onClick={() => void handleCancelOrderConfirm(order)}
                                className="px-2.5 py-1 rounded-full bg-[#DC2626] text-white text-[11px] font-semibold hover:bg-[#B91C1C] disabled:opacity-60"
                              >
                                {cancellingId === order.id ? '…' : 'Confirmer'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(null)}
                                className="px-2.5 py-1 rounded-full border border-[#CBD5E1] bg-white text-[#475569] text-[11px] font-semibold"
                              >
                                Non
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isOrderBusy}
                              onClick={() => setConfirmCancelId(order.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2] transition-colors shrink-0"
                            >
                              <Ban className="w-3 h-3" />
                              <span>Annuler</span>
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isOrderBusy}
                          onClick={() => void handleValidateOrder(order, 'cash')}
                          className="w-full min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          {busyKey === `${order.id}:cash` ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>Valider &amp; Encaisser (Espèces)</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Paid / Delivered history */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[#475569]">
                Historique payé &amp; livré ({filteredInvoices.length}) · Total {formatMoney(caisseStats.allTimeTotal, currency)}
              </h2>
              <div className="flex items-center gap-1.5">
                {([
                  { id: 'all', label: 'Toutes' },
                  { id: 'table', label: 'Tables (QR)' },
                  { id: 'counter', label: 'Comptoir' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                      historyFilter === f.id
                        ? 'bg-[#065F46] text-white'
                        : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredInvoices.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-3xl p-8 text-center text-xs text-[#64748B]">
                Aucune commande encaissée dans cette catégorie.
              </div>
            ) : (
              <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Reçu</th>
                        <th className="py-3 px-4">Table / Place</th>
                        <th className="py-3 px-4">Paiement</th>
                        <th className="py-3 px-4">Heure</th>
                        <th className="py-3 px-4 text-right">Montant</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9] text-sm">
                      {filteredInvoices.map((inv) => {
                        const d = toDate(inv.issuedAt);
                        const linkedOrder = ordersById.get(inv.orderId);
                        const isTable = inv.source === 'table';
                        return (
                          <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                  isTable
                                    ? 'bg-[#ECFDF5] text-[#065F46]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                {isTable ? 'QR Table' : 'Comptoir'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-xs font-semibold text-[#1E293B] whitespace-nowrap">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-3 px-4 text-xs font-medium text-[#1E293B] whitespace-nowrap">
                              {inv.tableName || 'Comptoir'}
                            </td>
                            <td className="py-3 px-4 text-xs text-[#475569] whitespace-nowrap">
                              {PAYMENT_LABELS[inv.paymentMethod]}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                              {d
                                ? `${d.toLocaleDateString('fr-FR')} ${formatTime(d)}`
                                : '—'}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs font-bold text-[#065F46] tabular-nums text-right whitespace-nowrap">
                              {formatMoney(inv.total, currency)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onViewReceipt(inv, linkedOrder)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:border-[#059669] hover:text-[#065F46] transition-colors"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>Reçu</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: PLATS & CATEGORIES */}
      {tab === 'inventory' && (
        <div className="space-y-6">
          <CategoriesManager
            categories={categories}
            menuItems={menuItems}
            dishCategoryLabels={dishCategoryLabels}
            onAddCategory={onAddCategory}
            onRenameCategory={onRenameCategory}
            onDeleteCategory={onDeleteCategory}
          />

          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
                  Plats ({menuItems.length})
                </h2>
                <p className="text-xs text-[#64748B]">
                  Ajoutez vos plats avec nom, prix en FCFA, catégorie et photo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingDish(null);
                  setEditorOpen(true);
                }}
                className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shrink-0 shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter avec photo</span>
              </button>
            </div>

            {/* Instant 1-line Quick-Add dish form */}
            <form
              onSubmit={(e) => void handleQuickAddDish(e)}
              className="bg-white border border-[#A7F3D0] rounded-3xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 shadow-xs"
            >
              <input
                type="text"
                maxLength={80}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder="Nom du plat (ex : Poulet Yassa)"
                className="sm:col-span-5 min-h-[42px] px-4 rounded-xl border border-[#CBD5E1] text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
              <input
                type="text"
                inputMode="decimal"
                value={quickPrice}
                onChange={(e) => setQuickPrice(e.target.value)}
                placeholder={`Prix (${currency === 'XOF' ? 'FCFA' : currency})`}
                className="sm:col-span-2 min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] font-mono text-sm tabular-nums text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
              <select
                value={quickCategory || categories[0]?.label || 'Plats'}
                onChange={(e) => setQuickCategory(e.target.value)}
                className="sm:col-span-3 min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.label}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={quickSaving || !quickName.trim() || !quickPrice.trim()}
                className="sm:col-span-2 min-h-[42px] px-4 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {quickSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Ajouter</span>
              </button>
            </form>

            {dishNotice && (
              <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium px-4 py-3 rounded-2xl flex items-center justify-between gap-2">
                <span>{dishNotice}</span>
                <button
                  type="button"
                  onClick={() => setDishNotice(null)}
                  className="underline font-semibold shrink-0"
                >
                  Fermer
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  placeholder="Rechercher un plat ou une catégorie…"
                  className="w-full h-10 pl-10 pr-4 rounded-full border border-[#E2E8F0] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                />
              </div>
              <div className="flex items-center gap-1.5">
                {(['active', 'archived', 'all'] as const).map((f) => {
                  const labels = { active: 'Actifs', archived: 'Archivés', all: 'Tous' };
                  const active = dishFilter === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setDishFilter(f)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#065F46] text-white'
                          : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
                      }`}
                    >
                      {labels[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredDishes.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-3xl p-8 text-center text-xs text-[#64748B]">
                Aucun plat trouvé.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredDishes.map((item) => {
                  const catLabel = getDishDisplayCategory(item, dishCategoryLabels);
                  const isConfirming = confirmDeleteDishId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`bg-white border rounded-3xl overflow-hidden flex flex-col justify-between shadow-sm ${
                        item.available ? 'border-[#E2E8F0]' : 'border-[#E2E8F0] opacity-75'
                      }`}
                    >
                      <div>
                        <div className="aspect-[4/3] bg-[#F1F5F9] overflow-hidden relative">
                          <DishImage
                            src={item.imageUrl}
                            alt={item.name}
                            category={item.category}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-white/90 text-[#1E293B] text-[11px] font-semibold backdrop-blur-xs">
                            {catLabel}
                          </span>
                          {!item.available && (
                            <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[11px] font-semibold">
                              Archivé
                            </span>
                          )}
                        </div>
                        <div className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-semibold text-sm text-[#1E293B] leading-snug">
                              {item.name}
                            </h3>
                            <span className="font-mono text-sm font-bold text-[#065F46] tabular-nums whitespace-nowrap">
                              {formatMoney(item.price, currency)}
                            </span>
                          </div>
                          {item.description && (
                            <p className="text-xs text-[#64748B] line-clamp-2">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="px-4 pb-4 space-y-2.5">
                        {/* Stock stepper */}
                        <div className="flex items-center justify-between bg-[#F4F7F5] rounded-xl px-3 py-2">
                          <span className="text-xs font-medium text-[#475569]">
                            Stock :{' '}
                            <strong
                              className={`font-mono tabular-nums ${
                                item.stock <= item.lowStockThreshold
                                  ? 'text-[#DC2626]'
                                  : 'text-[#1E293B]'
                              }`}
                            >
                              {item.stock}
                            </strong>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void onAdjustStock(item, -1, 'Ajustement manuel')}
                              aria-label="Retirer 1"
                              className="w-7 h-7 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center text-[#475569] hover:border-[#059669]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onAdjustStock(item, 1, 'Ajustement manuel')}
                              aria-label="Ajouter 1"
                              className="w-7 h-7 rounded-lg bg-white border border-[#E2E8F0] flex items-center justify-center text-[#475569] hover:border-[#059669]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Actions */}
                        {isConfirming ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleDishDelete(item)}
                              className="flex-1 min-h-[36px] rounded-xl bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#B91C1C]"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDishId(null)}
                              className="flex-1 min-h-[36px] rounded-xl border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDish(item);
                                setEditorOpen(true);
                              }}
                              className="flex-1 min-h-[36px] rounded-xl border border-[#CBD5E1] bg-white text-[#1E293B] text-xs font-semibold hover:border-[#059669] hover:text-[#065F46] flex items-center justify-center gap-1"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Modifier</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleItemAvailable(item)}
                              className="min-h-[36px] px-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] text-xs font-semibold hover:border-[#059669] flex items-center justify-center gap-1"
                              title={item.available ? 'Archiver' : 'Restaurer'}
                            >
                              {item.available ? (
                                <Archive className="w-3.5 h-3.5" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              <span>{item.available ? 'Archiver' : 'Restaurer'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDishId(item.id)}
                              aria-label="Supprimer"
                              className="min-h-[36px] w-9 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center hover:bg-[#FEE2E2] shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {editorOpen && (
            <DishEditorModal
              initialItem={editingDish}
              categories={categories}
              currency={currency}
              onAddCategory={onAddCategory}
              onClose={() => {
                setEditorOpen(false);
                setEditingDish(null);
              }}
              onSave={handleDishSave}
            />
          )}
        </div>
      )}

      {/* TAB 2: PLACES & CODES QR */}
      {tab === 'places' && (
        <QrCodeHub
          tables={tables}
          restaurantName={settings.restaurantName}
          onOpenGuestMenu={onOpenGuestMenu}
          onSaveTable={onSaveTable}
          onDeleteTable={onDeleteTable}
        />
      )}

      {/* TAB 4: PARAMÈTRES & CODES PIN */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Restaurant settings */}
          <form
            onSubmit={handleSettingsSubmit}
            className="bg-white border border-[#E2E8F0] rounded-3xl p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
                Informations du restaurant
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Personnalisez le nom, la devise, la TVA, l’adresse et le Wi-Fi client.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#475569] mb-1">
                  Nom du restaurant
                </label>
                <input
                  type="text"
                  value={restName}
                  onChange={(e) => setRestName(e.target.value)}
                  maxLength={60}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5E1] text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#475569] mb-1">
                    Devise
                  </label>
                  <select
                    value={restCurrency}
                    onChange={(e) => setRestCurrency(e.target.value as CurrencyCode)}
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  >
                    <option value="XOF">FCFA (XOF)</option>
                    <option value="EUR">Euro (EUR)</option>
                    <option value="USD">Dollar (USD)</option>
                    <option value="CHF">Franc suisse (CHF)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] mb-1">
                    TVA (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    value={restTax}
                    onChange={(e) => setRestTax(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5E1] font-mono text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  />
                  <p className="text-[11px] text-[#64748B] mt-1">
                    0% par défaut (18% au Mali si applicable)
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#475569] mb-1">
                  Adresse (optionnel)
                </label>
                <input
                  type="text"
                  value={restAddress}
                  onChange={(e) => setRestAddress(e.target.value)}
                  maxLength={120}
                  placeholder="Ex. Hamdallaye ACI 2000, Bamako"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5E1] text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#475569] mb-1">
                  Wi-Fi client (optionnel)
                </label>
                <input
                  type="text"
                  value={restWifi}
                  onChange={(e) => setRestWifi(e.target.value)}
                  maxLength={60}
                  placeholder="Nom du réseau affiché sur le reçu"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5E1] text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
                />
              </div>
            </div>

            {settingsMsg && (
              <p
                className={`text-xs font-medium px-3 py-2 rounded-xl ${
                  settingsMsg.type === 'ok'
                    ? 'bg-[#ECFDF5] text-[#065F46]'
                    : 'bg-[#FEF2F2] text-[#B91C1C]'
                }`}
              >
                {settingsMsg.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[44px] w-full rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] disabled:opacity-60 flex items-center justify-center gap-2 transition-colors"
            >
              {savingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Enregistrer les paramètres</span>
            </button>
          </form>

          {/* PIN codes: Admin & Caissier only */}
          <div className="space-y-4">
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#1E293B]">
                    Code PIN Admin
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Accès complet (5 chiffres, stocké sur cet appareil).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={5}
                  value={adminPinInput}
                  onChange={(e) => setAdminPinInput(e.target.value.replace(/\D/g, '').slice(0, 5))}
                  placeholder="Nouveau code (5 chiffres)"
                  className="flex-1 h-11 px-3.5 rounded-xl border border-[#CBD5E1] font-mono text-sm tracking-widest focus:outline-none focus:border-[#059669]"
                />
                <button
                  type="button"
                  onClick={() => void handleUpdatePin('admin', adminPinInput)}
                  className="h-11 px-5 rounded-xl bg-[#065F46] text-white text-xs font-semibold hover:bg-[#059669] transition-colors shrink-0"
                >
                  Modifier
                </button>
              </div>
              {pinFeedback.admin && (
                <p
                  className={`text-xs font-medium ${
                    pinFeedback.admin.type === 'ok' ? 'text-[#059669]' : 'text-[#DC2626]'
                  }`}
                >
                  {pinFeedback.admin.text}
                </p>
              )}
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-6 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#1E293B]">
                    Code PIN Caissier
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Accès caisse uniquement (5 chiffres, stocké sur cet appareil).
                  </p>
                </div>
              </div>
              {cashierIsDefault && (
                <p className="text-xs bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] px-3 py-2 rounded-xl">
                  Code par défaut actuel : <strong className="font-mono">{DEFAULT_CASHIER_PIN}</strong>. Pensez à le personnaliser.
                </p>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={5}
                  value={cashierPinInput}
                  onChange={(e) => setCashierPinInput(e.target.value.replace(/\D/g, '').slice(0, 5))}
                  placeholder="Nouveau code (5 chiffres)"
                  className="flex-1 h-11 px-3.5 rounded-xl border border-[#CBD5E1] font-mono text-sm tracking-widest focus:outline-none focus:border-[#059669]"
                />
                <button
                  type="button"
                  onClick={() => void handleUpdatePin('cashier', cashierPinInput)}
                  className="h-11 px-5 rounded-xl bg-[#065F46] text-white text-xs font-semibold hover:bg-[#059669] transition-colors shrink-0"
                >
                  Modifier
                </button>
              </div>
              {pinFeedback.cashier && (
                <p
                  className={`text-xs font-medium ${
                    pinFeedback.cashier.type === 'ok' ? 'text-[#059669]' : 'text-[#DC2626]'
                  }`}
                >
                  {pinFeedback.cashier.text}
                </p>
              )}
            </div>

            <div
              className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
                cloudConfigSynced
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                  : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
              }`}
            >
              {cloudConfigSynced
                ? 'Catégories et codes PIN synchronisés automatiquement sur tous vos appareils.'
                : 'Les catégories contenant des plats se synchronisent déjà automatiquement sur tous vos appareils. La synchronisation complète des codes PIN et des catégories vides sera active dès le déploiement des règles Firestore.'}
            </div>
          </div>
        </div>
      )}

      {counterModalOpen && (
        <CounterSaleModal
          menuItems={menuItems}
          categories={categories}
          dishCategoryLabels={dishCategoryLabels}
          settings={settings}
          onCompleteSale={onDirectCounterSale}
          onClose={() => setCounterModalOpen(false)}
          onReceiptReady={(invoice, order) => onViewReceipt(invoice, order)}
        />
      )}

      {rapportZOpen && (
        <RapportZModal
          invoices={invoices}
          orders={orders}
          settings={settings}
          onClose={() => setRapportZOpen(false)}
        />
      )}
    </div>
  );
};
