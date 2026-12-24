import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BellRing,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type {
  DiningTable,
  MenuCategory,
  MenuItem,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import { formatMoney } from '../lib/constants';
import { getDishDisplayCategory, type CategoryItem } from '../lib/categories';
import { DishImage } from './DishImage';

const LEGACY_ACTIVE_ORDER_KEY = 'tf_guest_active_order_v1';

interface GuestMenuViewProps {
  menuItems: MenuItem[];
  tables: DiningTable[];
  settings: RestaurantSettings;
  categories?: CategoryItem[];
  dishCategoryLabels?: Record<string, string>;
  presetTableId?: string | null;
  presetTableName?: string | null;
  presetMode?: 'dinein' | 'delivery';
  loading?: boolean;
  onSubmitOrder: (payload: {
    mode: 'dinein' | 'delivery';
    table?: DiningTable;
    fallbackTableId?: string | null;
    fallbackTableName?: string | null;
    deliveryPlace: string;
    customerName: string;
    items: OrderItem[];
    paymentMethod: PaidMethod;
    notes: string;
  }) => Promise<{ orderId: string; orderNumber: string } | null>;
  onCallWaiter?: (table: DiningTable) => Promise<void>;
}

export const GuestMenuView: React.FC<GuestMenuViewProps> = ({
  menuItems,
  tables,
  settings,
  categories = [],
  dishCategoryLabels,
  presetTableId,
  presetTableName,
  presetMode = 'delivery',
  loading = false,
  onSubmitOrder,
  onCallWaiter,
}) => {
  const [category, setCategory] = useState<'Tout' | MenuCategory>('Tout');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [showCart, setShowCart] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string>(presetTableId || '');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [callingWaiter, setCallingWaiter] = useState(false);
  const [waiterCooldown, setWaiterCooldown] = useState(0);
  const currency = settings.currency || 'XOF';

  // Clear any legacy saved tracking screen from previous versions
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_ACTIVE_ORDER_KEY);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (presetTableId) {
      setSelectedTableId(presetTableId);
    }
  }, [presetTableId]);

  useEffect(() => {
    if (!sentNotice) return;
    const timer = window.setTimeout(() => setSentNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [sentNotice]);

  useEffect(() => {
    if (waiterCooldown <= 0) return;
    const timer = window.setTimeout(() => setWaiterCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [waiterCooldown]);

  const availableItems = useMemo(
    () => menuItems.filter((item) => item.available && item.stock > 0),
    [menuItems]
  );

  const visibleCategories = useMemo(() => {
    const present = new Set(
      availableItems.map((i) => getDishDisplayCategory(i, dishCategoryLabels))
    );
    const ordered: string[] = [];
    categories.forEach((c) => {
      if (present.has(c.label) && !ordered.includes(c.label)) ordered.push(c.label);
    });
    present.forEach((label) => {
      if (!ordered.includes(label)) ordered.push(label);
    });
    return ordered;
  }, [availableItems, categories, dishCategoryLabels]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableItems.filter((item) => {
      const displayCat = getDishDisplayCategory(item, dishCategoryLabels);
      const catOk = category === 'Tout' || displayCat === category;
      const searchOk =
        !q ||
        item.name.toLowerCase().includes(q) ||
        displayCat.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [availableItems, category, search, dishCategoryLabels]);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId),
    [tables, selectedTableId]
  );

  const cartCount = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);
  const total = useMemo(() => cart.reduce((s, i) => s + i.price * i.quantity, 0), [cart]);

  const addItem = (item: MenuItem) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.menuItemId === item.id);
      if (existing) {
        return prev.map((i) =>
          i.menuItemId === item.id
            ? { ...i, quantity: Math.min(i.quantity + 1, item.stock) }
            : i
        );
      }
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  };

  const adjustQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.menuItemId === id ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0 || submitting) return;

    setSubmitting(true);
    setOrderError(null);
    try {
      const orderTotal = total;
      const res = await onSubmitOrder({
        mode: 'dinein',
        table: selectedTable,
        fallbackTableId: selectedTableId || presetTableId,
        fallbackTableName: selectedTable?.name || presetTableName,
        deliveryPlace: '',
        customerName: customerName.trim(),
        items: cart.map((it) => ({ ...it })),
        paymentMethod: 'cash',
        notes: notes.trim(),
      });

      if (res) {
        setCart([]);
        setShowCart(false);
        setNotes('');
        setSentNotice(
          `Commande ${res.orderNumber} envoyée (${formatMoney(orderTotal, currency)})`
        );
      } else {
        setOrderError("La commande n'a pas pu être envoyée. Réessayez.");
      }
    } catch (err) {
      setOrderError(
        err instanceof Error
          ? err.message
          : "Impossible d'envoyer la commande. Vérifiez votre connexion."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pb-28">
      {/* Compact confirmation toast after placing order — nothing blocking */}
      {sentNotice && (
        <div
          role="status"
          className="bg-[#ECFDF5] border border-[#10B981] text-[#065F46] rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-center gap-2.5 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0" />
            <span>{sentNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSentNotice(null)}
            className="w-7 h-7 rounded-full hover:bg-[#D1FAE5] flex items-center justify-center shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Clean Menu Header */}
      <div className="bg-white rounded-3xl border border-[#E2E8F0] p-5 sm:p-6 shadow-[0_4px_20px_-6px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            {(presetTableName || selectedTable?.name) && (
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#065F46]">
                  {presetTableName || selectedTable?.name}
                </span>
                {selectedTable && onCallWaiter && (
                  <button
                    type="button"
                    disabled={callingWaiter || waiterCooldown > 0}
                    onClick={async () => {
                      setCallingWaiter(true);
                      try {
                        await onCallWaiter(selectedTable);
                        setWaiterCooldown(30);
                        setSentNotice(`Serveur appelé pour ${selectedTable.name} !`);
                      } catch {
                        // ignore
                      } finally {
                        setCallingWaiter(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all border ${
                      waiterCooldown > 0
                        ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                        : 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E] hover:bg-[#FEF3C7]'
                    }`}
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>
                      {waiterCooldown > 0
                        ? `Serveur appelé ✓ (${waiterCooldown}s)`
                        : callingWaiter
                        ? 'Appel…'
                        : 'Appeler un serveur'}
                    </span>
                  </button>
                )}
              </div>
            )}
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#065F46] tracking-tight leading-tight">
              {settings.restaurantName}
            </h1>
            {settings.address && (
              <p className="text-xs sm:text-sm text-[#64748B]">{settings.address}</p>
            )}
          </div>

          <div className="relative w-full sm:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un plat..."
              className="w-full min-h-[42px] pl-10 pr-4 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white focus:border-[#059669] outline-none text-sm"
            />
          </div>
        </div>

        {/* Category Filter */}
        {visibleCategories.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            {(['Tout', ...visibleCategories] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[38px] px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
                  category === cat
                    ? 'bg-[#059669] text-white shadow-sm'
                    : 'bg-[#F1F5F9] text-[#475569] hover:text-[#065F46]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu List (horizontal rows on mobile, crisp cards on desktop) */}
      {loading && availableItems.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-12 text-center text-sm text-[#64748B] flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#059669]" />
          <span>Chargement du menu…</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-12 text-center text-sm text-[#64748B]">
          {availableItems.length === 0
            ? menuItems.some((m) => m.available)
              ? 'Les plats sont momentanément épuisés.'
              : 'Le menu sera bientôt disponible.'
            : 'Aucun plat ne correspond à votre recherche.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
          {filteredItems.map((item) => {
            const inCart = cart.find((c) => c.menuItemId === item.id);
            const displayCat = getDishDisplayCategory(item, dishCategoryLabels);

            return (
              <article
                key={item.id}
                className={`group bg-white rounded-3xl border overflow-hidden transition-all duration-200 flex flex-row sm:flex-col justify-between p-3 sm:p-0 gap-3 sm:gap-0 ${
                  inCart
                    ? 'border-[#059669] shadow-[0_8px_24px_-8px_rgba(5,150,105,0.2)]'
                    : 'border-[#E2E8F0] shadow-[0_4px_20px_-6px_rgba(15,23,42,0.05)] hover:shadow-[0_12px_28px_-10px_rgba(15,23,42,0.1)]'
                }`}
              >
                <div className="w-28 h-28 sm:w-full sm:h-auto sm:aspect-[4/3] rounded-2xl sm:rounded-none overflow-hidden bg-[#F1F5F9] shrink-0">
                  <DishImage
                    src={item.imageUrl}
                    alt={item.name}
                    category={displayCat}
                    className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between sm:p-5 sm:gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                      <span className="truncate">{displayCat}</span>
                      {item.prepMinutes ? <span className="shrink-0">{item.prepMinutes} min</span> : null}
                    </div>
                    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#1E293B] leading-snug line-clamp-2">
                      {item.name}
                    </h3>
                    {item.description && (
                      <p className="text-xs text-[#64748B] line-clamp-2 pt-0.5 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 sm:pt-0 flex items-center justify-between gap-2">
                    <span className="font-mono text-base sm:text-lg font-bold text-[#065F46] tabular-nums whitespace-nowrap">
                      {formatMoney(item.price, currency)}
                    </span>

                    {inCart ? (
                      <div className="flex items-center gap-1 bg-[#ECFDF5] rounded-full p-0.5 border border-[#A7F3D0] shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, -1)}
                          className="w-8 h-8 rounded-full bg-white text-[#065F46] flex items-center justify-center shadow-xs"
                          aria-label="Retirer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-sm font-bold text-[#065F46] w-5 text-center tabular-nums">
                          {inCart.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, 1)}
                          className="w-8 h-8 rounded-full bg-[#059669] text-white flex items-center justify-center shadow-xs"
                          aria-label="Ajouter"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addItem(item)}
                        className="min-h-[38px] px-4 rounded-full bg-[#059669] text-white text-xs sm:text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center gap-1 shadow-xs shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Ajouter</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Floating Cart Button */}
      {cartCount > 0 && (
        <div className="no-print fixed bottom-4 sm:bottom-6 pb-safe left-4 right-4 z-40 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => {
              setOrderError(null);
              setShowCart(true);
            }}
            className="pointer-events-auto w-full max-w-md min-h-[58px] px-6 rounded-full bg-[#059669] text-white shadow-[0_14px_30px_-8px_rgba(5,150,105,0.5)] flex items-center justify-between gap-4 hover:bg-[#047857] transition-all"
          >
            <span className="flex items-center gap-3 text-sm font-semibold">
              <span className="w-7 h-7 rounded-full bg-white text-[#059669] flex items-center justify-center font-mono text-xs font-bold tabular-nums">
                {cartCount}
              </span>
              <span>Commander</span>
            </span>
            <span className="font-mono text-base font-bold tabular-nums">
              {formatMoney(total, currency)}
            </span>
          </button>
        </div>
      )}

      {/* Simple Checkout Sheet */}
      {showCart && (
        <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/30 backdrop-blur-xs p-0 sm:p-4">
          <form
            onSubmit={handleConfirm}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col shadow-2xl border border-[#E2E8F0]"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#F1F5F9]">
              <h2 className="font-display text-2xl font-semibold text-[#1E293B]">Ma commande</h2>
              <button
                type="button"
                onClick={() => setShowCart(false)}
                className="w-9 h-9 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Items */}
              <div className="space-y-3">
                {cart.map((item) => (
                  <div key={item.menuItemId} className="flex items-center justify-between gap-3 pb-3 border-b border-[#F1F5F9]">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1E293B] truncate">{item.name}</div>
                      <div className="font-mono text-xs text-[#059669] tabular-nums">
                        {formatMoney(item.price * item.quantity, currency)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.menuItemId, -1)}
                        className="w-8 h-8 rounded-full border border-[#CBD5E1] flex items-center justify-center text-[#334155]"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-sm font-bold w-5 text-center tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.menuItemId, 1)}
                        className="w-8 h-8 rounded-full bg-[#059669] text-white flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Table selection (locked display if opened from a table QR) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#475569]">
                  Table
                </label>
                {presetTableId && (presetTableName || selectedTable?.name) ? (
                  <div className="w-full min-h-[46px] px-4 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] text-sm font-bold text-[#065F46] flex items-center">
                    {presetTableName || selectedTable?.name}
                  </div>
                ) : (
                  <select
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="w-full min-h-[46px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B]"
                  >
                    <option value="">Comptoir</option>
                    {[...tables].sort((a, b) => a.number - b.number).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.zone})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Payment method (Cash only) */}
              <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#065F46]">
                <Banknote className="w-4 h-4 text-[#059669] shrink-0" />
                <span>Paiement en espèces uniquement (à la table ou à la caisse)</span>
              </div>

              {/* Optional fields (never required) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nom (facultatif)"
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm"
                />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Précision (facultatif)"
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm"
                />
              </div>
            </div>

            <div className="p-6 bg-[#F8FAFC] border-t border-[#E2E8F0] space-y-3">
              {orderError && (
                <div className="text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2.5 rounded-xl">
                  {orderError}
                </div>
              )}
              <div className="flex items-center justify-between text-base font-bold text-[#1E293B]">
                <span>Total</span>
                <span className="font-mono text-xl text-[#065F46] tabular-nums">
                  {formatMoney(total, currency)}
                </span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[52px] rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{submitting ? 'Envoi...' : 'Confirmer la commande'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
