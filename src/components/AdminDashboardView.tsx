import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Gift,
  MapPin,
  Minus,
  Pencil,
  Plus,
  Printer,
  Truck,
  UserPlus,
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
  AdminTab,
  DeliveryChannel,
  DiningTable,
  InventoryLog,
  Invoice,
  LoyaltyCustomer,
  MenuItem,
  Order,
  OrderSource,
  RestaurantSettings,
  Reward,
  StaffMember,
  StaffRole,
} from '../types';
import {
  formatMoney,
  ORDER_SOURCE_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_LABELS,
  ROLE_LABELS,
} from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import { DishImage } from './DishImage';
import { QrCodeHub } from './QrCodeHub';
import { DishEditorModal, type DishFormPayload } from './DishEditorModal';
import { RecettesView } from './RecettesView';

interface AdminDashboardViewProps {
  tab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  tables: DiningTable[];
  menuItems: MenuItem[];
  orders: Order[];
  invoices: Invoice[];
  customers: LoyaltyCustomer[];
  rewards: Reward[];
  deliveryChannels: DeliveryChannel[];
  staffMembers: StaffMember[];
  inventoryLogs: InventoryLog[];
  settings: RestaurantSettings;
  isAdmin: boolean;
  onOpenGuestMenu: (table?: DiningTable) => void;
  onAdjustStock: (item: MenuItem, delta: number, reason: string) => Promise<void>;
  onToggleItemAvailable: (item: MenuItem) => Promise<void>;
  onSaveMenuItem: (payload: DishFormPayload) => Promise<{ localImageOnly?: boolean } | void>;
  onAddCustomer: (displayName: string, memberCode: string, phone?: string) => Promise<void>;
  onAddReward: (reward: Omit<Reward, 'id' | 'updatedAt'>) => Promise<void>;
  onBonusPoints: (customer: LoyaltyCustomer, pts: number) => Promise<void>;
  onUpdateDeliveryChannel: (channel: DeliveryChannel, patch: Partial<DeliveryChannel>) => Promise<void>;
  onCreateDeliveryOrder: (source: OrderSource, customerName: string, itemId: string, qty: number) => Promise<void>;
  onUpsertStaffMember: (uid: string, displayName: string, role: StaffRole, active: boolean, email?: string) => Promise<void>;
  onUpdateSettings: (patch: Partial<RestaurantSettings>) => Promise<void>;
  onViewReceipt: (invoice: Invoice, order?: Order) => void;
}

const ADMIN_TABS: { key: AdminTab; label: string }[] = [
  { key: 'overview', label: 'Aperçu global' },
  { key: 'recettes', label: 'Recettes' },
  { key: 'inventory', label: 'Plats & Stocks' },
  { key: 'delivered', label: 'Commandes livrées' },
  { key: 'qr', label: 'Codes QR' },
  { key: 'loyalty', label: 'Fidélité' },
  { key: 'delivery', label: 'Livraisons' },
  { key: 'staff', label: 'Équipe & Rôles' },
  { key: 'invoices', label: 'Factures' },
];

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  tab,
  onTabChange,
  tables,
  menuItems,
  orders,
  invoices,
  customers,
  rewards,
  deliveryChannels,
  staffMembers,
  inventoryLogs,
  settings,
  isAdmin,
  onOpenGuestMenu,
  onAdjustStock,
  onToggleItemAvailable,
  onSaveMenuItem,
  onAddCustomer,
  onAddReward,
  onBonusPoints,
  onUpdateDeliveryChannel,
  onCreateDeliveryOrder,
  onUpsertStaffMember,
  onUpdateSettings,
  onViewReceipt,
}) => {
  const [dishModalOpen, setDishModalOpen] = useState(false);
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newRewardTitle, setNewRewardTitle] = useState('');
  const [newRewardCost, setNewRewardCost] = useState('100');
  const [newRewardDiscount, setNewRewardDiscount] = useState('5');
  const [deliverySource, setDeliverySource] = useState<OrderSource>('ubereats');
  const [deliveryCustomer, setDeliveryCustomer] = useState('');
  const [deliveryItemId, setDeliveryItemId] = useState('');
  const [deliveryQty, setDeliveryQty] = useState('1');
  const [staffUid, setStaffUid] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('waiter');
  const [staffEmail, setStaffEmail] = useState('');
  const [restaurantNameInput, setRestaurantNameInput] = useState(settings.restaurantName);
  const [taxRateInput, setTaxRateInput] = useState(String(settings.taxRate));
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  // Real-time KPIs
  const metrics = useMemo(() => {
    const today = new Date().toDateString();
    const todayInvoices = invoices.filter((inv) => timestampToDate(inv.issuedAt).toDateString() === today);
    const totalRevenue = invoices.reduce((s, inv) => s + inv.total, 0);
    const todayRevenue = todayInvoices.reduce((s, inv) => s + inv.total, 0);
    const avgTicket = invoices.length > 0 ? totalRevenue / invoices.length : 0;
    const activeOrdersCount = orders.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).length;
    const lowStockItems = menuItems.filter((m) => m.stock <= m.lowStockThreshold);

    const bySource: Record<string, { source: string; total: number; count: number }> = {};
    invoices.forEach((inv) => {
      const label = ORDER_SOURCE_LABELS[inv.source];
      if (!bySource[label]) bySource[label] = { source: label, total: 0, count: 0 };
      bySource[label].total += inv.total;
      bySource[label].count += 1;
    });

    const dishCounts: Record<string, { name: string; qty: number; revenue: number }> = {};
    orders.forEach((o) => {
      if (o.status === 'cancelled') return;
      o.items.forEach((it) => {
        if (!dishCounts[it.name]) dishCounts[it.name] = { name: it.name, qty: 0, revenue: 0 };
        dishCounts[it.name].qty += it.quantity;
        dishCounts[it.name].revenue += it.price * it.quantity;
      });
    });

    return {
      totalRevenue,
      todayRevenue,
      todayCount: todayInvoices.length,
      avgTicket,
      activeOrdersCount,
      lowStockItems,
      sourceChart: Object.values(bySource),
      topDishes: Object.values(dishCounts).sort((a, b) => b.qty - a.qty).slice(0, 5),
    };
  }, [invoices, orders, menuItems]);

  const exportInvoicesCsv = (targetInvoices: Invoice[] = invoices) => {
    const header = 'Numero,Date,Canal,Table,HT,TVA,Remise,TTC,Paiement\n';
    const rows = targetInvoices.map((inv) => {
      const d = timestampToDate(inv.issuedAt).toISOString();
      return [
        inv.invoiceNumber,
        d,
        ORDER_SOURCE_LABELS[inv.source],
        inv.tableName || '',
        (inv.subtotal - inv.taxAmount).toFixed(2),
        inv.taxAmount.toFixed(2),
        inv.discount.toFixed(2),
        inv.total.toFixed(2),
        PAYMENT_LABELS[inv.paymentMethod],
      ].join(',');
    });
    const blob = new Blob([header + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recettes-table-et-feu-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openAddDish = () => {
    setEditingDish(null);
    setDishModalOpen(true);
  };

  const openEditDish = (item: MenuItem) => {
    setEditingDish(item);
    setDishModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white text-[#1E293B] rounded-3xl p-5 sm:p-6 border border-[#E2E8F0] shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
          Administration
        </h1>
        <div className="flex items-center gap-3 flex-wrap">
          {notice && (
            <div className="text-xs font-medium text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-2 rounded-full shrink-0">
              {notice}
            </div>
          )}
          <button
            type="button"
            onClick={openAddDish}
            className="min-h-[44px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center gap-2 shrink-0 shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un plat</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 p-1.5 bg-white border border-[#E2E8F0] rounded-full overflow-x-auto max-w-full no-scrollbar">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => onTabChange(t.key)}
            className={`min-h-[40px] px-4 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
              tab === t.key
                ? 'bg-[#059669] text-white shadow-sm'
                : 'text-[#475569] hover:text-[#1E293B]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* RECETTES TAB */}
      {tab === 'recettes' && (
        <RecettesView
          invoices={invoices}
          orders={orders}
          menuItems={menuItems}
          settings={settings}
          onViewReceipt={onViewReceipt}
          onExportCsv={(filtered) => exportInvoicesCsv(filtered)}
        />
      )}

      {/* DELIVERED ORDERS TAB (Admin sees everything once delivered) */}
      {tab === 'delivered' && (() => {
        const deliveredOrders = [...orders]
          .filter((o) => o.status === 'served' || o.status === 'paid')
          .sort((a, b) => timestampToDate(b.updatedAt).getTime() - timestampToDate(a.updatedAt).getTime());

        return (
          <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
            <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
                Commandes livrées ({deliveredOrders.length})
              </h2>
              <div className="font-mono text-base font-semibold text-[#059669] tabular-nums">
                Total : {formatMoney(deliveredOrders.reduce((s, o) => s + o.total, 0), settings.currency)}
              </div>
            </div>

            {deliveredOrders.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-[#059669] mx-auto opacity-60" />
                <p className="font-display text-xl text-[#1E293B]">Aucune commande livrée</p>
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {deliveredOrders.map((order) => {
                  const deliveredAt = timestampToDate(order.updatedAt);
                  const place = order.deliveryPlace || order.tableName || 'Comptoir';
                  const linkedInvoice = invoices.find((inv) => inv.orderId === order.id);

                  return (
                    <div
                      key={order.id}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#1E293B] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="text-[#CBD5E1]">·</span>
                          <span className="text-[#475569]">{ORDER_SOURCE_LABELS[order.source]}</span>
                          <span className="text-[#CBD5E1]">·</span>
                          <span className="text-[#059669] font-semibold">
                            {ORDER_STATUS_LABELS[order.status]}
                          </span>
                          <span className="text-[#CBD5E1]">·</span>
                          <span className="text-[#64748B] font-mono tabular-nums">
                            {deliveredAt.toLocaleDateString('fr-FR')} {deliveredAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1E293B]">
                          <MapPin className="w-4 h-4 text-[#059669] shrink-0" />
                          <span>{place}</span>
                          {order.customerName && (
                            <span className="text-xs font-normal text-[#64748B]">
                              ({order.customerName})
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#475569]">
                          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(' · ')}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <div className="font-mono text-base font-semibold text-[#1E293B] tabular-nums">
                            {formatMoney(order.total, settings.currency)}
                          </div>
                          <div className="text-xs text-[#64748B]">
                            {PAYMENT_LABELS[order.paymentMethod]}
                          </div>
                        </div>
                        {linkedInvoice && (
                          <button
                            type="button"
                            onClick={() => onViewReceipt(linkedInvoice, order)}
                            className="min-h-[38px] px-3.5 rounded-full border border-[#CBD5E1] text-xs font-medium text-[#1E293B] hover:bg-[#059669] hover:border-[#059669] hover:text-white transition-colors flex items-center gap-1.5"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Facture</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* QR CODE HUB TAB */}
      {tab === 'qr' && (
        <QrCodeHub
          tables={tables}
          restaurantName={settings.restaurantName}
          onOpenGuestMenu={onOpenGuestMenu}
        />
      )}

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => onTabChange('recettes')}
              className="text-left bg-white border border-[#E2E8F0] hover:border-[#059669] rounded-3xl p-5 transition-colors group"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                <span>Recette du jour</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#059669] group-hover:translate-x-0.5 transition-transform" />
              </div>
              <div className="font-mono text-2xl font-semibold text-[#065F46] mt-2 tabular-nums">
                {formatMoney(metrics.todayRevenue, settings.currency)}
              </div>
              <div className="text-xs text-[#64748B] mt-1 tabular-nums">
                {metrics.todayCount} facture{metrics.todayCount > 1 ? 's' : ''} émise{metrics.todayCount > 1 ? 's' : ''}
              </div>
            </button>

            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
              <div className="text-xs text-[#64748B]">Ticket moyen</div>
              <div className="font-mono text-2xl font-semibold text-[#1E293B] mt-2 tabular-nums">
                {formatMoney(metrics.avgTicket, settings.currency)}
              </div>
              <div className="text-xs text-[#64748B] mt-1 tabular-nums">
                Sur {invoices.length} encaissement{invoices.length > 1 ? 's' : ''}
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
              <div className="text-xs text-[#64748B]">Commandes en cuisine</div>
              <div className="font-mono text-2xl font-semibold text-[#059669] mt-2 tabular-nums">
                {metrics.activeOrdersCount}
              </div>
              <div className="text-xs text-[#64748B] mt-1">En cours de service</div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5">
              <div className="text-xs text-[#64748B]">Alertes stock bas</div>
              <div
                className={`font-mono text-2xl font-semibold mt-2 tabular-nums ${
                  metrics.lowStockItems.length > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                }`}
              >
                {metrics.lowStockItems.length}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {metrics.lowStockItems.length > 0 ? 'À réapprovisionner' : 'Tous niveaux corrects'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                Ventes par canal
              </h2>
              {metrics.sourceChart.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-sm text-[#64748B]">
                  Aucune vente
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.sourceChart} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="source" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(val) => [formatMoney(Number(val), settings.currency), 'CA TTC']}
                        contentStyle={{ borderRadius: 16, border: '1px solid #E2E8F0', fontSize: 12, boxShadow: '0 8px 24px -6px rgba(15,23,42,0.08)' }}
                      />
                      <Bar dataKey="total" fill="#059669" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                Meilleures ventes
              </h2>
              {metrics.topDishes.length === 0 ? (
                <p className="text-sm text-[#64748B] py-8 text-center">
                  Aucune vente
                </p>
              ) : (
                <div className="divide-y divide-[#F1F5F9]">
                  {metrics.topDishes.map((dish) => (
                    <div key={dish.name} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#1E293B] truncate">{dish.name}</div>
                        <div className="text-xs text-[#64748B] tabular-nums">{dish.qty} commandé{dish.qty > 1 ? 's' : ''}</div>
                      </div>
                      <span className="font-mono text-sm font-medium text-[#1E293B] tabular-nums shrink-0">
                        {formatMoney(dish.revenue, settings.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Restaurant Quick Settings */}
          <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">
              Paramètres de l’établissement
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-[#64748B] mb-1">Nom du restaurant</label>
                <input
                  type="text"
                  value={restaurantNameInput}
                  onChange={(e) => setRestaurantNameInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#64748B] mb-1">Taux de TVA (%)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={taxRateInput}
                  onChange={(e) => setTaxRateInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm font-mono tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  const rate = Math.min(50, Math.max(0, Number(taxRateInput) || 10));
                  await onUpdateSettings({
                    restaurantName: restaurantNameInput.trim() || settings.restaurantName,
                    taxRate: rate,
                  });
                  showNotice('Paramètres enregistrés.');
                }}
                className="min-h-[42px] px-4 rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857] transition-colors"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INVENTORY & MENU TAB */}
      {tab === 'inventory' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                  Plats, photos &amp; stocks
                </h2>
                <p className="text-xs text-[#64748B] tabular-nums">
                  {menuItems.length} article{menuItems.length > 1 ? 's' : ''} sur la carte
                </p>
              </div>
              <button
                type="button"
                onClick={openAddDish}
                className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 shrink-0 self-start sm:self-auto"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter un plat avec photo</span>
              </button>
            </div>

            {menuItems.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <p className="text-sm text-[#64748B]">Aucun plat sur la carte pour le moment.</p>
                <button
                  type="button"
                  onClick={openAddDish}
                  className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ajouter mon premier plat</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {menuItems.map((item) => {
                  const isLow = item.stock <= item.lowStockThreshold;
                  return (
                    <div
                      key={item.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8FAFC]/60 transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <DishImage
                          src={item.imageUrl}
                          alt={item.name}
                          category={item.category}
                          className="w-16 h-12 rounded-xl shrink-0 border border-[#E2E8F0]"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#1E293B] truncate flex items-center gap-2">
                            <span className="truncate">{item.name}</span>
                            {isLow && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] shrink-0">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Stock bas
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#64748B] tabular-nums">
                            {item.category} · {formatMoney(item.price, settings.currency)}
                            {item.prepMinutes ? ` · ${item.prepMinutes} min` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEditDish(item)}
                          className="min-h-[38px] px-3.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium text-[#1E293B] hover:border-[#059669] hover:text-[#065F46] flex items-center gap-1.5 transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdjustStock(item, -1, 'Sortie manuelle')}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full border border-[#CBD5E1] bg-white hover:bg-[#F5F5F4]"
                          aria-label="Retirer 1"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className={`font-mono text-sm font-semibold w-10 text-center tabular-nums ${isLow ? 'text-[#B91C1C]' : 'text-[#1E293B]'}`}>
                          {item.stock}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAdjustStock(item, 1, 'Ajustement manuel')}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full border border-[#CBD5E1] bg-white hover:bg-[#F5F5F4]"
                          aria-label="Ajouter 1"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAdjustStock(item, 10, 'Réapprovisionnement')}
                          className="min-h-[38px] px-3 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium hover:bg-[#F5F5F4]"
                        >
                          +10
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleItemAvailable(item)}
                          className={`min-h-[38px] px-3 rounded-full text-xs font-medium border transition-colors ${
                            item.available
                              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                              : 'bg-[#F5F5F4] border-[#CBD5E1] text-[#64748B]'
                          }`}
                        >
                          {item.available ? 'Actif' : 'En pause'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {inventoryLogs.length > 0 && (
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-3">
              <h3 className="font-display text-lg font-semibold text-[#1E293B]">
                Derniers mouvements de stock
              </h3>
              <div className="divide-y divide-[#F1F5F9] text-sm">
                {inventoryLogs.slice(0, 10).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-medium text-[#1E293B]">{log.itemName}</span>
                      <span className="text-xs text-[#64748B] ml-2">{log.reason}</span>
                    </div>
                    <span className={`font-mono text-xs tabular-nums ${log.delta >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                      {log.delta >= 0 ? `+${log.delta}` : log.delta} → {log.newStock}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* LOYALTY TAB */}
      {tab === 'loyalty' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                Clients fidèles ({customers.length})
              </h2>
              <div className="divide-y divide-[#F1F5F9]">
                {customers.length === 0 ? (
                  <p className="text-sm text-[#64748B] py-6 text-center">Aucun membre enregistré.</p>
                ) : (
                  customers.map((c) => (
                    <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[#1E293B]">{c.displayName}</div>
                        <div className="text-xs text-[#64748B] font-mono tabular-nums">
                          {c.memberCode} · Niveau {c.tier} · {c.visits} visite{c.visits > 1 ? 's' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold text-[#059669] tabular-nums">
                          {c.points} pts
                        </span>
                        <button
                          type="button"
                          onClick={() => onBonusPoints(c, 25)}
                          className="min-h-[36px] px-3 rounded-full border border-[#CBD5E1] text-xs font-medium hover:bg-[#F8FAFC]"
                        >
                          +25 pts
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newMemberName.trim()) return;
                const code = `TF-${Math.floor(1000 + Math.random() * 8999)}`;
                await onAddCustomer(newMemberName.trim(), code, newMemberPhone.trim() || undefined);
                setNewMemberName('');
                setNewMemberPhone('');
                showNotice(`Membre ajouté (code ${code}).`);
              }}
              className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-3"
            >
              <h3 className="font-display text-lg font-semibold text-[#1E293B]">Inscrire un client</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Nom complet"
                  className="sm:col-span-2 min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-4 rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857]"
                >
                  Créer la carte
                </button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-[#059669]" />
                <h2 className="font-display text-lg font-semibold text-[#1E293B]">Récompenses</h2>
              </div>
              <div className="divide-y divide-[#F1F5F9]">
                {rewards.map((r) => (
                  <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#1E293B]">{r.title}</div>
                      {r.description && <div className="text-xs text-[#64748B]">{r.description}</div>}
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs tabular-nums">
                      <div className="font-semibold text-[#059669]">{r.pointsCost} pts</div>
                      <div className="text-[#15803D]">-{formatMoney(r.discountAmount, settings.currency)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newRewardTitle.trim()) return;
                await onAddReward({
                  title: newRewardTitle.trim(),
                  description: 'Récompense fidélité personnalisée.',
                  pointsCost: Math.max(10, Number(newRewardCost) || 100),
                  discountAmount: Math.max(0, Number(newRewardDiscount) || 5),
                  active: true,
                });
                setNewRewardTitle('');
                showNotice('Récompense ajoutée.');
              }}
              className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-3"
            >
              <h3 className="font-display text-base font-semibold text-[#1E293B]">Nouvelle récompense</h3>
              <input
                type="text"
                required
                value={newRewardTitle}
                onChange={(e) => setNewRewardTitle(e.target.value)}
                placeholder="Ex : Entrée offerte"
                className="w-full min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={1}
                  value={newRewardCost}
                  onChange={(e) => setNewRewardCost(e.target.value)}
                  placeholder="Points requis"
                  className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm font-mono tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={newRewardDiscount}
                  onChange={(e) => setNewRewardDiscount(e.target.value)}
                  placeholder="Remise (€)"
                  className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm font-mono tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[42px] rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857]"
              >
                Enregistrer
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DELIVERY TAB */}
      {tab === 'delivery' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {deliveryChannels.map((ch) => (
              <div key={ch.id} className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#1E293B]">{ch.name}</h3>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      Commission {ch.commissionPercent}% · {ch.ordersCount} commande{ch.ordersCount > 1 ? 's' : ''}
                    </p>
                  </div>
                  <Truck className={`w-5 h-5 ${ch.enabled ? 'text-[#15803D]' : 'text-[#A8A29E]'}`} />
                </div>

                <div className="font-mono text-xl font-semibold text-[#1E293B] tabular-nums">
                  {formatMoney(ch.revenue, settings.currency)}
                </div>

                <div className="flex flex-col gap-2 pt-2 border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => onUpdateDeliveryChannel(ch, { enabled: !ch.enabled })}
                    className={`min-h-[40px] rounded-full border text-xs font-medium transition-colors ${
                      ch.enabled
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                        : 'bg-[#F5F5F4] border-[#CBD5E1] text-[#64748B]'
                    }`}
                  >
                    {ch.enabled ? 'Canal ouvert aux commandes' : 'Canal en pause'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateDeliveryChannel(ch, { autoAccept: !ch.autoAccept })}
                    className="min-h-[38px] rounded-full border border-[#E2E8F0] text-xs text-[#44403C] hover:bg-[#F8FAFC]"
                  >
                    Acceptation auto : {ch.autoAccept ? 'Activée' : 'Manuelle'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const chosenId = deliveryItemId || menuItems[0]?.id;
              if (!chosenId) return;
              await onCreateDeliveryOrder(
                deliverySource,
                deliveryCustomer.trim() || 'Client livraison',
                chosenId,
                Math.max(1, Number(deliveryQty) || 1)
              );
              setDeliveryCustomer('');
              setDeliveryQty('1');
              showNotice('Commande livraison envoyée en cuisine.');
            }}
            className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-[#1E293B]">
              Réceptionner une commande livraison dans la cuisine
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                value={deliverySource}
                onChange={(e) => setDeliverySource(e.target.value as OrderSource)}
                className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm bg-white"
              >
                <option value="ubereats">Uber Eats</option>
                <option value="deliveroo">Deliveroo</option>
                <option value="justeat">Just Eat</option>
              </select>
              <input
                type="text"
                value={deliveryCustomer}
                onChange={(e) => setDeliveryCustomer(e.target.value)}
                placeholder="Nom client / N° ticket"
                className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm"
              />
              <select
                value={deliveryItemId || menuItems[0]?.id || ''}
                onChange={(e) => setDeliveryItemId(e.target.value)}
                className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm bg-white"
              >
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={deliveryQty}
                onChange={(e) => setDeliveryQty(e.target.value)}
                className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm font-mono tabular-nums"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857]"
              >
                Envoyer en cuisine
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STAFF & ROLES TAB */}
      {tab === 'staff' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                Équipe &amp; gestion des rôles
              </h2>
            </div>
            <div className="divide-y divide-[#F1F5F9]">
              {staffMembers.length === 0 ? (
                <p className="p-6 text-sm text-[#64748B] text-center">
                  Aucun membre
                </p>
              ) : (
                staffMembers.map((member) => (
                  <div key={member.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#1E293B]">{member.displayName}</div>
                      <div className="text-xs text-[#64748B]">
                        {ROLE_LABELS[member.role]} · {member.active ? 'Accès actif' : 'Suspendu'}
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <select
                          value={member.role}
                          onChange={(e) =>
                            onUpsertStaffMember(member.id, member.displayName, e.target.value as StaffRole, member.active)
                          }
                          className="min-h-[38px] px-3 rounded-full border border-[#CBD5E1] text-xs bg-white"
                        >
                          <option value="admin">Administrateur</option>
                          <option value="manager">Gérant</option>
                          <option value="waiter">Serveur</option>
                          <option value="kitchen">Cuisine</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onUpsertStaffMember(member.id, member.displayName, member.role, !member.active)
                          }
                          className="min-h-[38px] px-3 rounded-full border border-[#CBD5E1] text-xs font-medium hover:bg-[#F8FAFC]"
                        >
                          {member.active ? 'Suspendre' : 'Activer'}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!staffUid.trim() || !staffName.trim()) return;
                await onUpsertStaffMember(
                  staffUid.trim(),
                  staffName.trim(),
                  staffRole,
                  true,
                  staffEmail.trim() || undefined
                );
                setStaffUid('');
                setStaffName('');
                setStaffEmail('');
                showNotice('Membre de l’équipe enregistré.');
              }}
              className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#059669]" />
                <h3 className="font-display text-lg font-semibold text-[#1E293B]">Autoriser un membre du personnel</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={staffUid}
                  onChange={(e) => setStaffUid(e.target.value)}
                  placeholder="Code employé (ex: ali01)"
                  className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm font-mono"
                />
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Prénom & Nom"
                  className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm"
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                  className="min-h-[42px] px-3 rounded-full border border-[#CBD5E1] text-sm bg-white"
                >
                  <option value="waiter">Serveur</option>
                  <option value="kitchen">Cuisine</option>
                  <option value="manager">Gérant</option>
                  <option value="admin">Administrateur</option>
                </select>
              </div>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857]"
              >
                Ajouter au personnel
              </button>
            </form>
          )}
        </div>
      )}

      {/* INVOICES TAB */}
      {tab === 'invoices' && (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">
              Historique des factures ({invoices.length})
            </h2>
            <button
              type="button"
              onClick={() => exportInvoicesCsv(invoices)}
              className="min-h-[38px] px-3.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium flex items-center gap-2 hover:bg-[#F8FAFC]"
            >
              <Download className="w-4 h-4 text-[#059669]" />
              <span>Exporter CSV</span>
            </button>
          </div>

          {invoices.length === 0 ? (
            <p className="p-10 text-sm text-[#64748B] text-center">
              Aucune facture
            </p>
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
                    <th className="py-3 px-4 font-medium text-right">Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {invoices.map((inv) => {
                    const linkedOrder = orders.find((o) => o.id === inv.orderId);
                    const d = timestampToDate(inv.issuedAt);
                    return (
                      <tr key={inv.id} className="hover:bg-[#F8FAFC]/60">
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-[#1E293B] tabular-nums">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                          {d.toLocaleDateString('fr-FR')} {d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#44403C]">
                          {ORDER_SOURCE_LABELS[inv.source]}
                          {inv.tableName ? ` · ${inv.tableName}` : ''}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#44403C]">
                          {PAYMENT_LABELS[inv.paymentMethod]}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-right text-[#1E293B] tabular-nums">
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
      )}
      {dishModalOpen && (
        <DishEditorModal
          initialItem={editingDish}
          currency={settings.currency}
          onClose={() => {
            setDishModalOpen(false);
            setEditingDish(null);
          }}
          onSave={async (payload) => {
            const res = await onSaveMenuItem(payload);
            if (res && res.localImageOnly) {
              showNotice('Plat enregistré. Photo gardée sur cet appareil (déployez les règles Firestore pour la sync multi-appareils).');
            } else {
              showNotice(payload.id ? 'Plat mis à jour.' : 'Plat ajouté à la carte.');
            }
          }}
        />
      )}
    </div>
  );
};
