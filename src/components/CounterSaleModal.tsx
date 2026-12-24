import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Invoice,
  MenuItem,
  Order,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import { formatMoney } from '../lib/constants';
import { getDishDisplayCategory, type CategoryItem } from '../lib/categories';
import { DishImage } from './DishImage';

interface CounterSaleModalProps {
  menuItems: MenuItem[];
  categories: CategoryItem[];
  dishCategoryLabels: Record<string, string>;
  settings: RestaurantSettings;
  onCompleteSale: (payload: {
    items: OrderItem[];
    customerName: string;
    notes: string;
    paymentMethod: PaidMethod;
  }) => Promise<{ invoice: Invoice; order: Order } | null>;
  onClose: () => void;
  onReceiptReady: (invoice: Invoice, order: Order) => void;
}

export const CounterSaleModal: React.FC<CounterSaleModalProps> = ({
  menuItems,
  categories,
  dishCategoryLabels,
  settings,
  onCompleteSale,
  onClose,
  onReceiptReady,
}) => {
  const currency = settings.currency || 'XOF';
  const [selectedCat, setSelectedCat] = useState<string>('Toutes');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Map<string, number>>(() => new Map());
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [busyMethod, setBusyMethod] = useState<PaidMethod | null>(null);
  const [error, setError] = useState<string | null>(null);

  const availableDishes = useMemo(
    () => menuItems.filter((m) => m.available && m.stock > 0),
    [menuItems]
  );

  const categoryLabels = useMemo(() => {
    const used = new Set<string>();
    availableDishes.forEach((d) =>
      used.add(getDishDisplayCategory(d, dishCategoryLabels))
    );
    const ordered = categories.map((c) => c.label).filter((l) => used.has(l));
    used.forEach((l) => {
      if (!ordered.includes(l)) ordered.push(l);
    });
    return ['Toutes', ...ordered];
  }, [availableDishes, categories, dishCategoryLabels]);

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableDishes.filter((d) => {
      const cat = getDishDisplayCategory(d, dishCategoryLabels);
      if (selectedCat !== 'Toutes' && cat !== selectedCat) return false;
      if (q && !d.name.toLowerCase().includes(q) && !cat.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [availableDishes, selectedCat, search, dishCategoryLabels]);

  const cartItems = useMemo(() => {
    const list: Array<{ dish: MenuItem; qty: number }> = [];
    cart.forEach((qty, id) => {
      const dish = availableDishes.find((d) => d.id === id);
      if (dish && qty > 0) list.push({ dish, qty });
    });
    return list;
  }, [cart, availableDishes]);

  const total = useMemo(
    () => cartItems.reduce((sum, entry) => sum + entry.dish.price * entry.qty, 0),
    [cartItems]
  );

  const updateQty = (dish: MenuItem, delta: number) => {
    setError(null);
    setCart((prev) => {
      const next = new Map(prev);
      const current = next.get(dish.id) || 0;
      const updated = Math.max(0, Math.min(dish.stock, current + delta));
      if (updated === 0) next.delete(dish.id);
      else next.set(dish.id, updated);
      return next;
    });
  };

  const handlePayNow = async (method: PaidMethod) => {
    if (cartItems.length === 0 || busyMethod) return;
    setError(null);
    setBusyMethod(method);
    try {
      const items: OrderItem[] = cartItems.map(({ dish, qty }) => ({
        menuItemId: dish.id,
        name: dish.name,
        price: dish.price,
        quantity: qty,
      }));
      const res = await onCompleteSale({
        items,
        customerName: customerName.trim(),
        notes: notes.trim(),
        paymentMethod: method,
      });
      if (res) {
        onClose();
        onReceiptReady(res.invoice, res.order);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de valider cette vente au comptoir.'
      );
    } finally {
      setBusyMethod(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vente directe au comptoir"
    >
      <div className="w-full max-w-5xl bg-[#F4F7F5] rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[94vh] flex flex-col shadow-2xl border border-[#E2E8F0]">
        {/* Header */}
        <div className="px-5 py-4 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
              <Store className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#1E293B]">
                Vente directe · Comptoir
              </h2>
              <p className="text-xs text-[#64748B]">
                Choisissez les plats et encaissez immédiatement pour remettre le reçu.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center hover:bg-[#E2E8F0]"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Menu picker + Cart checkout */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Dish selector */}
          <div className="lg:col-span-7 flex flex-col overflow-hidden p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2 shrink-0">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un plat…"
                  className="w-full h-10 pl-10 pr-4 rounded-full border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
              {categoryLabels.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    selectedCat === cat
                      ? 'bg-[#065F46] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {filteredDishes.length === 0 ? (
                <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 text-center text-xs text-[#64748B]">
                  Aucun plat disponible.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {filteredDishes.map((dish) => {
                    const qty = cart.get(dish.id) || 0;
                    return (
                      <button
                        key={dish.id}
                        type="button"
                        onClick={() => updateQty(dish, 1)}
                        className={`text-left bg-white rounded-2xl border overflow-hidden transition-all active:scale-[0.98] ${
                          qty > 0
                            ? 'border-[#059669] ring-2 ring-[#059669]/20'
                            : 'border-[#E2E8F0] hover:border-[#059669]/60'
                        }`}
                      >
                        <div className="aspect-[4/3] bg-[#F1F5F9] relative overflow-hidden">
                          <DishImage
                            src={dish.imageUrl}
                            alt={dish.name}
                            category={dish.category}
                            className="w-full h-full object-cover"
                          />
                          {qty > 0 && (
                            <span className="absolute top-2 right-2 min-w-[26px] h-[26px] px-1.5 rounded-full bg-[#059669] text-white text-xs font-mono font-bold flex items-center justify-center shadow-sm">
                              {qty}
                            </span>
                          )}
                        </div>
                        <div className="p-2.5">
                          <p className="text-xs font-semibold text-[#1E293B] truncate">
                            {dish.name}
                          </p>
                          <p className="font-mono text-xs font-bold text-[#065F46] tabular-nums mt-0.5">
                            {formatMoney(dish.price, currency)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Current sale & direct payment */}
          <div className="lg:col-span-5 bg-white border-t lg:border-t-0 lg:border-l border-[#E2E8F0] p-4 flex flex-col justify-between gap-4 overflow-y-auto">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#475569] flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-[#059669]" />
                  Commande comptoir ({cartItems.reduce((s, e) => s + e.qty, 0)})
                </span>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart(new Map())}
                    className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                  >
                    Vider
                  </button>
                )}
              </div>

              {cartItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
                  Touchez un plat à gauche pour l’ajouter à la vente.
                </div>
              ) : (
                <ul className="divide-y divide-[#F1F5F9] max-h-48 overflow-y-auto">
                  {cartItems.map(({ dish, qty }) => (
                    <li
                      key={dish.id}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#1E293B] truncate">
                          {dish.name}
                        </p>
                        <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          {formatMoney(dish.price * qty, currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(dish, -1)}
                          className="w-7 h-7 rounded-lg border border-[#E2E8F0] flex items-center justify-center text-[#475569] hover:border-[#059669]"
                          aria-label="Retirer 1"
                        >
                          {qty === 1 ? (
                            <Trash2 className="w-3.5 h-3.5 text-[#DC2626]" />
                          ) : (
                            <Minus className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(dish, 1)}
                          className="w-7 h-7 rounded-lg border border-[#E2E8F0] flex items-center justify-center text-[#475569] hover:border-[#059669]"
                          aria-label="Ajouter 1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nom client (optionnel)"
                  className="h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs focus:outline-none focus:border-[#059669]"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note (optionnel)"
                  className="h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs focus:outline-none focus:border-[#059669]"
                />
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#475569]">
                  Total à encaisser
                </span>
                <span className="font-mono text-2xl font-bold text-[#065F46] tabular-nums">
                  {formatMoney(total, currency)}
                </span>
              </div>

              {error && (
                <p className="text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] px-3 py-2 rounded-xl">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={cartItems.length === 0 || busyMethod !== null}
                onClick={() => void handlePayNow('cash')}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] disabled:opacity-45 flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                {busyMethod === 'cash' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Encaisser en espèces &amp; Reçu</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
