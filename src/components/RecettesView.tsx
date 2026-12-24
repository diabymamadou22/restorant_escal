import React, { useMemo, useState } from 'react';
import {
  Banknote,
  CreditCard,
  Download,
  Globe,
  Printer,
  Smartphone,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  Invoice,
  MenuItem,
  Order,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import {
  formatMoney,
  ORDER_SOURCE_LABELS,
  PAID_METHODS,
  PAYMENT_LABELS,
} from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import { DishImage } from './DishImage';

interface RecettesViewProps {
  invoices: Invoice[];
  orders: Order[];
  menuItems: MenuItem[];
  settings: RestaurantSettings;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
  onExportCsv: (filteredInvoices: Invoice[]) => void;
}

type PeriodKey = 'today' | 'week' | 'month' | 'all';

const PERIODS: Array<{ key: PeriodKey; label: string }> = [
  { key: 'today', label: "Aujourd'hui" },
  { key: 'week', label: '7 jours' },
  { key: 'month', label: '30 jours' },
  { key: 'all', label: 'Tout' },
];

const PAYMENT_ICONS: Record<PaidMethod, React.ReactNode> = {
  contactless: <Smartphone className="w-4 h-4 text-[#059669]" />,
  card: <CreditCard className="w-4 h-4 text-[#059669]" />,
  online: <Globe className="w-4 h-4 text-[#059669]" />,
  cash: <Banknote className="w-4 h-4 text-[#059669]" />,
};

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export const RecettesView: React.FC<RecettesViewProps> = ({
  invoices,
  orders,
  menuItems,
  settings,
  onViewReceipt,
  onExportCsv,
}) => {
  const [period, setPeriod] = useState<PeriodKey>('today');

  const isInPeriod = (date: Date, key: PeriodKey): boolean => {
    if (key === 'all') return true;
    const now = new Date();
    const todayStart = startOfDay(now).getTime();
    const target = startOfDay(date).getTime();
    if (key === 'today') return target === todayStart;
    if (key === 'week') return todayStart - target < 7 * 86400000;
    return todayStart - target < 30 * 86400000;
  };

  const data = useMemo(() => {
    const filteredInvoices = invoices.filter((inv) =>
      isInPeriod(timestampToDate(inv.issuedAt), period)
    );
    const filteredOrders = orders.filter(
      (o) => o.status !== 'cancelled' && isInPeriod(timestampToDate(o.createdAt), period)
    );

    const totalTtc = filteredInvoices.reduce((s, inv) => s + inv.total, 0);
    const totalTax = filteredInvoices.reduce((s, inv) => s + inv.taxAmount, 0);
    const totalDiscount = filteredInvoices.reduce((s, inv) => s + inv.discount, 0);
    const totalHt = Math.max(0, totalTtc - totalTax);
    const avgTicket = filteredInvoices.length > 0 ? totalTtc / filteredInvoices.length : 0;

    // Expected revenue from orders not yet turned into invoices
    const invoicedOrderIds = new Set(invoices.map((i) => i.orderId));
    const pendingOrders = filteredOrders.filter(
      (o) => o.status !== 'paid' && !invoicedOrderIds.has(o.id)
    );
    const pendingTotal = pendingOrders.reduce((s, o) => s + o.total, 0);

    // Breakdown by payment method
    const byPayment = PAID_METHODS.map((method) => {
      const matching = filteredInvoices.filter((inv) => inv.paymentMethod === method);
      const amount = matching.reduce((s, inv) => s + inv.total, 0);
      return {
        method,
        label: PAYMENT_LABELS[method],
        count: matching.length,
        amount,
        percent: totalTtc > 0 ? Math.round((amount / totalTtc) * 100) : 0,
      };
    });

    // Breakdown by day for chart
    const dayMap = new Map<string, { label: string; sortKey: number; total: number; count: number }>();
    filteredInvoices.forEach((inv) => {
      const d = timestampToDate(inv.issuedAt);
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      const prev = dayMap.get(dayKey);
      if (prev) {
        prev.total += inv.total;
        prev.count += 1;
      } else {
        dayMap.set(dayKey, {
          label,
          sortKey: startOfDay(d).getTime(),
          total: inv.total,
          count: 1,
        });
      }
    });
    const dailyChart = [...dayMap.values()].sort((a, b) => a.sortKey - b.sortKey);

    // Breakdown by dish
    const dishMap = new Map<string, { id: string; name: string; qty: number; revenue: number }>();
    filteredOrders.forEach((o) => {
      o.items.forEach((it) => {
        const key = it.menuItemId || it.name;
        const prev = dishMap.get(key);
        if (prev) {
          prev.qty += it.quantity;
          prev.revenue += it.price * it.quantity;
        } else {
          dishMap.set(key, {
            id: it.menuItemId,
            name: it.name,
            qty: it.quantity,
            revenue: it.price * it.quantity,
          });
        }
      });
    });
    const dishStats = [...dishMap.values()].sort((a, b) => b.revenue - a.revenue);

    return {
      filteredInvoices,
      totalTtc,
      totalTax,
      totalHt,
      totalDiscount,
      avgTicket,
      pendingOrdersCount: pendingOrders.length,
      pendingTotal,
      byPayment,
      dailyChart,
      dishStats,
    };
  }, [invoices, orders, period]);

  const findMenuItem = (id: string) => menuItems.find((m) => m.id === id);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-full self-start overflow-x-auto max-w-full no-scrollbar">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              className={`min-h-[38px] px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                period === p.key
                  ? 'bg-[#059669] text-white'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onExportCsv(data.filteredInvoices)}
          disabled={data.filteredInvoices.length === 0}
          className="min-h-[40px] px-4 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 self-start sm:self-auto shrink-0"
        >
          <Download className="w-4 h-4 text-[#059669]" />
          <span>Exporter CSV</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
          <div className="text-xs text-[#64748B]">Recette encaissée (TTC)</div>
          <div className="font-mono text-2xl font-semibold text-[#065F46] mt-2 tabular-nums">
            {formatMoney(data.totalTtc, settings.currency)}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {data.filteredInvoices.length} encaissement{data.filteredInvoices.length > 1 ? 's' : ''}
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
          <div className="text-xs text-[#64748B]">Recette nette (HT)</div>
          <div className="font-mono text-2xl font-semibold text-[#1E293B] mt-2 tabular-nums">
            {formatMoney(data.totalHt, settings.currency)}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            TVA : {formatMoney(data.totalTax, settings.currency)}
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
          <div className="text-xs text-[#64748B]">Panier moyen</div>
          <div className="font-mono text-2xl font-semibold text-[#1E293B] mt-2 tabular-nums">
            {formatMoney(data.avgTicket, settings.currency)}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            Remises : {formatMoney(data.totalDiscount, settings.currency)}
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
          <div className="text-xs text-[#64748B]">Commandes à encaisser</div>
          <div className="font-mono text-2xl font-semibold text-[#D97706] mt-2 tabular-nums">
            {formatMoney(data.pendingTotal, settings.currency)}
          </div>
          <div className="text-xs text-[#64748B] mt-1 tabular-nums">
            {data.pendingOrdersCount} commande{data.pendingOrdersCount > 1 ? 's' : ''} ouverte{data.pendingOrdersCount > 1 ? 's' : ''}
          </div>
        </div>
      </div>

      {/* Payment breakdown + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            Par mode de paiement
          </h2>
          <div className="space-y-4">
            {data.byPayment.map((row) => (
              <div key={row.method} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    {PAYMENT_ICONS[row.method]}
                    <span className="font-medium text-[#1E293B] truncate">{row.label}</span>
                    <span className="text-xs text-[#94A3B8] tabular-nums">· {row.count}</span>
                  </div>
                  <span className="font-mono font-semibold text-[#1E293B] tabular-nums shrink-0">
                    {formatMoney(row.amount, settings.currency)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#059669] transition-all duration-300"
                    style={{ width: `${row.percent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            Évolution des recettes
          </h2>
          {data.dailyChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-sm text-[#64748B]">
              Aucun encaissement sur cette période.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailyChart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => [formatMoney(Number(val), settings.currency), 'Recette TTC']}
                    contentStyle={{
                      borderRadius: 16,
                      border: '1px solid #E2E8F0',
                      fontSize: 12,
                      boxShadow: '0 8px 24px -6px rgba(15,23,42,0.08)',
                    }}
                  />
                  <Bar dataKey="total" fill="#059669" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Revenue by dish */}
      <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            Recettes par plat
          </h2>
          <span className="text-xs text-[#64748B] tabular-nums">
            {data.dishStats.length} plat{data.dishStats.length > 1 ? 's' : ''}
          </span>
        </div>

        {data.dishStats.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Aucune vente de plat enregistrée sur cette période.
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {data.dishStats.map((dish) => {
              const menuRef = findMenuItem(dish.id);
              return (
                <div key={dish.id || dish.name} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <DishImage
                      src={menuRef?.imageUrl}
                      alt={dish.name}
                      category={menuRef?.category || 'Plats'}
                      className="w-11 h-11 rounded-xl shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1E293B] truncate">{dish.name}</div>
                      <div className="text-xs text-[#64748B] tabular-nums">
                        {dish.qty} vendu{dish.qty > 1 ? 's' : ''}
                        {menuRef ? ` · ${menuRef.category}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-semibold text-[#065F46] tabular-nums shrink-0">
                    {formatMoney(dish.revenue, settings.currency)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Detailed receipts list */}
      <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            Détail des encaissements
          </h2>
          <span className="text-xs text-[#64748B] tabular-nums">
            {data.filteredInvoices.length} ligne{data.filteredInvoices.length > 1 ? 's' : ''}
          </span>
        </div>

        {data.filteredInvoices.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            Aucun encaissement enregistré sur cette période.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-left text-xs text-[#64748B]">
                <tr>
                  <th className="py-3 px-4 font-medium">Facture</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Canal</th>
                  <th className="py-3 px-4 font-medium">Paiement</th>
                  <th className="py-3 px-4 font-medium text-right">Total TTC</th>
                  <th className="py-3 px-4 font-medium text-right">Reçu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {data.filteredInvoices.map((inv) => {
                  const d = timestampToDate(inv.issuedAt);
                  const linkedOrder = orders.find((o) => o.id === inv.orderId);
                  return (
                    <tr key={inv.id} className="hover:bg-[#F8FAFC]/60">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-[#1E293B] tabular-nums whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                        {d.toLocaleDateString('fr-FR')} {d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] whitespace-nowrap">
                        {ORDER_SOURCE_LABELS[inv.source]}
                        {inv.tableName ? ` · ${inv.tableName}` : ''}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569] whitespace-nowrap">
                        {PAYMENT_LABELS[inv.paymentMethod]}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-right text-[#065F46] tabular-nums whitespace-nowrap">
                        {formatMoney(inv.total, settings.currency)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onViewReceipt(inv, linkedOrder)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] hover:text-[#047857]"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Voir</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
