import React, { useMemo, useRef, useState } from 'react';
import {
  Ban,
  BellRing,
  CheckCircle2,
  Clock,
  FileBarChart2,
  Loader2,
  Plus,
  QrCode,
  Receipt,
  Store,
  Users,
  Utensils,
} from 'lucide-react';
import type {
  DiningTable,
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
  TableZone,
} from '../types';
import {
  formatMoney,
  formatTime,
  PAYMENT_LABELS,
} from '../lib/constants';
import type { CategoryItem } from '../lib/categories';
import { CounterSaleModal } from './CounterSaleModal';
import { RapportZModal } from './RapportZModal';

interface CashierViewProps {
  tables: DiningTable[];
  menuItems: MenuItem[];
  categories: CategoryItem[];
  dishCategoryLabels: Record<string, string>;
  orders: Order[];
  invoices: Invoice[];
  settings: RestaurantSettings;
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
  onDismissWaiterCall?: (table: DiningTable) => Promise<void>;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
}

const ZONES: Array<'Toutes' | TableZone> = ['Toutes', 'Salle', 'Terrasse', 'Comptoir'];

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

function isTableQrOrder(order: Order): boolean {
  return order.source === 'table' || Boolean(order.tableId);
}

function isTableQrInvoice(inv: Invoice): boolean {
  return inv.source === 'table';
}

export const CashierView: React.FC<CashierViewProps> = ({
  tables,
  menuItems,
  categories,
  dishCategoryLabels,
  orders,
  invoices,
  settings,
  onMarkDeliveredAndPaid,
  onDirectCounterSale,
  onCancelOrder,
  onDismissWaiterCall,
  onViewReceipt,
}) => {
  const [zoneFilter, setZoneFilter] = useState<'Toutes' | TableZone>('Toutes');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'table' | 'counter'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [counterModalOpen, setCounterModalOpen] = useState(false);
  const [rapportZOpen, setRapportZOpen] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const currency = settings.currency || 'XOF';

  // Any order that already has an invoice is considered validated & in history
  const paidOrderIds = useMemo(
    () => new Set(invoices.map((inv) => inv.orderId)),
    [invoices]
  );

  // Separate incoming table QR orders (pending validation & receipt)
  const pendingTableOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id) &&
            isTableQrOrder(o)
        )
        .sort((a, b) => (toDate(a.createdAt)?.getTime() || 0) - (toDate(b.createdAt)?.getTime() || 0)),
    [orders, paidOrderIds]
  );

  // Any other pending order (fallback safety if a guest opened menu without a table)
  const pendingOtherOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id) &&
            !isTableQrOrder(o)
        )
        .sort((a, b) => (toDate(a.createdAt)?.getTime() || 0) - (toDate(b.createdAt)?.getTime() || 0)),
    [orders, paidOrderIds]
  );

  const pendingByTableId = useMemo(() => {
    const map = new Map<string, Order>();
    pendingTableOrders.forEach((o) => {
      if (o.tableId && !map.has(o.tableId)) {
        map.set(o.tableId, o);
      }
    });
    return map;
  }, [pendingTableOrders]);

  const todayStats = useMemo(() => {
    const now = new Date();
    let tableTotal = 0;
    let counterTotal = 0;
    invoices.forEach((inv) => {
      const d = toDate(inv.issuedAt);
      if (d && isSameDay(d, now)) {
        if (isTableQrInvoice(inv)) tableTotal += inv.total || 0;
        else counterTotal += inv.total || 0;
      }
    });
    return { tableTotal, counterTotal, total: tableTotal + counterTotal };
  }, [invoices]);

  const filteredInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => {
          if (historyFilter === 'table') return isTableQrInvoice(inv);
          if (historyFilter === 'counter') return !isTableQrInvoice(inv);
          return true;
        })
        .slice(0, 50),
    [invoices, historyFilter]
  );

  const ordersById = useMemo(() => {
    const map = new Map<string, Order>();
    orders.forEach((o) => map.set(o.id, o));
    return map;
  }, [orders]);

  const sortedTables = useMemo(() => {
    const list = [...tables].sort((a, b) => a.number - b.number);
    return zoneFilter === 'Toutes' ? list : list.filter((t) => t.zone === zoneFilter);
  }, [tables, zoneFilter]);

  const handleValidate = async (order: Order, method: PaidMethod) => {
    if (busyKey) return;
    setErrorMsg(null);
    setBusyKey(`${order.id}:${method}`);
    try {
      const matchedTable = order.tableId
        ? tables.find((t) => t.id === order.tableId)
        : undefined;
      const invoice = await onMarkDeliveredAndPaid(order, matchedTable, method);
      if (invoice) {
        if (selectedOrderId === order.id) setSelectedOrderId(null);
        setCancelNotice(
          `Commande ${order.orderNumber} validée et déplacée dans l’historique.`
        );
        onViewReceipt(invoice, { ...order, status: 'paid', paymentMethod: method });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Impossible d'encaisser cette commande. Réessayez."
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelConfirm = async (order: Order) => {
    if (cancellingId) return;
    setErrorMsg(null);
    setCancelNotice(null);
    setCancellingId(order.id);
    try {
      await onCancelOrder(order);
      setConfirmCancelId(null);
      setCancelNotice(`Commande ${order.orderNumber} annulée · stock remis à jour.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Impossible d'annuler cette commande."
      );
    } finally {
      setCancellingId(null);
    }
  };

  const handleSelectTable = (table: DiningTable) => {
    const ord = pendingByTableId.get(table.id);
    if (table.status === 'bill' && onDismissWaiterCall) {
      void onDismissWaiterCall(table);
    }
    if (!ord) return;
    setSelectedOrderId(ord.id);
    const el = cardRefs.current[ord.id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const renderPendingCard = (order: Order, isCounterFallback = false) => {
    const created = toDate(order.createdAt);
    const tableLabel = order.tableName || order.deliveryPlace || 'Comptoir';
    const isSelected = selectedOrderId === order.id;
    const isOrderBusy = busyKey?.startsWith(`${order.id}:`) || false;

    return (
      <div
        key={order.id}
        ref={(el) => {
          cardRefs.current[order.id] = el;
        }}
        className={`bg-white rounded-3xl border transition-all p-5 flex flex-col justify-between gap-4 shadow-sm ${
          isSelected
            ? 'border-[#059669] ring-2 ring-[#059669]/20'
            : 'border-[#E2E8F0]'
        }`}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                  isCounterFallback
                    ? 'bg-[#FEF3C7] text-[#92400E]'
                    : 'bg-[#065F46] text-white'
                }`}
              >
                {isCounterFallback ? (
                  <Store className="w-3.5 h-3.5" />
                ) : (
                  <Utensils className="w-3.5 h-3.5" />
                )}
                {tableLabel}
              </span>
              <span className="font-mono text-sm font-semibold text-[#1E293B]">
                {order.orderNumber}
              </span>
            </div>
            {created && (
              <span className="inline-flex items-center gap-1 text-xs text-[#64748B] font-mono tabular-nums shrink-0">
                <Clock className="w-3.5 h-3.5" />
                {formatTime(created)}
              </span>
            )}
          </div>

          {order.customerName && (
            <p className="text-xs font-medium text-[#475569]">
              Client : <span className="text-[#1E293B] font-semibold">{order.customerName}</span>
            </p>
          )}

          <ul className="divide-y divide-[#F1F5F9] border-t border-b border-[#F1F5F9] py-1">
            {order.items.map((item, idx) => (
              <li
                key={`${item.menuItemId}-${idx}`}
                className="py-1.5 flex items-baseline justify-between gap-3 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-[#059669] mr-1.5">
                    {item.quantity}×
                  </span>
                  <span className="text-[#1E293B] font-medium">{item.name}</span>
                </div>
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

          <div className="flex items-center justify-between gap-2 pt-1">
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
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
              Valider la vente &amp; donner le reçu
            </p>
            {confirmCancelId === order.id ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={cancellingId === order.id}
                  onClick={() => void handleCancelConfirm(order)}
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
            onClick={() => void handleValidate(order, 'cash')}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-60"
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
  };

  return (
    <div className="space-y-6">
      {/* Header with prominent Direct Counter Sale button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1E293B]">
            Caisse
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Validez les commandes QR des tables ou faites une vente directe au comptoir.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => setRapportZOpen(true)}
            className="min-h-[46px] px-4 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-sm font-semibold hover:border-[#059669] hover:text-[#065F46] transition-colors flex items-center justify-center gap-2"
          >
            <FileBarChart2 className="w-4 h-4 text-[#059669]" />
            <span>Rapport Z</span>
          </button>
          <button
            type="button"
            onClick={() => setCounterModalOpen(true)}
            className="min-h-[46px] px-6 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <Store className="w-4 h-4" />
            <Plus className="w-4 h-4 -ml-1" />
            <span>Vente directe · Comptoir</span>
          </button>
        </div>
      </div>

      {/* Today's separated caisse summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
          <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-[#059669]" />
            Tables (QR) aujourd’hui
          </p>
          <p className="font-mono text-2xl font-bold text-[#065F46] tabular-nums mt-1">
            {formatMoney(todayStats.tableTotal, currency)}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
          <p className="text-xs font-semibold text-[#64748B] flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-[#D97706]" />
            Comptoir aujourd’hui
          </p>
          <p className="font-mono text-2xl font-bold text-[#B45309] tabular-nums mt-1">
            {formatMoney(todayStats.counterTotal, currency)}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-4">
          <p className="text-xs font-semibold text-[#64748B]">Total caisse du jour</p>
          <p className="font-mono text-2xl font-bold text-[#1E293B] tabular-nums mt-1">
            {formatMoney(todayStats.total, currency)}
          </p>
        </div>
      </div>

      {cancelNotice && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium px-4 py-3 rounded-2xl flex items-center justify-between gap-2">
          <span>{cancelNotice}</span>
          <button
            type="button"
            onClick={() => setCancelNotice(null)}
            className="underline font-semibold shrink-0"
          >
            Fermer
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium px-4 py-3 rounded-2xl">
          {errorMsg}
        </div>
      )}

      {/* SECTION 1: QR TABLE ORDERS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[#065F46] flex items-center gap-2">
            <QrCode className="w-4 h-4" />
            Commandes à table (QR) · {pendingTableOrders.length}
          </h2>
        </div>

        {pendingTableOrders.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-3xl p-8 text-center">
            <div className="w-11 h-11 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto mb-2.5">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="font-display text-lg font-semibold text-[#1E293B]">
              Aucune commande à table en attente
            </p>
            <p className="text-xs text-[#64748B] mt-1">
              Lorsqu’un client scanne le QR d’une table et commande, elle apparaît ici.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {pendingTableOrders.map((order) => renderPendingCard(order, false))}
          </div>
        )}
      </section>

      {/* Fallback pending mobile orders (without table) */}
      {pendingOtherOrders.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[#92400E] flex items-center gap-2">
            <Store className="w-4 h-4" />
            Autres commandes en attente · {pendingOtherOrders.length}
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {pendingOtherOrders.map((order) => renderPendingCard(order, true))}
          </div>
        </section>
      )}

      {/* SECTION 2: COMPACT TABLES STATUS */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[#475569]">
            Tables ({tables.length})
          </h2>
          <div className="flex items-center gap-1.5 flex-wrap">
            {ZONES.map((z) => {
              const active = zoneFilter === z;
              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#065F46] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
                  }`}
                >
                  {z}
                </button>
              );
            })}
          </div>
        </div>

        {sortedTables.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-center text-xs text-[#64748B]">
            Aucune table dans cette zone.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {sortedTables.map((table) => {
              const activeOrder = pendingByTableId.get(table.id);
              const occupied = Boolean(activeOrder);
              const callingWaiter = table.status === 'bill';
              return (
                <button
                  key={table.id}
                  type="button"
                  disabled={!occupied && !callingWaiter}
                  onClick={() => handleSelectTable(table)}
                  className={`text-left rounded-2xl border p-3.5 transition-all ${
                    callingWaiter
                      ? 'bg-[#FFFBEB] border-[#F59E0B] ring-2 ring-[#F59E0B]/30 hover:shadow-md cursor-pointer'
                      : occupied
                      ? 'bg-[#ECFDF5] border-[#059669] hover:shadow-md cursor-pointer'
                      : 'bg-white border-[#E2E8F0] opacity-85 cursor-default'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-semibold text-sm text-[#1E293B] truncate">
                      {table.name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-[#64748B] shrink-0">
                      <Users className="w-3 h-3" />
                      {table.seats}
                    </span>
                  </div>
                  <div className="mt-2">
                    {callingWaiter && (
                      <div className="flex items-center gap-1 text-[11px] font-bold text-[#B45309] mb-1">
                        <BellRing className="w-3 h-3 animate-bounce" />
                        <span>Appel serveur ! (Compris)</span>
                      </div>
                    )}
                    {activeOrder ? (
                      <div className="space-y-0.5">
                        <span className="block text-[11px] font-semibold text-[#065F46]">
                          Commande QR en cours
                        </span>
                        <span className="block font-mono text-xs font-bold text-[#059669] tabular-nums">
                          {formatMoney(activeOrder.total, currency)}
                        </span>
                      </div>
                    ) : !callingWaiter ? (
                      <span className="text-[11px] font-medium text-[#64748B]">
                        Libre
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 3: RECENT SALES SEPARATED (TABLES QR vs COMPTOIR) */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[#475569]">
            Dernières ventes encaissées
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
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-center text-xs text-[#64748B]">
            Aucune vente dans cette catégorie.
          </div>
        ) : (
          <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Origine</th>
                    <th className="py-2.5 px-4">Paiement</th>
                    <th className="py-2.5 px-4 text-right">Montant</th>
                    <th className="py-2.5 px-4 text-right">Reçu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-sm">
                  {filteredInvoices.map((inv) => {
                    const isTable = isTableQrInvoice(inv);
                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              isTable
                                ? 'bg-[#ECFDF5] text-[#065F46]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {isTable ? 'QR Table' : 'Comptoir'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-[#1E293B] whitespace-nowrap">
                          {inv.tableName || 'Comptoir'}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                          {PAYMENT_LABELS[inv.paymentMethod]}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs font-bold text-[#065F46] tabular-nums text-right whitespace-nowrap">
                          {formatMoney(inv.total, currency)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewReceipt(inv, ordersById.get(inv.orderId))}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:border-[#059669] hover:text-[#065F46]"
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
