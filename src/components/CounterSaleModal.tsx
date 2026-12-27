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
import type { CategoryItem } from '../lib/categories';
import { DishImage } from './DishImage';

interface CounterSaleModalProps {
  menuItems: MenuItem[];
  categories: CategoryItem[];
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
    availableDishes.forEach((d) => used.add(d.category));
    const ordered = categories.map((c) => c.label).filter((l) => used.has(l));
    used.forEach((l) => {
      if (!ordered.includes(l)) ordered.push(l);
    });
    return ['Toutes', ...ordered];
  }, [availableDishes, categories]);

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableDishes.filter((d) => {
      if (selectedCat !== 'Toutes' && d.category !== selectedCat) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [availableDishes, selectedCat, search]);

  const cartItems = useMemo(() => {
    const list: Array<{ dish: MenuItem; qty: number }> = [];
    cart.forEach((qty, id) => {
      const dish = availableDishes.find((d) => d.id === id);
      if (dish && qty > 0) {
        const clamped = Math.min(qty, dish.stock);
        if (clamped > 0) list.push({ dish, qty: clamped });
      }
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
    if (busyMethod) return;
    if (cartItems.length === 0) {
      if (cart.size > 0) {
        setCart(new Map());
        setError('Stock épuisé pour ces plats.');
      }
      return;
    }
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
      setError(err instanceof Error ? err.message : 'Erreur de vente.');
    } finally {
      setBusyMethod(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Vente comptoir"
    >
      <div className="w-full max-w-5xl bg-[#F4F7F5] rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[94vh] flex flex-col shadow-2xl border border-[#E2E8F0]">
        <div className="px-3 py-2 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
              <Store className="w-3.5 h-3.5" />
            </div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#1E293B]">
              Vente comptoir
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-7 flex flex-col overflow-hidden p-2.5 space-y-2">
            <div className="relative shrink-0">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher…"
                className="w-full h-8 pl-8 pr-3 rounded-full border border-[#CBD5E1] bg-white text-xs text-[#1E293B]"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
              {categoryLabels.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                    selectedCat === cat
                      ? 'bg-[#065F46] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto">
              {filteredDishes.length === 0 ? (
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 text-center text-xs text-[#64748B]">
                  Aucun plat disponible
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                  {filteredDishes.map((dish) => {
                    const qty = cart.get(dish.id) || 0;
                    return (
                      <button
                        key={dish.id}
                        type="button"
                        onClick={() => updateQty(dish, 1)}
                        className={`text-left bg-white rounded-xl border overflow-hidden active:scale-[0.98] ${
                          qty > 0 ? 'border-[#059669] ring-1 ring-[#059669]/25' : 'border-[#E2E8F0]'
                        }`}
                      >
                        <div className="aspect-[16/10] bg-[#F1F5F9] relative overflow-hidden">
                          <DishImage
                            src={dish.imageUrl}
                            alt={dish.name}
                            category={dish.category}
                            className="w-full h-full object-cover"
                          />
                          {qty > 0 && (
                            <span className="absolute top-1 right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#059669] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                              {qty}
                            </span>
                          )}
                        </div>
                        <div className="p-1.5">
                          <p className="text-[11px] font-semibold text-[#1E293B] truncate">{dish.name}</p>
                          <p className="font-mono text-[11px] font-bold text-[#065F46] tabular-nums">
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

          <div className="lg:col-span-5 bg-white border-t lg:border-t-0 lg:border-l border-[#E2E8F0] p-2.5 flex flex-col justify-between gap-2 overflow-y-auto">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#475569] flex items-center gap-1">
                  <ShoppingBag className="w-3.5 h-3.5 text-[#059669]" />
                  Panier ({cartItems.reduce((s, e) => s + e.qty, 0)})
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
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 text-center text-[11px] text-[#64748B]">
                  Sélectionnez des plats
                </div>
              ) : (
                <ul className="divide-y divide-[#F1F5F9] max-h-44 overflow-y-auto">
                  {cartItems.map(({ dish, qty }) => (
                    <li key={dish.id} className="py-1 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#1E293B] truncate">{dish.name}</p>
                        <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                          {formatMoney(dish.price * qty, currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(dish, -1)}
                          className="w-6 h-6 rounded border border-[#E2E8F0] flex items-center justify-center text-[#475569]"
                        >
                          {qty === 1 ? <Trash2 className="w-3 h-3 text-[#DC2626]" /> : <Minus className="w-3 h-3" />}
                        </button>
                        <span className="w-5 text-center font-mono text-xs font-bold tabular-nums">{qty}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(dish, 1)}
                          className="w-6 h-6 rounded border border-[#E2E8F0] flex items-center justify-center text-[#475569]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Client (opt.)"
                  className="h-8 px-2.5 rounded-lg border border-[#CBD5E1] text-xs"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note (opt.)"
                  className="h-8 px-2.5 rounded-lg border border-[#CBD5E1] text-xs"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#475569]">Total</span>
                <span className="font-mono text-lg font-bold text-[#065F46] tabular-nums">
                  {formatMoney(total, currency)}
                </span>
              </div>

              {error && (
                <p className="text-[11px] bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] px-2.5 py-1.5 rounded-lg">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={cartItems.length === 0 || busyMethod !== null}
                onClick={() => void handlePayNow('cash')}
                className="w-full h-10 px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-45 flex items-center justify-center gap-1.5"
              >
                {busyMethod === 'cash' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>Encaisser (Espèces)</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
