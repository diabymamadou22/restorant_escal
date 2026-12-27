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
import { formatMoney, formatTime, PAYMENT_LABELS } from '../lib/constants';
import { toDateOrNull } from '../lib/firebase';
import type { CategoryItem } from '../lib/categories';
import { CounterSaleModal } from './CounterSaleModal';
import { RapportZModal } from './RapportZModal';

interface CashierViewProps {
  tables: DiningTable[];
  menuItems: MenuItem[];
  categories: CategoryItem[];
  orders: Order[];
  invoices: Invoice[];
  settings: RestaurantSettings;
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
  onDismissWaiterCall?: (table: DiningTable) => Promise<void>;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
}

const ZONES: Array<'Toutes' | TableZone> = ['Toutes', 'Salle', 'Terrasse', 'Comptoir'];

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
  orders,
  invoices,
  settings,
  onAcceptOrder,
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

  const paidOrderIds = useMemo(
    () => new Set(invoices.map((inv) => inv.orderId)),
    [invoices]
  );

  const pendingTableOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id) &&
            isTableQrOrder(o)
        )
        .sort((a, b) => (toDateOrNull(a.createdAt)?.getTime() || 0) - (toDateOrNull(b.createdAt)?.getTime() || 0)),
    [orders, paidOrderIds]
  );

  const pendingOtherOrders = useMemo(
    () =>
      orders
        .filter(
          (o) =>
            ['new', 'preparing', 'ready', 'served'].includes(o.status) &&
            !paidOrderIds.has(o.id) &&
            !isTableQrOrder(o)
        )
        .sort((a, b) => (toDateOrNull(a.createdAt)?.getTime() || 0) - (toDateOrNull(b.createdAt)?.getTime() || 0)),
    [orders, paidOrderIds]
  );

  const pendingByTableId = useMemo(() => {
    const map = new Map<string, Order>();
    pendingTableOrders.forEach((o) => {
      if (o.tableId && !map.has(o.tableId)) map.set(o.tableId, o);
    });
    return map;
  }, [pendingTableOrders]);

  const todayStats = useMemo(() => {
    const now = new Date();
    let tableTotal = 0;
    let counterTotal = 0;
    invoices.forEach((inv) => {
      const d = toDateOrNull(inv.issuedAt);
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

  const handleAccept = async (order: Order) => {
    if (busyKey) return;
    setErrorMsg(null);
    setBusyKey(`${order.id}:accept`);
    try {
      await onAcceptOrder(order);
      setCancelNotice(`${order.orderNumber} acceptée.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'accepter.");
    } finally {
      setBusyKey(null);
    }
  };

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
        setCancelNotice(`${order.orderNumber} encaissée.`);
        onViewReceipt(invoice, { ...order, status: 'paid', paymentMethod: method });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erreur d'encaissement.");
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
      setCancelNotice(`${order.orderNumber} annulée.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible d'annuler.");
    } finally {
      setCancellingId(null);
    }
  };

  const handleSelectTable = (table: DiningTable) => {
    const ord = pendingByTableId.get(table.id);
    if (table.status === 'bill' && onDismissWaiterCall) {
      void onDismissWaiterCall(table).catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : "Impossible d'effacer l'appel serveur.");
      });
    }
    if (!ord) return;
    setSelectedOrderId(ord.id);
    const el = cardRefs.current[ord.id];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const renderPendingCard = (order: Order, isCounterFallback = false) => {
    const created = toDateOrNull(order.createdAt);
    const tableLabel = order.tableName || order.deliveryPlace || 'Comptoir';
    const isSelected = selectedOrderId === order.id;
    const isOrderBusy = busyKey?.startsWith(`${order.id}:`) || false;

    const isNew = order.status === 'new';

    return (
      <div
        key={order.id}
        ref={(el) => {
          cardRefs.current[order.id] = el;
        }}
        className={`bg-white rounded-2xl border p-2.5 flex flex-col justify-between gap-2 ${
          isSelected
            ? 'border-[#059669] ring-2 ring-[#059669]/20'
            : isNew
            ? 'border-[#F59E0B] ring-1 ring-[#F59E0B]/25'
            : 'border-[#E2E8F0]'
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                  isCounterFallback
                    ? 'bg-[#FEF3C7] text-[#92400E]'
                    : 'bg-[#065F46] text-white'
                }`}
              >
                {isCounterFallback ? <Store className="w-3 h-3" /> : <Utensils className="w-3 h-3" />}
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
              <span className="font-mono text-xs font-semibold text-[#1E293B] truncate">
                {order.orderNumber}
              </span>
            </div>
            {created && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B] font-mono tabular-nums shrink-0">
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
                <div className="min-w-0 truncate">
                  <span className="font-mono font-semibold text-[#059669] mr-1">
                    {item.quantity}×
                  </span>
                  <span className="text-[#1E293B] font-medium">{item.name}</span>
                </div>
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

          <div className="flex items-center justify-between gap-2">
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
            onClick={() => void handleValidate(order, 'cash')}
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
                onClick={() => void handleCancelConfirm(order)}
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
              className="h-10 sm:h-9 px-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] flex items-center gap-1 shrink-0"
              aria-label="Annuler"
            >
              <Ban className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <h1 className="font-display text-xl font-semibold text-[#1E293B]">Caisse</h1>
        <div className="grid grid-cols-2 sm:flex items-center gap-1.5 shrink-0">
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
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-1.5">
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
          <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1 truncate">
            <QrCode className="w-3 h-3 text-[#059669] shrink-0" />
            Tables
          </p>
          <p className="font-mono text-sm sm:text-lg font-bold text-[#065F46] tabular-nums">
            {formatMoney(todayStats.tableTotal, currency)}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
          <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1 truncate">
            <Store className="w-3 h-3 text-[#D97706] shrink-0" />
            Comptoir
          </p>
          <p className="font-mono text-sm sm:text-lg font-bold text-[#B45309] tabular-nums">
            {formatMoney(todayStats.counterTotal, currency)}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-xl px-2.5 py-2">
          <p className="text-[11px] font-semibold text-[#64748B] truncate">Total jour</p>
          <p className="font-mono text-sm sm:text-lg font-bold text-[#1E293B] tabular-nums">
            {formatMoney(todayStats.total, currency)}
          </p>
        </div>
      </div>

      {cancelNotice && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2">
          <span>{cancelNotice}</span>
          <button type="button" onClick={() => setCancelNotice(null)} className="underline font-semibold">
            OK
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-medium px-2.5 py-1.5 rounded-xl">
          {errorMsg}
        </div>
      )}

      {/* Pending QR Table Orders */}
      <section className="space-y-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[#065F46] flex items-center gap-1.5">
          <QrCode className="w-3.5 h-3.5" />
          Tables (QR) · {pendingTableOrders.length}
        </h2>
        {pendingTableOrders.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl px-3 py-4 text-center text-xs text-[#64748B]">
            Aucune commande en attente
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {pendingTableOrders.map((order) => renderPendingCard(order, false))}
          </div>
        )}
      </section>

      {pendingOtherOrders.length > 0 && (
        <section className="space-y-1.5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[#92400E] flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5" />
            Autres · {pendingOtherOrders.length}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {pendingOtherOrders.map((order) => renderPendingCard(order, true))}
          </div>
        </section>
      )}

      {/* Tables */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
            Tables ({tables.length})
          </h2>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {ZONES.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoneFilter(z)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  zoneFilter === z
                    ? 'bg-[#065F46] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569]'
                }`}
              >
                {z}
              </button>
            ))}
          </div>
        </div>

        {sortedTables.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-3 text-center text-xs text-[#64748B]">
            Aucune table
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5">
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
                  className={`text-left rounded-xl border px-2.5 py-2 ${
                    callingWaiter
                      ? 'bg-[#FFFBEB] border-[#F59E0B] ring-1 ring-[#F59E0B]/30 cursor-pointer'
                      : occupied
                      ? 'bg-[#ECFDF5] border-[#059669] cursor-pointer'
                      : 'bg-white border-[#E2E8F0] opacity-85 cursor-default'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display font-semibold text-xs text-[#1E293B] truncate">
                      {table.name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[10px] text-[#64748B] shrink-0">
                      <Users className="w-3 h-3" />
                      {table.seats}
                    </span>
                  </div>
                  <div className="mt-1">
                    {callingWaiter && (
                      <div className="flex items-center gap-1 text-[10px] font-bold text-[#B45309]">
                        <BellRing className="w-3 h-3 animate-bounce" />
                        <span>Appel</span>
                      </div>
                    )}
                    {activeOrder ? (
                      <span className="block font-mono text-[11px] font-bold text-[#059669] tabular-nums">
                        {formatMoney(activeOrder.total, currency)}
                      </span>
                    ) : !callingWaiter ? (
                      <span className="text-[10px] text-[#64748B]">Libre</span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Sales */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
            Dernières ventes
          </h2>
          <div className="flex items-center gap-1">
            {([
              { id: 'all', label: 'Toutes' },
              { id: 'table', label: 'QR' },
              { id: 'counter', label: 'Comptoir' },
            ] as const).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHistoryFilter(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  historyFilter === f.id
                    ? 'bg-[#065F46] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 text-center text-xs text-[#64748B]">
            Aucune vente
          </div>
        ) : (
          <>
            {/* Mobile touch-friendly sales cards */}
            <div className="sm:hidden space-y-2">
              {filteredInvoices.map((inv) => {
                const isTable = isTableQrInvoice(inv);
                return (
                  <div
                    key={inv.id}
                    className="bg-white border border-[#E2E8F0] rounded-2xl p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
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
                      <p className="font-mono text-sm font-bold text-[#065F46] tabular-nums">
                        {formatMoney(inv.total, currency)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewReceipt(inv, ordersById.get(inv.orderId))}
                      className="h-10 px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] flex items-center gap-1.5 shrink-0 active:bg-[#F8FAFC]"
                    >
                      <Receipt className="w-4 h-4 text-[#059669]" />
                      <span>Reçu</span>
                    </button>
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
                      <th className="py-1.5 px-2">Origine</th>
                      <th className="py-1.5 px-2">Paiement</th>
                      <th className="py-1.5 px-2 text-right">Montant</th>
                      <th className="py-1.5 px-2 text-right">Reçu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] text-xs">
                    {filteredInvoices.map((inv) => {
                      const isTable = isTableQrInvoice(inv);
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
                          <td className="py-1.5 px-2 font-medium text-[#1E293B] whitespace-nowrap">
                            {inv.tableName || 'Comptoir'}
                          </td>
                          <td className="py-1.5 px-2 text-[#475569] whitespace-nowrap">
                            {PAYMENT_LABELS[inv.paymentMethod]}
                          </td>
                          <td className="py-1.5 px-2 font-mono font-bold text-[#065F46] tabular-nums text-right whitespace-nowrap">
                            {formatMoney(inv.total, currency)}
                          </td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onViewReceipt(inv, ordersById.get(inv.orderId))}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#1E293B] hover:border-[#059669]"
                            >
                              <Receipt className="w-3 h-3" />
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
          </>
        )}
      </section>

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
    </div>
  );
};
