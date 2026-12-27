import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Download,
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
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Utensils,
  Wallet,
} from 'lucide-react';
import type {
  AccessRole,
  AdminTab,
  BaseMenuCategory,
  CashierAccount,
  CurrencyCode,
  DiningTable,
  Expense,
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import { formatMoney, formatPriceInput, formatTime, PAYMENT_LABELS } from '../lib/constants';
import { toDateOrNull } from '../lib/firebase';
import type { CategoryItem } from '../lib/categories';
import { DEFAULT_CASHIER_PIN, hashPasscode, setRolePasscode } from '../lib/passcodes';
import { useTenantId } from '../lib/TenantContext';
import {
  downloadSalesCsv,
  filterInvoicesByPeriod,
  type ExportPeriod,
} from '../lib/csv';
import { CategoriesManager } from './CategoriesManager';
import { CounterSaleModal } from './CounterSaleModal';
import { DishEditorModal, type DishFormPayload } from './DishEditorModal';
import { DishImage } from './DishImage';
import { QrCodeHub, type TableFormPayload } from './QrCodeHub';
import { RapportZModal } from './RapportZModal';
import { ExpensesView, type ExpenseFormPayload } from './ExpensesView';

interface AdminDashboardViewProps {
  tab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  tables: DiningTable[];
  menuItems: MenuItem[];
  categories: CategoryItem[];
  orders: Order[];
  invoices: Invoice[];
  expenses: Expense[];
  settings: RestaurantSettings;
  onOpenGuestMenu: (table?: DiningTable) => void;
  onAdjustStock: (item: MenuItem, delta: number) => Promise<void>;
  onToggleItemAvailable: (item: MenuItem) => Promise<void>;
  onSaveMenuItem: (payload: DishFormPayload) => Promise<void>;
  onDeleteMenuItem: (item: MenuItem) => Promise<void>;
  onAddCategory: (cat: CategoryItem) => void;
  onRenameCategory: (cat: CategoryItem, newLabel: string, newBase: BaseMenuCategory) => void;
  onDeleteCategory: (cat: CategoryItem) => void;
  onSaveTable: (payload: TableFormPayload) => Promise<string>;
  onDeleteTable: (table: DiningTable) => Promise<void>;
  onUpdateSettings: (patch: Partial<RestaurantSettings>) => Promise<void>;
  onAcceptOrder: (order: Order) => Promise<void>;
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
  onDeleteInvoice: (invoice: Invoice) => Promise<void>;
  onClearSalesHistory: () => Promise<number>;
  onSaveExpense: (payload: ExpenseFormPayload) => Promise<void>;
  onDeleteExpense: (expense: Expense) => Promise<void>;
  onSyncPins?: (role: AccessRole, newPin: string) => Promise<boolean>;
  cashiers: CashierAccount[];
  onAddCashier: (name: string, pin: string) => Promise<{ ok: boolean; synced?: boolean; error?: string }>;
  onUpdateCashier: (
    id: string,
    patch: { name?: string; pin?: string; active?: boolean }
  ) => Promise<{ ok: boolean; synced?: boolean; error?: string }>;
  onDeleteCashier: (id: string) => Promise<{ ok: boolean; synced?: boolean; error?: string }>;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
  onOpenSuperAdmin?: () => void;
}

const ADMIN_TABS: Array<{ id: AdminTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'orders', label: 'Commandes', shortLabel: 'Ventes', icon: <Receipt className="w-4 h-4" /> },
  { id: 'expenses', label: 'Dépenses', shortLabel: 'Dépenses', icon: <Wallet className="w-4 h-4" /> },
  { id: 'places', label: 'Places & QR', shortLabel: 'QR', icon: <QrCode className="w-4 h-4" /> },
  { id: 'inventory', label: 'Plats', shortLabel: 'Plats', icon: <ShoppingBag className="w-4 h-4" /> },
  { id: 'settings', label: 'Paramètres', shortLabel: 'Réglages', icon: <SettingsIcon className="w-4 h-4" /> },
];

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
  orders,
  invoices,
  expenses,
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
  onAcceptOrder,
  onMarkDeliveredAndPaid,
  onDirectCounterSale,
  onCancelOrder,
  onDeleteInvoice,
  onClearSalesHistory,
  onSaveExpense,
  onDeleteExpense,
  onSyncPins,
  cashiers,
  onAddCashier,
  onUpdateCashier,
  onDeleteCashier,
  onViewReceipt,
  onOpenSuperAdmin,
}) => {
  const tenantId = useTenantId();
  const currency = settings.currency || 'XOF';

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<string | null>(null);
  const [deletingInvId, setDeletingInvId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [counterModalOpen, setCounterModalOpen] = useState(false);
  const [rapportZOpen, setRapportZOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'table' | 'counter'>('all');

  const [dishFilter, setDishFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [dishSearch, setDishSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [confirmDeleteDishId, setConfirmDeleteDishId] = useState<string | null>(null);
  const [dishNotice, setDishNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [quickName, setQuickName] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickCategory, setQuickCategory] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);

  const [restName, setRestName] = useState(settings.restaurantName);
  const [restCurrency, setRestCurrency] = useState<CurrencyCode>(settings.currency || 'XOF');
  const [restAddress, setRestAddress] = useState(settings.address || '');
  const [restWifi, setRestWifi] = useState(settings.wifiName || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (savingSettings) return;
    setRestName(settings.restaurantName);
    setRestCurrency(settings.currency || 'XOF');
    setRestAddress(settings.address || '');
    setRestWifi(settings.wifiName || '');
  }, [
    settings.restaurantName,
    settings.currency,
    settings.address,
    settings.wifiName,
    savingSettings,
  ]);

  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinFeedback, setAdminPinFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newCashierName, setNewCashierName] = useState('');
  const [newCashierPin, setNewCashierPin] = useState('');
  const [addingCashier, setAddingCashier] = useState(false);
  const [editingCashierId, setEditingCashierId] = useState<string | null>(null);
  const [editCashierName, setEditCashierName] = useState('');
  const [editCashierPin, setEditCashierPin] = useState('');
  const [savingCashierId, setSavingCashierId] = useState<string | null>(null);
  const [confirmDeleteCashierId, setConfirmDeleteCashierId] = useState<string | null>(null);
  const [cashierFeedback, setCashierFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [exportPeriod, setExportPeriod] = useState<ExportPeriod>('all');
  const [exportFeedback, setExportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const paidOrderIds = useMemo(() => new Set(invoices.map((inv) => inv.orderId)), [invoices]);

  const pendingOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id)
        )
        .sort((a, b) => (toDateOrNull(a.createdAt)?.getTime() || 0) - (toDateOrNull(b.createdAt)?.getTime() || 0)),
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
      const d = toDateOrNull(inv.issuedAt);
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

  const filteredInvoicesTotal = useMemo(
    () => filteredInvoices.reduce((sum, inv) => sum + (inv.total || 0), 0),
    [filteredInvoices]
  );

  const exportInvoicesPreview = useMemo(() => {
    const list = filterInvoicesByPeriod(invoices, exportPeriod);
    return {
      count: list.length,
      total: list.reduce((sum, inv) => sum + (inv.total || 0), 0),
    };
  }, [invoices, exportPeriod]);

  const handleExportCsv = () => {
    setExportFeedback(null);
    const count = downloadSalesCsv({
      invoices,
      ordersById,
      restaurantName: settings.restaurantName,
      currency,
      period: exportPeriod,
    });
    if (count === 0) {
      setExportFeedback({ type: 'err', text: 'Aucune vente à exporter pour cette période.' });
    } else {
      setExportFeedback({
        type: 'ok',
        text: `${count} vente${count > 1 ? 's' : ''} exportée${count > 1 ? 's' : ''} en CSV.`,
      });
    }
  };

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    return menuItems
      .filter((item) => {
        if (dishFilter === 'active' && !item.available) return false;
        if (dishFilter === 'archived' && item.available) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          (item.category || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [menuItems, dishFilter, dishSearch]);

  const handleAccept = async (order: Order) => {
    if (busyKey) return;
    setOrderNotice(null);
    setBusyKey(`${order.id}:accept`);
    try {
      await onAcceptOrder(order);
      setOrderNotice({ type: 'ok', text: `${order.orderNumber} acceptée.` });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : "Impossible d'accepter.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleValidateOrder = async (order: Order, method: PaidMethod) => {
    if (busyKey) return;
    setOrderNotice(null);
    setBusyKey(`${order.id}:${method}`);
    try {
      const matchedTable = order.tableId ? tables.find((t) => t.id === order.tableId) : undefined;
      const invoice = await onMarkDeliveredAndPaid(order, matchedTable, method);
      if (invoice) {
        setOrderNotice({ type: 'ok', text: `${order.orderNumber} encaissée.` });
        onViewReceipt(invoice, { ...order, status: 'paid', paymentMethod: method });
      }
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur d’encaissement.',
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
      setOrderNotice({ type: 'ok', text: `${order.orderNumber} annulée.` });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : "Impossible d'annuler.",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleDeleteInvoiceConfirm = async (inv: Invoice) => {
    if (deletingInvId) return;
    setOrderNotice(null);
    setDeletingInvId(inv.id);
    try {
      await onDeleteInvoice(inv);
      setConfirmDeleteInvId(null);
      setOrderNotice({ type: 'ok', text: `Vente ${inv.invoiceNumber} supprimée.` });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de supprimer la vente.',
      });
    } finally {
      setDeletingInvId(null);
    }
  };

  const handleClearHistoryConfirm = async () => {
    if (clearingAll) return;
    setOrderNotice(null);
    setClearingAll(true);
    try {
      const removed = await onClearSalesHistory();
      setConfirmClearAll(false);
      setOrderNotice({
        type: 'ok',
        text: removed > 0 ? `Historique vidé (${removed} ventes).` : 'Historique déjà vide.',
      });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : "Impossible de vider l'historique.",
      });
    } finally {
      setClearingAll(false);
    }
  };

  const handleDishSave = async (payload: DishFormPayload) => {
    await onSaveMenuItem(payload);
    setEditorOpen(false);
    setEditingDish(null);
    setDishNotice({ type: 'ok', text: 'Plat enregistré.' });
  };

  const handleDishDelete = async (item: MenuItem) => {
    await onDeleteMenuItem(item);
    setConfirmDeleteDishId(null);
    setDishNotice({ type: 'ok', text: `« ${item.name} » supprimé.` });
  };

  const handleQuickAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = quickName.trim();
    const parsedPrice = Number(quickPrice.replace(/[\s\u00A0\u202F]+/g, '').replace(',', '.'));
    if (!cleanName || !Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000000) return;
    const validQuickCat =
      quickCategory && categories.some((c) => c.label === quickCategory)
        ? quickCategory
        : categories[0]?.label || 'Plats';
    setQuickSaving(true);
    try {
      await onSaveMenuItem({
        name: cleanName.slice(0, 80),
        category: validQuickCat,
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
      setDishNotice({ type: 'ok', text: `« ${cleanName} » ajouté.` });
    } catch (err) {
      setDishNotice({
        type: 'err',
        text: err instanceof Error ? err.message : "Erreur d'ajout.",
      });
    } finally {
      setQuickSaving(false);
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = restName.trim();
    if (!cleanName) {
      setSettingsMsg({ type: 'err', text: 'Nom requis.' });
      return;
    }
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      await onUpdateSettings({
        restaurantName: cleanName.slice(0, 60),
        currency: restCurrency,
        taxRate: 0,
        address: restAddress.trim().slice(0, 120),
        wifiName: restWifi.trim().slice(0, 60),
      });
      setSettingsMsg({ type: 'ok', text: 'Enregistré.' });
    } catch (err) {
      setSettingsMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur de sauvegarde.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateAdminPin = async (value: string) => {
    const clean = value.trim();
    if (!/^\d{5}$/.test(clean)) {
      setAdminPinFeedback({ type: 'err', text: '5 chiffres requis.' });
      return;
    }
    const digest = hashPasscode(clean);
    if (cashiers.some((c) => c.pinHash.toLowerCase() === digest)) {
      setAdminPinFeedback({ type: 'err', text: 'Ce PIN est déjà utilisé par un caissier.' });
      return;
    }
    try {
      setRolePasscode('admin', clean, tenantId);
      const synced = onSyncPins ? await onSyncPins('admin', clean) : false;
      setAdminPinInput('');
      setAdminPinFeedback({
        type: 'ok',
        text: synced ? 'PIN synchronisé sur tous vos appareils.' : 'PIN mis à jour localement.',
      });
    } catch (err) {
      setAdminPinFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur.',
      });
    }
  };

  const handleAddCashierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingCashier) return;
    setCashierFeedback(null);
    setAddingCashier(true);
    try {
      const res = await onAddCashier(newCashierName, newCashierPin);
      if (!res.ok) {
        setCashierFeedback({ type: 'err', text: res.error || "Impossible d'ajouter ce caissier." });
      } else {
        setNewCashierName('');
        setNewCashierPin('');
        setCashierFeedback({
          type: 'ok',
          text: res.synced
            ? 'Caissier ajouté et synchronisé.'
            : 'Caissier ajouté localement (sync auto).',
        });
      }
    } finally {
      setAddingCashier(false);
    }
  };

  const startEditCashier = (c: CashierAccount) => {
    setCashierFeedback(null);
    setConfirmDeleteCashierId(null);
    setEditingCashierId(c.id);
    setEditCashierName(c.name);
    setEditCashierPin('');
  };

  const handleSaveCashierEdit = async (id: string) => {
    if (savingCashierId) return;
    setCashierFeedback(null);
    setSavingCashierId(id);
    try {
      const res = await onUpdateCashier(id, {
        name: editCashierName,
        pin: editCashierPin,
      });
      if (!res.ok) {
        setCashierFeedback({ type: 'err', text: res.error || 'Modification impossible.' });
      } else {
        setEditingCashierId(null);
        setEditCashierName('');
        setEditCashierPin('');
        setCashierFeedback({
          type: 'ok',
          text: res.synced ? 'Caissier modifié et synchronisé.' : 'Modification enregistrée localement.',
        });
      }
    } finally {
      setSavingCashierId(null);
    }
  };

  const handleToggleCashierActive = async (c: CashierAccount) => {
    if (savingCashierId) return;
    setCashierFeedback(null);
    setSavingCashierId(c.id);
    try {
      const res = await onUpdateCashier(c.id, { active: !c.active });
      if (!res.ok) {
        setCashierFeedback({ type: 'err', text: res.error || 'Erreur de mise à jour.' });
      } else {
        setCashierFeedback({
          type: 'ok',
          text: !c.active ? `${c.name} activé.` : `${c.name} désactivé.`,
        });
      }
    } finally {
      setSavingCashierId(null);
    }
  };

  const handleConfirmDeleteCashier = async (c: CashierAccount) => {
    if (savingCashierId) return;
    setCashierFeedback(null);
    setSavingCashierId(c.id);
    try {
      const res = await onDeleteCashier(c.id);
      setConfirmDeleteCashierId(null);
      if (editingCashierId === c.id) setEditingCashierId(null);
      if (!res.ok) {
        setCashierFeedback({ type: 'err', text: res.error || 'Suppression impossible.' });
      } else {
        setCashierFeedback({ type: 'ok', text: `${c.name} supprimé.` });
      }
    } finally {
      setSavingCashierId(null);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Desktop/tablet 4-tab bar */}
      <div className="hidden md:flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {ADMIN_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#059669] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.id === 'orders' && pendingOrders.length > 0 && (
                <span
                  className={`font-mono tabular-nums px-1.5 rounded-full text-[10px] ${
                    active ? 'bg-white/25 text-white' : 'bg-[#ECFDF5] text-[#059669]'
                  }`}
                >
                  {pendingOrders.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMMANDES & CAISSE */}
      {tab === 'orders' && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setRapportZOpen(true)}
              className="h-10 sm:h-9 px-3.5 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-xs font-semibold hover:border-[#059669] flex items-center justify-center gap-1.5"
            >
              <FileBarChart2 className="w-4 h-4 text-[#059669]" />
              <span>Rapport Z</span>
            </button>
            <button
              type="button"
              onClick={() => setCounterModalOpen(true)}
              className="h-10 sm:h-9 px-4 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Comptoir</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
            <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
              <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
                <QrCode className="w-3 h-3 text-[#059669]" />
                Tables (jour)
              </p>
              <p className="font-mono text-base font-bold text-[#065F46] tabular-nums">
                {formatMoney(caisseStats.todayTable, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
              <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
                <Store className="w-3 h-3 text-[#D97706]" />
                Comptoir (jour)
              </p>
              <p className="font-mono text-base font-bold text-[#B45309] tabular-nums">
                {formatMoney(caisseStats.todayCounter, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
              <p className="text-[11px] font-semibold text-[#64748B]">Total jour</p>
              <p className="font-mono text-base font-bold text-[#1E293B] tabular-nums">
                {formatMoney(caisseStats.todayTotal, currency)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
              <p className="text-[11px] font-semibold text-[#64748B]">
                En attente ({pendingOrders.length})
              </p>
              <p className="font-mono text-base font-bold text-[#D97706] tabular-nums">
                {formatMoney(caisseStats.pendingTotal, currency)}
              </p>
            </div>
          </div>

          {orderNotice && (
            <div
              className={`text-xs font-medium px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 border ${
                orderNotice.type === 'ok'
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <span>{orderNotice.text}</span>
              <button type="button" onClick={() => setOrderNotice(null)} className="underline font-semibold">
                OK
              </button>
            </div>
          )}

          <section className="space-y-1.5">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-[#065F46] flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5" />
              En attente · {pendingOrders.length}
            </h2>

            {pendingOrders.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-xl px-3 py-4 text-center text-xs text-[#64748B]">
                Aucune commande en attente
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {pendingOrders.map((order) => {
                  const created = toDateOrNull(order.createdAt);
                  const tableLabel = order.tableName || order.deliveryPlace || 'Comptoir';
                  const isOrderBusy = busyKey?.startsWith(`${order.id}:`) || false;

                  const isNew = order.status === 'new';

                  return (
                    <div
                      key={order.id}
                      className={`bg-white rounded-2xl border p-2.5 flex flex-col justify-between gap-2 ${
                        isNew ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/25' : 'border-[#E2E8F0]'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#065F46] text-white text-[11px] font-semibold shrink-0">
                              <Utensils className="w-3 h-3" />
                              {tableLabel}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                isNew
                                  ? 'bg-[#FEF3C7] text-[#92400E]'
                                  : 'bg-[#ECFDF5] text-[#065F46]'
                              }`}
                            >
                              {isNew ? 'Nouvelle' : 'Acceptée'}
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#1E293B]">
                              {order.orderNumber}
                            </span>
                          </div>
                          {created && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B] font-mono tabular-nums">
                              <Clock className="w-3 h-3" />
                              {formatTime(created)}
                            </span>
                          )}
                        </div>

                        {order.customerName && (
                          <p className="text-[11px] text-[#475569]">
                            Client : <strong className="text-[#1E293B]">{order.customerName}</strong>
                          </p>
                        )}

                        <ul className="divide-y divide-[#F1F5F9] border-t border-b border-[#F1F5F9]">
                          {order.items.map((item, idx) => (
                            <li
                              key={`${item.menuItemId}-${idx}`}
                              className="py-1 flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="text-[#1E293B] truncate">
                                <strong className="font-mono text-[#059669] mr-1">
                                  {item.quantity}×
                                </strong>
                                {item.name}
                              </span>
                              <span className="font-mono text-[11px] text-[#475569] tabular-nums shrink-0">
                                {formatMoney(item.price * item.quantity, currency)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {order.notes && (
                          <p className="text-[11px] bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-lg px-2 py-1">
                            {order.notes}
                          </p>
                        )}

                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-[#64748B]">Espèces</span>
                          <span className="font-mono text-base font-bold text-[#065F46] tabular-nums">
                            {formatMoney(order.total, currency)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-[#F1F5F9]">
                        {isNew && (
                          <button
                            type="button"
                            disabled={isOrderBusy}
                            onClick={() => void handleAccept(order)}
                            className="flex-1 h-10 sm:h-9 px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center justify-center gap-1.5 disabled:opacity-60"
                          >
                            {busyKey === `${order.id}:accept` ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                            <span>Accepter</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isOrderBusy}
                          onClick={() => void handleValidateOrder(order, 'cash')}
                          className={`h-10 sm:h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 ${
                            isNew
                              ? 'border border-[#059669] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
                              : 'flex-1 bg-[#059669] text-white hover:bg-[#047857]'
                          }`}
                        >
                          {busyKey === `${order.id}:cash` ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                          <span>{isNew ? 'Encaisser' : 'Livrer & encaisser'}</span>
                        </button>
                        {confirmCancelId === order.id ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={cancellingId === order.id}
                              onClick={() => void handleCancelOrderConfirm(order)}
                              className="h-10 sm:h-9 px-2.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                            >
                              {cancellingId === order.id ? '…' : 'OK'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(null)}
                              className="h-10 sm:h-9 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold"
                            >
                              Non
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isOrderBusy}
                            onClick={() => setConfirmCancelId(order.id)}
                            className="h-10 sm:h-9 px-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] flex items-center shrink-0"
                            aria-label="Annuler"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
                Historique ({filteredInvoices.length}) · {formatMoney(filteredInvoicesTotal, currency)}
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                {([
                  { id: 'all', label: 'Toutes' },
                  { id: 'table', label: 'QR' },
                  { id: 'counter', label: 'Comptoir' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold ${
                      historyFilter === f.id
                        ? 'bg-[#065F46] text-white'
                        : 'bg-white border border-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}

                {(invoices.length > 0 || orders.some((o) => o.status === 'paid' || o.status === 'cancelled')) && (
                  confirmClearAll ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={clearingAll}
                        onClick={() => void handleClearHistoryConfirm()}
                        className="h-8 px-3 rounded-full bg-[#DC2626] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60"
                      >
                        {clearingAll && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Confirmer</span>
                      </button>
                      <button
                        type="button"
                        disabled={clearingAll}
                        onClick={() => setConfirmClearAll(false)}
                        className="h-8 px-3 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className="h-8 px-3 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Vider</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {filteredInvoices.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 text-center text-xs text-[#64748B]">
                Aucune vente
              </div>
            ) : (
              <>
                {/* Mobile touch-friendly cards */}
                <div className="sm:hidden space-y-2">
                  {filteredInvoices.map((inv) => {
                    const d = toDateOrNull(inv.issuedAt);
                    const isTable = inv.source === 'table';
                    const isConfirming = confirmDeleteInvId === inv.id;
                    return (
                      <div
                        key={inv.id}
                        className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  isTable
                                    ? 'bg-[#ECFDF5] text-[#065F46]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                {isTable ? 'QR' : 'Comptoir'}
                              </span>
                              <span className="font-semibold text-sm text-[#1E293B] truncate">
                                {inv.tableName || 'Comptoir'}
                              </span>
                            </div>
                            <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                              {inv.invoiceNumber} · {d ? `${d.toLocaleDateString('fr-FR')} ${formatTime(d)}` : '—'}
                            </p>
                          </div>
                          <span className="font-mono text-base font-bold text-[#065F46] tabular-nums shrink-0">
                            {formatMoney(inv.total, currency)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1 border-t border-[#F1F5F9]">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(inv, ordersById.get(inv.orderId))}
                            className="flex-1 h-10 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] flex items-center justify-center gap-1.5 active:bg-[#F8FAFC]"
                          >
                            <Receipt className="w-4 h-4 text-[#059669]" />
                            <span>Voir / Imprimer reçu</span>
                          </button>
                          {isConfirming ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={deletingInvId === inv.id}
                                onClick={() => void handleDeleteInvoiceConfirm(inv)}
                                className="h-10 px-3 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                              >
                                {deletingInvId === inv.id ? '…' : 'OK'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteInvId(null)}
                                className="h-10 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
                              >
                                Non
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteInvId(inv.id)}
                              className="h-10 w-10 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0"
                              aria-label="Supprimer cette vente"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop/tablet compact table */}
                <div className="hidden sm:block bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold uppercase text-[#64748B]">
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2">Reçu</th>
                          <th className="py-1.5 px-2">Place</th>
                          <th className="py-1.5 px-2">Paiement</th>
                          <th className="py-1.5 px-2">Date</th>
                          <th className="py-1.5 px-2 text-right">Montant</th>
                          <th className="py-1.5 px-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9] text-xs">
                        {filteredInvoices.map((inv) => {
                          const d = toDateOrNull(inv.issuedAt);
                          const isTable = inv.source === 'table';
                          const isConfirming = confirmDeleteInvId === inv.id;
                          return (
                            <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                              <td className="py-1.5 px-2 whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    isTable
                                      ? 'bg-[#ECFDF5] text-[#065F46]'
                                      : 'bg-[#FEF3C7] text-[#92400E]'
                                  }`}
                                >
                                  {isTable ? 'QR' : 'Comptoir'}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 font-mono text-[11px] font-semibold text-[#1E293B] whitespace-nowrap">
                                {inv.invoiceNumber}
                              </td>
                              <td className="py-1.5 px-2 font-medium text-[#1E293B] whitespace-nowrap">
                                {inv.tableName || 'Comptoir'}
                              </td>
                              <td className="py-1.5 px-2 text-[#475569] whitespace-nowrap">
                                {PAYMENT_LABELS[inv.paymentMethod]}
                              </td>
                              <td className="py-1.5 px-2 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                                {d ? `${d.toLocaleDateString('fr-FR')} ${formatTime(d)}` : '—'}
                              </td>
                              <td className="py-1.5 px-2 font-mono font-bold text-[#065F46] tabular-nums text-right whitespace-nowrap">
                                {formatMoney(inv.total, currency)}
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onViewReceipt(inv, ordersById.get(inv.orderId))}
                                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#1E293B] hover:border-[#059669]"
                                  >
                                    <Receipt className="w-3 h-3" />
                                    <span>Reçu</span>
                                  </button>
                                  {isConfirming ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={deletingInvId === inv.id}
                                        onClick={() => void handleDeleteInvoiceConfirm(inv)}
                                        className="h-7 px-2 rounded-full bg-[#DC2626] text-white text-[11px] font-semibold"
                                      >
                                        {deletingInvId === inv.id ? '…' : 'OK'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteInvId(null)}
                                        className="h-7 px-2 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569]"
                                      >
                                        Non
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteInvId(inv.id)}
                                      className="h-7 w-7 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] inline-flex items-center justify-center"
                                      aria-label="Supprimer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: PLATS */}
      {tab === 'inventory' && (
        <div className="space-y-2.5">
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                Plats ({menuItems.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setEditingDish(null);
                  setEditorOpen(true);
                }}
                className="h-8 px-3 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Avec photo</span>
              </button>
            </div>

            <form
              onSubmit={(e) => void handleQuickAddDish(e)}
              className="bg-white border border-[#A7F3D0] rounded-2xl p-2 grid grid-cols-2 sm:grid-cols-12 gap-1.5"
            >
              <input
                type="text"
                maxLength={80}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder="Nom du plat"
                className="col-span-2 sm:col-span-5 h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
              <input
                type="text"
                inputMode={currency === 'XOF' ? 'numeric' : 'decimal'}
                value={quickPrice}
                onChange={(e) => setQuickPrice(formatPriceInput(e.target.value, currency !== 'XOF'))}
                placeholder={currency === 'XOF' ? 'Prix CFA (ex: 2 500)' : `Prix ${currency}`}
                className="sm:col-span-2 h-9 px-2.5 rounded-xl border border-[#CBD5E1] font-mono text-xs tabular-nums text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
              <select
                value={
                  quickCategory && categories.some((c) => c.label === quickCategory)
                    ? quickCategory
                    : categories[0]?.label || 'Plats'
                }
                onChange={(e) => setQuickCategory(e.target.value)}
                className="sm:col-span-3 h-9 px-2 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.label}>{c.label}</option>
                ))}
              </select>
              <button
                type="submit"
                disabled={quickSaving || !quickName.trim() || !quickPrice.trim()}
                className="col-span-2 sm:col-span-2 h-9 px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-50 flex items-center justify-center gap-1"
              >
                {quickSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Ajouter</span>
              </button>
            </form>

            {dishNotice && (
              <div
                role={dishNotice.type === 'err' ? 'alert' : 'status'}
                className={`text-xs font-medium px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 border ${
                  dishNotice.type === 'err'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                    : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                }`}
              >
                <span>{dishNotice.text}</span>
                <button type="button" onClick={() => setDishNotice(null)} className="underline font-semibold">
                  OK
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={dishSearch}
                  onChange={(e) => setDishSearch(e.target.value)}
                  placeholder="Rechercher…"
                  className="w-full h-8 pl-8 pr-3 rounded-full border border-[#E2E8F0] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['active', 'archived', 'all'] as const).map((f) => {
                  const labels = { active: 'Actifs', archived: 'Archivés', all: 'Tous' };
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setDishFilter(f)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        dishFilter === f
                          ? 'bg-[#065F46] text-white'
                          : 'bg-white border border-[#E2E8F0] text-[#475569]'
                      }`}
                    >
                      {labels[f]}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredDishes.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 text-center text-xs text-[#64748B]">
                Aucun plat
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                {filteredDishes.map((item) => {
                  const isConfirming = confirmDeleteDishId === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden flex flex-col justify-between ${
                        item.available ? '' : 'opacity-80'
                      }`}
                    >
                      <div>
                        <div className="aspect-[16/10] bg-[#F1F5F9] overflow-hidden relative">
                          <DishImage
                            src={item.imageUrl}
                            alt={item.name}
                            category={item.category}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-white/90 text-[#1E293B] text-[10px] font-semibold">
                            {item.category}
                          </span>
                          {!item.available && (
                            <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] text-[10px] font-semibold">
                              Archivé
                            </span>
                          )}
                        </div>
                        <div className="p-2 flex items-start justify-between gap-2">
                          <h3 className="font-semibold text-xs text-[#1E293B] leading-snug line-clamp-1">
                            {item.name}
                          </h3>
                          <span className="font-mono text-xs font-bold text-[#065F46] tabular-nums whitespace-nowrap">
                            {formatMoney(item.price, currency)}
                          </span>
                        </div>
                      </div>

                      <div className="px-2 pb-2 space-y-1.5">
                        <div className="flex items-center justify-between bg-[#F4F7F5] rounded-lg px-2 py-1">
                          <span className="text-[11px] font-medium text-[#475569]">
                            Stock :{' '}
                            <strong
                              className={`font-mono tabular-nums ${
                                item.stock <= item.lowStockThreshold ? 'text-[#DC2626]' : 'text-[#1E293B]'
                              }`}
                            >
                              {item.stock}
                            </strong>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void onAdjustStock(item, -1)}
                              aria-label="Retirer 1"
                              className="w-6 h-6 rounded bg-white border border-[#E2E8F0] flex items-center justify-center text-[#475569]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onAdjustStock(item, 1)}
                              aria-label="Ajouter 1"
                              className="w-6 h-6 rounded bg-white border border-[#E2E8F0] flex items-center justify-center text-[#475569]"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDishDelete(item)}
                              className="flex-1 h-7 rounded-lg bg-[#DC2626] text-white text-[11px] font-semibold"
                            >
                              OK
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDishId(null)}
                              className="flex-1 h-7 rounded-lg border border-[#CBD5E1] bg-white text-[#475569] text-[11px] font-semibold"
                            >
                              Non
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDish(item);
                                setEditorOpen(true);
                              }}
                              className="flex-1 h-7 rounded-lg border border-[#CBD5E1] bg-white text-[#1E293B] text-[11px] font-semibold hover:border-[#059669] flex items-center justify-center gap-1"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Modifier</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleItemAvailable(item)}
                              className="h-7 px-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] text-[11px] font-semibold flex items-center justify-center"
                              title={item.available ? 'Archiver' : 'Restaurer'}
                            >
                              {item.available ? <Archive className="w-3 h-3" /> : <RotateCcw className="w-3 h-3" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDishId(item.id)}
                              aria-label="Supprimer"
                              className="h-7 w-7 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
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

      {/* TAB: DÉPENSES & BÉNÉFICE NET */}
      {tab === 'expenses' && (
        <ExpensesView
          expenses={expenses}
          invoices={invoices}
          settings={settings}
          onSaveExpense={onSaveExpense}
          onDeleteExpense={onDeleteExpense}
        />
      )}

      {/* TAB 3: PLACES & QR */}
      {tab === 'places' && (
        <QrCodeHub
          tables={tables}
          restaurantName={settings.restaurantName}
          onOpenGuestMenu={onOpenGuestMenu}
          onSaveTable={onSaveTable}
          onDeleteTable={onDeleteTable}
        />
      )}

      {/* TAB 4: PARAMÈTRES & PIN */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <form
            onSubmit={handleSettingsSubmit}
            className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2.5"
          >
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">Restaurant</h2>

            <div className="space-y-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">Nom</label>
                <input
                  type="text"
                  value={restName}
                  onChange={(e) => setRestName(e.target.value)}
                  maxLength={60}
                  className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">Devise</label>
                <select
                  value={restCurrency}
                  onChange={(e) => setRestCurrency(e.target.value as CurrencyCode)}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B]"
                >
                  <option value="XOF">CFA (XOF)</option>
                  <option value="EUR">Euro (EUR)</option>
                  <option value="USD">Dollar (USD)</option>
                  <option value="CHF">CHF</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">Adresse</label>
                <input
                  type="text"
                  value={restAddress}
                  onChange={(e) => setRestAddress(e.target.value)}
                  maxLength={120}
                  placeholder="Optionnel"
                  className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">Wi-Fi</label>
                <input
                  type="text"
                  value={restWifi}
                  onChange={(e) => setRestWifi(e.target.value)}
                  maxLength={60}
                  placeholder="Optionnel"
                  className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B]"
                />
              </div>
            </div>

            {settingsMsg && (
              <p
                className={`text-xs font-medium px-2.5 py-1.5 rounded-lg ${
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
              className="h-9 w-full rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-60 flex items-center justify-center gap-1.5"
            >
              {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Enregistrer</span>
            </button>
          </form>

          <div className="space-y-2.5">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
                  <KeyRound className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E293B]">PIN Admin</h2>
                  <p className="text-[11px] text-[#64748B]">5 chiffres · synchronisé</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={5}
                  value={adminPinInput}
                  onChange={(e) => setAdminPinInput(e.target.value.replace(/\D/g, '').slice(0, 5))}
                  placeholder="•••••"
                  className="flex-1 h-9 px-3 rounded-xl border border-[#CBD5E1] font-mono text-xs tracking-widest"
                />
                <button
                  type="button"
                  onClick={() => void handleUpdateAdminPin(adminPinInput)}
                  className="h-10 sm:h-9 px-4 rounded-xl bg-[#065F46] text-white text-xs font-semibold shrink-0"
                >
                  Modifier
                </button>
              </div>
              {adminPinFeedback && (
                <p
                  className={`text-[11px] font-medium ${
                    adminPinFeedback.type === 'ok' ? 'text-[#059669]' : 'text-[#DC2626]'
                  }`}
                >
                  {adminPinFeedback.text}
                </p>
              )}
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
                    <Users className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#1E293B]">
                      Caissiers ({cashiers.length})
                    </h2>
                    <p className="text-[11px] text-[#64748B]">Code à 5 chiffres · synchronisé</p>
                  </div>
                </div>
              </div>

              {cashiers.length === 0 ? (
                <p className="text-[11px] bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] px-2.5 py-2 rounded-xl">
                  Aucun caissier nommé. Code par défaut actif :{' '}
                  <strong className="font-mono">{DEFAULT_CASHIER_PIN}</strong>. Ajoutez vos caissiers ci-dessous.
                </p>
              ) : (
                <ul className="space-y-2">
                  {cashiers.map((c) => {
                    const isEditing = editingCashierId === c.id;
                    const isConfirmingDel = confirmDeleteCashierId === c.id;
                    const isBusy = savingCashierId === c.id;
                    return (
                      <li
                        key={c.id}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2"
                      >
                        {isEditing ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                maxLength={60}
                                value={editCashierName}
                                onChange={(e) => setEditCashierName(e.target.value)}
                                placeholder="Nom du caissier"
                                className="h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                              />
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={5}
                                value={editCashierPin}
                                onChange={(e) => setEditCashierPin(e.target.value.replace(/\D/g, '').slice(0, 5))}
                                placeholder="Nouveau PIN (vide = garder)"
                                className="h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white font-mono text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                              />
                            </div>
                            <div className="flex items-center gap-1.5 justify-end">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveCashierEdit(c.id)}
                                className="h-9 sm:h-8 px-3.5 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-60 inline-flex items-center gap-1"
                              >
                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                <span>Enregistrer</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setEditingCashierId(null)}
                                className="h-9 sm:h-8 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
                              >
                                Annuler
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold text-xs text-[#1E293B] truncate">
                                {c.name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                                  c.active
                                    ? 'bg-[#ECFDF5] text-[#065F46]'
                                    : 'bg-[#E2E8F0] text-[#475569]'
                                }`}
                              >
                                {c.active ? 'Actif' : 'Désactivé'}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isConfirmingDel ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleConfirmDeleteCashier(c)}
                                    className="h-9 sm:h-8 px-2.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                                  >
                                    {isBusy ? '…' : 'OK'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteCashierId(null)}
                                    className="h-9 sm:h-8 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
                                  >
                                    Non
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => startEditCashier(c)}
                                    className="h-9 sm:h-8 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:border-[#059669] inline-flex items-center gap-1"
                                    aria-label={`Modifier ${c.name}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5 text-[#059669]" />
                                    <span>Modifier</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleToggleCashierActive(c)}
                                    className={`h-9 sm:h-8 w-9 sm:w-8 rounded-xl border flex items-center justify-center ${
                                      c.active
                                        ? 'border-[#CBD5E1] bg-white text-[#64748B] hover:text-[#B45309]'
                                        : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                                    }`}
                                    aria-label={c.active ? `Désactiver ${c.name}` : `Activer ${c.name}`}
                                    title={c.active ? 'Désactiver' : 'Activer'}
                                  >
                                    {c.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmDeleteCashierId(c.id)}
                                    className="h-9 sm:h-8 w-9 sm:w-8 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center"
                                    aria-label={`Supprimer ${c.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <form onSubmit={(e) => void handleAddCashierSubmit(e)} className="pt-2 border-t border-[#F1F5F9] space-y-2">
                <p className="text-[11px] font-semibold text-[#475569]">Ajouter un caissier</p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    maxLength={60}
                    value={newCashierName}
                    onChange={(e) => setNewCashierName(e.target.value)}
                    placeholder="Nom (ex: Awa)"
                    className="sm:col-span-6 h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={5}
                    value={newCashierPin}
                    onChange={(e) => setNewCashierPin(e.target.value.replace(/\D/g, '').slice(0, 5))}
                    placeholder="PIN (5 chiffres)"
                    className="sm:col-span-3 h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] font-mono text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="submit"
                    disabled={addingCashier || !newCashierName.trim() || newCashierPin.length !== 5}
                    className="sm:col-span-3 h-10 sm:h-9 px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-50 inline-flex items-center justify-center gap-1"
                  >
                    {addingCashier ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    <span>Ajouter</span>
                  </button>
                </div>
              </form>

              {cashierFeedback && (
                <p
                  className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg ${
                    cashierFeedback.type === 'ok'
                      ? 'bg-[#ECFDF5] text-[#065F46]'
                      : 'bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  {cashierFeedback.text}
                </p>
              )}
            </div>
          </div>

          <div className="lg:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
                  <Download className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E293B]">
                    Exporter les ventes (CSV)
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Compatible Excel · {exportInvoicesPreview.count} vente
                    {exportInvoicesPreview.count > 1 ? 's' : ''} ·{' '}
                    <span className="font-mono font-semibold text-[#065F46] tabular-nums">
                      {formatMoney(exportInvoicesPreview.total, currency)}
                    </span>
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={exportInvoicesPreview.count === 0}
                onClick={handleExportCsv}
                className="h-10 sm:h-9 px-4 rounded-full bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 w-full sm:w-auto"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exporter CSV</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'Tout' },
                  { id: 'month', label: 'Ce mois' },
                  { id: '7days', label: '7 jours' },
                  { id: 'today', label: "Aujourd'hui" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setExportPeriod(p.id);
                    setExportFeedback(null);
                  }}
                  className={`h-8 px-3 rounded-full text-xs font-semibold ${
                    exportPeriod === p.id
                      ? 'bg-[#065F46] text-white'
                      : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {exportFeedback && (
              <p
                className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg ${
                  exportFeedback.type === 'ok'
                    ? 'bg-[#ECFDF5] text-[#065F46]'
                    : 'bg-[#FEF2F2] text-[#B91C1C]'
                }`}
              >
                {exportFeedback.text}
              </p>
            )}
          </div>

          <div className="lg:col-span-2">
            <CategoriesManager
              categories={categories}
              menuItems={menuItems}
              onAddCategory={onAddCategory}
              onRenameCategory={onRenameCategory}
              onDeleteCategory={onDeleteCategory}
            />
          </div>

          {onOpenSuperAdmin && !tenantId && (
            <div className="lg:col-span-2 bg-white border border-[#A7F3D0] rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-[#1E293B]">
                    Multi-Restaurants (Super Admin)
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Créez, activez ou suspendez vos autres restaurants sur le même domaine Vercel.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenSuperAdmin}
                className="h-9 px-4 rounded-full bg-[#065F46] hover:bg-[#064E3B] text-white text-xs font-semibold shrink-0 inline-flex items-center justify-center gap-1.5"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Gérer mes restaurants</span>
              </button>
            </div>
          )}
        </div>
      )}

      {counterModalOpen && (
        <CounterSaleModal
          menuItems={menuItems}
          categories={categories}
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

      {/* Sticky mobile bottom tab bar for thumb-friendly navigation */}
      <nav
        aria-label="Navigation administration"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] pb-safe"
      >
        <div className="grid grid-cols-5 gap-1 px-1.5 pt-1.5">
          {ADMIN_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={`relative h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  active ? 'bg-[#ECFDF5] text-[#065F46]' : 'text-[#64748B]'
                }`}
              >
                {t.icon}
                <span>{t.shortLabel}</span>
                {t.id === 'orders' && pendingOrders.length > 0 && (
                  <span className="absolute top-1 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#059669] text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {pendingOrders.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
