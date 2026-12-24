import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  MapPin,
  QrCode,
  Receipt,
  Truck,
  Users,
  X,
  CreditCard,
  Smartphone,
  Globe,
  Banknote,
} from 'lucide-react';
import type {
  DiningTable,
  Invoice,
  Order,
  OrderStatus,
  PaidMethod,
  RestaurantSettings,
  TableZone,
} from '../types';
import {
  formatMoney,
  ORDER_SOURCE_LABELS,
  ORDER_STATUS_LABELS,
  PAID_METHODS,
  PAYMENT_LABELS,
} from '../lib/constants';
import { timestampToDate } from '../lib/firebase';

interface CashierViewProps {
  tables: DiningTable[];
  orders: Order[];
  settings: RestaurantSettings;
  onUpdateStatus: (order: Order, status: OrderStatus) => Promise<void>;
  onMarkDeliveredAndPaid: (
    order: Order,
    table: DiningTable | undefined,
    method: PaidMethod
  ) => Promise<Invoice | null>;
  onOpenQrHub: () => void;
  onViewReceipt: (invoice: Invoice, order: Order) => void;
}

const ZONE_TABS: Array<'Toutes' | TableZone> = ['Toutes', 'Salle', 'Terrasse', 'Comptoir'];

const METHOD_ICONS: Record<PaidMethod, React.ReactNode> = {
  contactless: <Smartphone className="w-4 h-4" />,
  card: <CreditCard className="w-4 h-4" />,
  online: <Globe className="w-4 h-4" />,
  cash: <Banknote className="w-4 h-4" />,
};

export const CashierView: React.FC<CashierViewProps> = ({
  tables,
  orders,
  settings,
  onUpdateStatus,
  onMarkDeliveredAndPaid,
  onOpenQrHub,
  onViewReceipt,
}) => {
  const [zone, setZone] = useState<'Toutes' | TableZone>('Toutes');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const liveOrders = useMemo(
    () =>
      orders
        .filter((o) => !['paid', 'cancelled', 'served'].includes(o.status))
        .sort((a, b) => timestampToDate(b.createdAt).getTime() - timestampToDate(a.createdAt).getTime()),
    [orders]
  );

  const filteredTables = useMemo(() => {
    const sorted = [...tables].sort((a, b) => a.number - b.number);
    return zone === 'Toutes' ? sorted : sorted.filter((t) => t.zone === zone);
  }, [tables, zone]);

  const selectedOrder = useMemo(
    () => liveOrders.find((o) => o.id === selectedOrderId) || null,
    [liveOrders, selectedOrderId]
  );

  const handleStatus = async (order: Order, next: OrderStatus) => {
    setBusyId(order.id);
    try {
      await onUpdateStatus(order, next);
      if (next === 'served') setSelectedOrderId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeliverAndPay = async (order: Order, method: PaidMethod) => {
    setBusyId(order.id);
    try {
      const table = tables.find((t) => t.id === order.tableId);
      const inv = await onMarkDeliveredAndPaid(order, table, method);
      if (inv) {
        setSelectedOrderId(null);
        onViewReceipt(inv, order);
      }
    } finally {
      setBusyId(null);
    }
  };

  const getOrderForTable = (table: DiningTable) =>
    liveOrders.find((o) => o.id === table.currentOrderId || o.tableId === table.id);

  return (
    <div className="space-y-6">
      {/* Light Crisp Cashier Bar */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#E2E8F0] shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-baseline gap-4 flex-wrap">
          <h1 className="font-display text-3xl font-semibold text-[#1E293B]">
            Caisse
          </h1>
          <span className="text-sm font-medium text-[#059669] tabular-nums">
            {liveOrders.length} en cours
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenQrHub}
          className="min-h-[44px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shrink-0 shadow-sm"
        >
          <QrCode className="w-4 h-4" />
          <span>Codes QR</span>
        </button>
      </div>

      {/* Floorplan + Deliveries */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Floorplan */}
        <div className="xl:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-display text-xl font-semibold text-[#1E293B]">Plan</h2>
            <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-full overflow-x-auto no-scrollbar">
              {ZONE_TABS.map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZone(z)}
                  className={`min-h-[36px] px-4 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 transition-colors ${
                    zone === z ? 'bg-[#059669] text-white' : 'text-[#64748B] hover:text-[#1E293B]'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-3 gap-3.5">
            {filteredTables.map((table) => {
              const order = getOrderForTable(table);
              const isNew = order?.status === 'new';
              const isReady = order?.status === 'ready';
              const isSelected = order && selectedOrderId === order.id;

              return (
                <button
                  key={table.id}
                  type="button"
                  onClick={() => order && setSelectedOrderId(order.id)}
                  disabled={!order}
                  className={`min-h-[124px] p-4 rounded-3xl border text-left flex flex-col justify-between transition-all ${
                    isSelected
                      ? 'bg-[#059669] text-white border-[#059669] shadow-lg'
                      : isReady
                      ? 'bg-[#ECFDF5] border-[#10B981] text-[#065F46] shadow-sm hover:-translate-y-0.5'
                      : isNew
                      ? 'bg-[#FFFBEB] border-[#F59E0B] text-[#92400E] shadow-sm hover:-translate-y-0.5'
                      : order
                      ? 'bg-[#F0F9FF] border-[#7DD3FC] text-[#0C4A6E] shadow-sm'
                      : 'bg-white border-[#E2E8F0] text-[#64748B] cursor-default'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div>
                      <div className="font-display text-xl font-semibold leading-tight">
                        {table.name}
                      </div>
                      <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-[#D1FAE5]' : 'opacity-70'}`}>
                        {table.zone} · {table.seats} pl.
                      </div>
                    </div>
                    <Users className="w-4 h-4 shrink-0 opacity-55" />
                  </div>

                  <div className="pt-3 mt-3 border-t border-current/10 w-full flex items-end justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {order ? ORDER_STATUS_LABELS[order.status] : 'Libre'}
                    </span>
                    {order && (
                      <span className="font-mono text-sm font-bold tabular-nums">
                        {formatMoney(order.total, settings.currency)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Delivery Queue */}
        <div className="xl:col-span-5 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#1E293B] flex items-center gap-2">
            <Truck className="w-5 h-5 text-[#059669]" />
            <span>À livrer ({liveOrders.length})</span>
          </h2>

          {liveOrders.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-[#059669] mx-auto" />
              <p className="font-display text-lg font-semibold text-[#1E293B]">Tout est livré</p>
            </div>
          ) : (
            <div className="space-y-3">
              {liveOrders.map((order) => {
                const mins = Math.max(0, Math.floor((Date.now() - timestampToDate(order.createdAt).getTime()) / 60000));
                const destination = order.deliveryPlace || order.tableName || 'Comptoir';
                const selected = selectedOrderId === order.id;

                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`w-full text-left p-4 rounded-3xl border transition-all space-y-2 ${
                      selected
                        ? 'bg-[#059669] text-white border-[#059669] shadow-lg'
                        : order.status === 'ready'
                        ? 'bg-[#ECFDF5] border-[#10B981] text-[#065F46]'
                        : order.status === 'new'
                        ? 'bg-[#FFFBEB] border-[#F59E0B] text-[#92400E]'
                        : 'bg-white border-[#E2E8F0] text-[#1E293B] hover:border-[#059669]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold tabular-nums">{order.orderNumber}</span>
                          <span className="opacity-75">{ORDER_SOURCE_LABELS[order.source]}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold mt-1">
                          <MapPin className="w-4 h-4 shrink-0" />
                          <span className="truncate">{destination}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-bold tabular-nums">
                          {formatMoney(order.total, settings.currency)}
                        </div>
                        <div className="text-[11px] flex items-center justify-end gap-1 mt-0.5 opacity-75 tabular-nums">
                          <Clock className="w-3 h-3" />
                          <span>{mins} min</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bright White Dispatch Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/25 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-[#E2E8F0]">
            <div className="p-5 border-b border-[#F1F5F9] flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-xs font-semibold text-[#059669] tabular-nums">
                  {selectedOrder.orderNumber} · {ORDER_SOURCE_LABELS[selectedOrder.source]}
                </div>
                <h3 className="font-display text-2xl font-semibold text-[#1E293B] mt-0.5 flex items-center gap-1.5">
                  <MapPin className="w-5 h-5 text-[#059669] shrink-0" />
                  <span>{selectedOrder.deliveryPlace || selectedOrder.tableName || 'Comptoir'}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="w-9 h-9 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4 space-y-2">
                {selectedOrder.items.map((it, idx) => (
                  <div key={`${it.menuItemId}-${idx}`} className="flex justify-between text-sm">
                    <span className="text-[#1E293B]">
                      <span className="font-mono text-xs text-[#059669] font-bold mr-2 tabular-nums">
                        {it.quantity}×
                      </span>
                      {it.name}
                    </span>
                    <span className="font-mono tabular-nums text-[#475569]">
                      {formatMoney(it.price * it.quantity, settings.currency)}
                    </span>
                  </div>
                ))}
                {selectedOrder.notes && (
                  <p className="text-xs text-[#92400E] bg-[#FFFBEB] p-2.5 rounded-xl mt-2">
                    {selectedOrder.notes}
                  </p>
                )}
                <div className="flex justify-between pt-3 border-t border-[#E2E8F0] font-bold text-base text-[#1E293B]">
                  <span>Total</span>
                  <span className="font-mono text-[#065F46] tabular-nums">
                    {formatMoney(selectedOrder.total, settings.currency)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {selectedOrder.status === 'new' && (
                  <button
                    type="button"
                    disabled={busyId === selectedOrder.id}
                    onClick={() => handleStatus(selectedOrder, 'preparing')}
                    className="min-h-[44px] rounded-full bg-[#EFF6FF] border border-[#93C5FD] text-[#1D4ED8] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <ChefHat className="w-4 h-4" />
                    <span>Préparer</span>
                  </button>
                )}
                {(selectedOrder.status === 'new' || selectedOrder.status === 'preparing') && (
                  <button
                    type="button"
                    disabled={busyId === selectedOrder.id}
                    onClick={() => handleStatus(selectedOrder, 'ready')}
                    className="min-h-[44px] rounded-full bg-[#FFFBEB] border border-[#F59E0B] text-[#92400E] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Truck className="w-4 h-4" />
                    <span>Prête</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#F1F5F9]">
                {PAID_METHODS.map((method) => (
                  <button
                    key={method}
                    type="button"
                    disabled={busyId === selectedOrder.id}
                    onClick={() => handleDeliverAndPay(selectedOrder, method)}
                    className="min-h-[44px] rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#047857] transition-colors"
                  >
                    {METHOD_ICONS[method]}
                    <span>{PAYMENT_LABELS[method]}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busyId === selectedOrder.id}
                onClick={() => handleStatus(selectedOrder, 'served')}
                className="w-full min-h-[42px] rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] flex items-center justify-center gap-1.5"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>Marquer livrée</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
