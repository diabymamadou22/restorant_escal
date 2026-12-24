import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  CreditCard,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Smartphone,
  Utensils,
  X,
  Banknote,
  Globe,
} from 'lucide-react';
import type {
  DiningTable,
  MenuCategory,
  MenuItem,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import { formatMoney, HERO_IMAGE, MENU_CATEGORIES, PAYMENT_LABELS } from '../lib/constants';
import { DishImage } from './DishImage';

interface GuestMenuViewProps {
  menuItems: MenuItem[];
  tables: DiningTable[];
  settings: RestaurantSettings;
  presetTableId?: string | null;
  presetTableName?: string | null;
  presetMode?: 'dinein' | 'delivery';
  onSubmitOrder: (payload: {
    mode: 'dinein' | 'delivery';
    table?: DiningTable;
    deliveryPlace: string;
    customerName: string;
    items: OrderItem[];
    paymentMethod: PaidMethod;
    notes: string;
  }) => Promise<string | null>;
}

export const GuestMenuView: React.FC<GuestMenuViewProps> = ({
  menuItems,
  tables,
  settings,
  presetTableId,
  presetTableName,
  presetMode = 'dinein',
  onSubmitOrder,
}) => {
  const [category, setCategory] = useState<'Tout' | MenuCategory>('Tout');
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [showCart, setShowCart] = useState(false);
  const [mode, setMode] = useState<'dinein' | 'delivery'>(presetMode);
  const [selectedTableId, setSelectedTableId] = useState<string>(presetTableId || '');
  const [deliveryPlace, setDeliveryPlace] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaidMethod>('contactless');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    orderNumber: string;
    destination: string;
    qrDataUrl?: string;
    pendingValidation?: boolean;
  } | null>(null);

  useEffect(() => {
    if (presetTableId) {
      setSelectedTableId(presetTableId);
      setMode('dinein');
    } else if (presetMode) {
      setMode(presetMode);
    }
  }, [presetTableId, presetMode]);

  const availableItems = useMemo(
    () => menuItems.filter((item) => item.available && item.stock > 0),
    [menuItems]
  );

  const visibleCategories = useMemo(() => {
    const present = new Set(availableItems.map((i) => i.category));
    return MENU_CATEGORIES.filter((c) => present.has(c));
  }, [availableItems]);

  const filteredItems = useMemo(() => {
    return category === 'Tout'
      ? availableItems
      : availableItems.filter((i) => i.category === category);
  }, [availableItems, category]);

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
    if (mode === 'delivery' && !deliveryPlace.trim()) return;

    setSubmitting(true);
    try {
      const destLabel =
        mode === 'delivery'
          ? deliveryPlace.trim()
          : selectedTable?.name || presetTableName || 'Comptoir';

      const orderNumber = await onSubmitOrder({
        mode,
        table: mode === 'dinein' ? selectedTable : undefined,
        deliveryPlace: mode === 'delivery' ? deliveryPlace.trim() : '',
        customerName: customerName.trim() || 'Client',
        items: cart,
        paymentMethod,
        notes: notes.trim(),
      });
      if (orderNumber) {
        const summaryPayload = JSON.stringify({
          code: orderNumber,
          dest: destLabel,
          client: customerName.trim() || 'Client',
          total: Number(total.toFixed(2)),
        });
        const qrDataUrl = await QRCode.toDataURL(summaryPayload, {
          width: 240,
          margin: 2,
          color: { dark: '#065F46', light: '#FFFFFF' },
        });
        setConfirmation({ orderNumber, destination: destLabel, qrDataUrl });
        setCart([]);
        setShowCart(false);
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmation) {
    return (
      <div className="max-w-sm mx-auto my-10 px-4">
        <div className="bg-white rounded-3xl p-8 text-center space-y-5 border border-[#E2E8F0] shadow-[0_12px_40px_-12px_rgba(15,23,42,0.12)]">
          <div className="w-16 h-16 rounded-full bg-[#ECFDF5] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9 text-[#059669]" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#059669]">
              {confirmation.pendingValidation ? 'Ticket QR' : 'Commande envoyée'}
            </p>
            <h2 className="font-display text-4xl font-semibold tabular-nums font-mono text-[#1E293B]">
              {confirmation.orderNumber}
            </h2>
            <p className="text-sm text-[#64748B]">{confirmation.destination}</p>
          </div>

          {confirmation.qrDataUrl && (
            <div className="bg-[#F4F7F5] p-4 rounded-2xl inline-block mx-auto">
              <img src={confirmation.qrDataUrl} alt="QR commande" className="w-44 h-44 mx-auto rounded-lg" />
            </div>
          )}

          <button
            type="button"
            onClick={() => setConfirmation(null)}
            className="w-full min-h-[50px] rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors"
          >
            Nouvelle commande
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-28">
      {/* Bright Sunlit Hero */}
      <div className="relative rounded-3xl overflow-hidden h-52 sm:h-64 shadow-[0_10px_30px_-10px_rgba(15,23,42,0.15)]">
        <img
          src={HERO_IMAGE}
          alt={settings.restaurantName}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#064E3B]/75 via-[#064E3B]/20 to-transparent" />
        <div className="absolute inset-0 p-6 sm:p-8 flex flex-col justify-end text-white">
          {(presetTableName || selectedTable?.name) && (
            <span className="text-xs font-semibold text-[#D1FAE5] mb-1">
              {presetTableName || selectedTable?.name}
            </span>
          )}
          <h1 className="font-display text-3xl sm:text-5xl font-semibold tracking-tight leading-tight">
            {settings.restaurantName}
          </h1>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(['Tout', ...visibleCategories] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`min-h-[42px] px-5 rounded-full text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
              category === cat
                ? 'bg-[#059669] text-white shadow-sm'
                : 'bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#059669] hover:text-[#059669]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Clean Photo-First Dish Cards */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-12 text-center text-sm text-[#64748B]">
          Aucun plat disponible.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredItems.map((item) => {
            const inCart = cart.find((c) => c.menuItemId === item.id);
            return (
              <article
                key={item.id}
                className="group bg-white rounded-3xl border border-[#E2E8F0] overflow-hidden flex flex-col justify-between shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] hover:shadow-[0_14px_32px_-10px_rgba(15,23,42,0.12)] hover:-translate-y-0.5 transition-all duration-200"
              >
                <div>
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F1F5F9]">
                    <DishImage
                      src={item.imageUrl}
                      alt={item.name}
                      category={item.category}
                      className="w-full h-full group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="px-5 pt-4 pb-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                      <span>{item.category}</span>
                      {item.prepMinutes && <span>{item.prepMinutes} min</span>}
                    </div>
                    <h3 className="font-display text-xl font-semibold text-[#1E293B] leading-snug">
                      {item.name}
                    </h3>
                    {item.description && (
                      <p className="text-xs text-[#64748B] line-clamp-2 pt-0.5 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-5 pb-5 pt-2 flex items-center justify-between gap-3">
                  <span className="font-mono text-lg font-bold text-[#065F46] tabular-nums">
                    {formatMoney(item.price, settings.currency)}
                  </span>

                  {inCart ? (
                    <div className="flex items-center gap-1.5 bg-[#ECFDF5] rounded-full p-1 border border-[#A7F3D0]">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, -1)}
                        className="w-9 h-9 rounded-full bg-white text-[#065F46] flex items-center justify-center shadow-xs"
                        aria-label="Retirer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="font-mono text-sm font-bold text-[#065F46] w-6 text-center tabular-nums">
                        {inCart.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.id, 1)}
                        className="w-9 h-9 rounded-full bg-[#059669] text-white flex items-center justify-center shadow-xs"
                        aria-label="Ajouter"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => addItem(item)}
                      className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center gap-1.5 shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Ajouter</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bright Emerald Floating Cart Button */}
      {cartCount > 0 && (
        <div className="fixed bottom-20 lg:bottom-6 left-4 right-4 z-40 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => setShowCart(true)}
            className="pointer-events-auto w-full max-w-md min-h-[58px] px-6 rounded-full bg-[#059669] text-white shadow-[0_14px_30px_-8px_rgba(5,150,105,0.5)] flex items-center justify-between gap-4 hover:bg-[#047857] transition-all"
          >
            <span className="flex items-center gap-3 text-sm font-semibold">
              <span className="w-7 h-7 rounded-full bg-white text-[#059669] flex items-center justify-center font-mono text-xs font-bold tabular-nums">
                {cartCount}
              </span>
              <span>Commander</span>
            </span>
            <span className="font-mono text-base font-bold tabular-nums">
              {formatMoney(total, settings.currency)}
            </span>
          </button>
        </div>
      )}

      {/* Pure White Checkout Sheet */}
      {showCart && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/25 backdrop-blur-xs p-0 sm:p-4">
          <form
            onSubmit={handleConfirm}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col shadow-2xl border border-[#E2E8F0]"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#F1F5F9]">
              <h2 className="font-display text-2xl font-semibold text-[#1E293B]">Panier</h2>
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
              <div className="space-y-3">
                {cart.map((item) => (
                  <div key={item.menuItemId} className="flex items-center justify-between gap-3 pb-3 border-b border-[#F1F5F9]">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1E293B] truncate">{item.name}</div>
                      <div className="font-mono text-xs text-[#059669] tabular-nums">
                        {formatMoney(item.price, settings.currency)}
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

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] rounded-full">
                <button
                  type="button"
                  onClick={() => setMode('dinein')}
                  className={`min-h-[42px] rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                    mode === 'dinein' ? 'bg-white text-[#059669] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  <Utensils className="w-4 h-4" />
                  <span>Sur place</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('delivery')}
                  className={`min-h-[42px] rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                    mode === 'delivery' ? 'bg-white text-[#059669] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                  <span>Livrer</span>
                </button>
              </div>

              {mode === 'dinein' ? (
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
              ) : (
                <input
                  type="text"
                  required
                  value={deliveryPlace}
                  onChange={(e) => setDeliveryPlace(e.target.value)}
                  placeholder="Adresse ou lieu de livraison"
                  className="w-full min-h-[46px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B]"
                />
              )}

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Prénom"
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm"
                />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note"
                  className="w-full min-h-[44px] px-4 rounded-2xl border border-[#CBD5E1] bg-white text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'contactless', icon: <Smartphone className="w-4 h-4" /> },
                  { id: 'card', icon: <CreditCard className="w-4 h-4" /> },
                  { id: 'online', icon: <Globe className="w-4 h-4" /> },
                  { id: 'cash', icon: <Banknote className="w-4 h-4" /> },
                ] as const).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id)}
                    className={`min-h-[42px] px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      paymentMethod === m.id
                        ? 'bg-[#ECFDF5] text-[#065F46] border-[#059669]'
                        : 'bg-white text-[#64748B] border-[#E2E8F0]'
                    }`}
                  >
                    {m.icon}
                    <span>{PAYMENT_LABELS[m.id]}</span>
                  </button>
                ))}
              </div>

            </div>

            <div className="p-6 bg-[#F8FAFC] border-t border-[#E2E8F0] space-y-3">
              <div className="flex items-center justify-between text-base font-bold text-[#1E293B]">
                <span>Total</span>
                <span className="font-mono text-xl text-[#065F46] tabular-nums">{formatMoney(total, settings.currency)}</span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[52px] rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{submitting ? 'Envoi...' : 'Valider'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
