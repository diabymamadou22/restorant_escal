import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  Banknote,
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DiningTable,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
  PaidMethod,
  RestaurantSettings,
} from '../types';
import { formatMoney } from '../lib/constants';
import { tenantDoc, tenantStorageKey } from '../lib/tenant';
import { useTenantId } from '../lib/TenantContext';
import type { CategoryItem } from '../lib/categories';
import { DishImage } from './DishImage';

const ACTIVE_ORDER_STORAGE_KEY = 'tf_guest_active_order_id_v1';

function readTrackedOrderId(tenantId: string | null): string | null {
  try {
    return window.localStorage.getItem(tenantStorageKey(ACTIVE_ORDER_STORAGE_KEY, tenantId));
  } catch {
    return null;
  }
}

function saveTrackedOrderId(id: string | null, tenantId: string | null) {
  try {
    const key = tenantStorageKey(ACTIVE_ORDER_STORAGE_KEY, tenantId);
    if (id) window.localStorage.setItem(key, id);
    else window.localStorage.removeItem(key);
  } catch {
    // private browsing / blocked storage
  }
}

interface GuestMenuViewProps {
  menuItems: MenuItem[];
  tables: DiningTable[];
  settings: RestaurantSettings;
  categories?: CategoryItem[];
  presetTableId?: string | null;
  presetTableName?: string | null;
  loading?: boolean;
  loadError?: string | null;
  onRetryLoad?: () => void;
  onSubmitOrder: (payload: {
    table?: DiningTable;
    fallbackTableId?: string | null;
    fallbackTableName?: string | null;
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
  presetTableId,
  presetTableName,
  loading = false,
  loadError = null,
  onRetryLoad,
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
  const [waiterError, setWaiterError] = useState<string | null>(null);
  const tenantId = useTenantId();
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? readTrackedOrderId(tenantId) : null
  );
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const currency = settings.currency || 'XOF';

  useEffect(() => {
    setTrackedOrderId(typeof window !== 'undefined' ? readTrackedOrderId(tenantId) : null);
  }, [tenantId]);

  useEffect(() => {
    if (presetTableId) setSelectedTableId(presetTableId);
  }, [presetTableId]);

  useEffect(() => {
    if (!trackedOrderId) {
      setTrackedOrder(null);
      return;
    }
    const unsub = onSnapshot(
      tenantDoc(tenantId, 'orders', trackedOrderId),
      (snap) => {
        if (!snap.exists()) {
          saveTrackedOrderId(null, tenantId);
          setTrackedOrderId(null);
          setTrackedOrder(null);
          return;
        }
        setTrackedOrder({ id: snap.id, ...(snap.data() as Omit<Order, 'id'>) });
      },
      () => {
        // Ignore transient read errors while offline
      }
    );
    return () => unsub();
  }, [trackedOrderId, tenantId]);

  useEffect(() => {
    if (!sentNotice) return;
    const timer = window.setTimeout(() => setSentNotice(null), 4500);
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
    const present = new Set(availableItems.map((i) => i.category));
    const ordered: string[] = [];
    categories.forEach((c) => {
      if (present.has(c.label) && !ordered.includes(c.label)) ordered.push(c.label);
    });
    present.forEach((label) => {
      if (!ordered.includes(label)) ordered.push(label);
    });
    return ordered;
  }, [availableItems, categories]);

  useEffect(() => {
    if (category !== 'Tout' && !visibleCategories.includes(category)) {
      setCategory('Tout');
    }
  }, [category, visibleCategories]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return availableItems.filter((item) => {
      const catOk = category === 'Tout' || item.category === category;
      const searchOk =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [availableItems, category, search]);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId),
    [tables, selectedTableId]
  );

  const resolvedTableBadge = selectedTable?.name || presetTableName || null;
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
    const maxStock = menuItems.find((m) => m.id === id)?.stock ?? Infinity;
    setCart((prev) =>
      prev
        .map((i) =>
          i.menuItemId === id
            ? { ...i, quantity: Math.min(i.quantity + delta, delta > 0 ? maxStock : i.quantity) }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0 || submitting) return;

    const validatedItems: OrderItem[] = [];
    let adjusted = false;
    for (const it of cart) {
      const live = availableItems.find((m) => m.id === it.menuItemId);
      if (!live || live.stock <= 0) {
        adjusted = true;
        continue;
      }
      const qty = Math.min(it.quantity, live.stock);
      if (qty !== it.quantity || live.price !== it.price) adjusted = true;
      validatedItems.push({
        menuItemId: live.id,
        name: live.name,
        price: live.price,
        quantity: qty,
      });
    }

    if (validatedItems.length === 0) {
      setCart([]);
      setOrderError('Ces plats ne sont plus disponibles.');
      return;
    }

    if (adjusted) {
      setCart(validatedItems);
      setOrderError('Stock ou prix mis à jour. Vérifiez votre panier et validez à nouveau.');
      return;
    }

    setSubmitting(true);
    setOrderError(null);
    try {
      const orderTotal = validatedItems.reduce((s, i) => s + i.price * i.quantity, 0);
      const res = await onSubmitOrder({
        table: selectedTable,
        fallbackTableId: selectedTableId || presetTableId,
        fallbackTableName: selectedTable?.name || presetTableName,
        customerName: customerName.trim().slice(0, 80),
        items: validatedItems,
        paymentMethod: 'cash',
        notes: notes.trim().slice(0, 240),
      });

      if (res) {
        setCart([]);
        setShowCart(false);
        setNotes('');
        saveTrackedOrderId(res.orderId, tenantId);
        setTrackedOrderId(res.orderId);
        setSentNotice(`Commande ${res.orderNumber} envoyée (${formatMoney(orderTotal, currency)})`);
      } else {
        setOrderError('Commande non envoyée. Réessayez.');
      }
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : "Erreur d'envoi. Réessayez.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderTrackedOrderBanner = () => {
    if (!trackedOrder) return null;
    const isNew = trackedOrder.status === 'new';
    const isAccepted =
      trackedOrder.status === 'preparing' ||
      trackedOrder.status === 'ready' ||
      trackedOrder.status === 'served';
    const isPaid = trackedOrder.status === 'paid';
    const isCancelled = trackedOrder.status === 'cancelled';

    const styleClass = isCancelled
      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
      : isNew
      ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
      : 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]';

    const title = isNew
      ? 'En attente du caissier…'
      : isAccepted
      ? 'Commande acceptée !'
      : isPaid
      ? 'Commande livrée & encaissée'
      : 'Commande annulée';

    const subtitle = isNew
      ? 'Votre commande est arrivée en caisse.'
      : isAccepted
      ? 'La caisse prépare votre commande.'
      : isPaid
      ? 'Merci pour votre visite !'
      : 'Adressez-vous au comptoir si besoin.';

    return (
      <div
        role="status"
        className={`rounded-2xl border px-3 py-2.5 flex items-start justify-between gap-2 ${styleClass}`}
      >
        <div className="flex items-start gap-2 min-w-0">
          {isNew ? (
            <Clock className="w-4 h-4 mt-0.5 shrink-0 animate-pulse" />
          ) : isCancelled ? (
            <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[#059669]" />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold">{title}</span>
              <span className="font-mono text-[11px] font-semibold opacity-80">
                {trackedOrder.orderNumber}
              </span>
              <span className="font-mono text-[11px] font-bold">
                {formatMoney(trackedOrder.total, currency)}
              </span>
            </div>
            <p className="text-[11px] opacity-90">{subtitle}</p>
          </div>
        </div>
        {(isPaid || isCancelled) && (
          <button
            type="button"
            onClick={() => {
              saveTrackedOrderId(null, tenantId);
              setTrackedOrderId(null);
              setTrackedOrder(null);
            }}
            className="p-1 rounded-full hover:bg-black/5 shrink-0"
            aria-label="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2 pb-16">
      {renderTrackedOrderBanner()}

      {sentNotice && !trackedOrder && (
        <div
          role="status"
          className="bg-[#ECFDF5] border border-[#10B981] text-[#065F46] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-xs font-semibold"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
            <span className="truncate">{sentNotice}</span>
          </div>
          <button type="button" onClick={() => setSentNotice(null)} className="shrink-0" aria-label="Fermer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {waiterError && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-xs font-semibold"
        >
          <span className="truncate">{waiterError}</span>
          <button type="button" onClick={() => setWaiterError(null)} className="shrink-0" aria-label="Fermer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact menu toolbar */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-2 sm:p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[11px] font-bold text-[#065F46] shrink-0">
              {resolvedTableBadge || 'Menu · Commande'}
            </span>
            {selectedTable && onCallWaiter && (
              <button
                type="button"
                disabled={callingWaiter || waiterCooldown > 0}
                onClick={async () => {
                  setCallingWaiter(true);
                  setWaiterError(null);
                  try {
                    await onCallWaiter(selectedTable);
                    setWaiterCooldown(30);
                    setSentNotice(`Serveur appelé (${selectedTable.name})`);
                  } catch {
                    setWaiterError("Impossible d'appeler le serveur. Vérifiez votre connexion.");
                  } finally {
                    setCallingWaiter(false);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                  waiterCooldown > 0
                    ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                    : 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                }`}
              >
                <BellRing className="w-3 h-3" />
                <span>
                  {waiterCooldown > 0 ? `${waiterCooldown}s` : callingWaiter ? '…' : 'Serveur'}
                </span>
              </button>
            )}
          </div>

          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher…"
              className="w-full h-8 pl-8 pr-2.5 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] focus:bg-white focus:border-[#059669] outline-none text-xs"
            />
          </div>
        </div>

        {visibleCategories.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(['Tout', ...visibleCategories] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`h-8 sm:h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  category === cat
                    ? 'bg-[#059669] text-white'
                    : 'bg-[#F1F5F9] text-[#475569] hover:text-[#065F46]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu grid */}
      {loadError && availableItems.length === 0 ? (
        <div className="bg-white border border-[#FECACA] rounded-2xl p-6 text-center text-xs text-[#991B1B] flex flex-col items-center gap-2.5">
          <AlertCircle className="w-6 h-6 text-[#DC2626]" />
          <p className="font-semibold">{loadError}</p>
          {onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="h-9 px-4 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Réessayer</span>
            </button>
          )}
        </div>
      ) : loading && availableItems.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-center text-xs text-[#64748B] flex flex-col items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-[#059669]" />
          <span>Chargement de la carte…</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 text-center text-xs text-[#64748B] space-y-2">
          <p>
            {availableItems.length === 0
              ? 'Aucun plat disponible pour le moment.'
              : 'Aucun résultat pour cette recherche.'}
          </p>
          {availableItems.length === 0 && onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="h-8 px-3 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-xs font-semibold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Actualiser</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
          {filteredItems.map((item) => {
            const inCart = cart.find((c) => c.menuItemId === item.id);
            return (
              <article
                key={item.id}
                className={`bg-white rounded-2xl border overflow-hidden flex flex-row sm:flex-col justify-between p-1.5 sm:p-0 gap-2 sm:gap-0 ${
                  inCart ? 'border-[#059669] ring-1 ring-[#059669]/20' : 'border-[#E2E8F0]'
                }`}
              >
                <div className="w-20 h-20 sm:w-full sm:h-auto sm:aspect-[16/10] rounded-xl sm:rounded-none overflow-hidden bg-[#F1F5F9] shrink-0">
                  <DishImage
                    src={item.imageUrl}
                    alt={item.name}
                    category={item.category}
                    className="w-full h-full"
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between sm:p-2 sm:gap-1.5">
                  <div>
                    <div className="flex items-center justify-between gap-1 text-[10px] text-[#64748B]">
                      <span className="truncate">{item.category}</span>
                      {item.prepMinutes ? <span className="shrink-0">{item.prepMinutes}m</span> : null}
                    </div>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-[#1E293B] leading-tight line-clamp-1">
                      {item.name}
                    </h3>
                    {item.description && (
                      <p className="text-[11px] text-[#64748B] line-clamp-1 leading-snug">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-1 sm:pt-0">
                    <span className="font-mono text-sm font-bold text-[#065F46] tabular-nums whitespace-nowrap">
                      {formatMoney(item.price, currency)}
                    </span>

                    {inCart ? (
                      <div className="flex items-center gap-1 bg-[#ECFDF5] rounded-full p-0.5 border border-[#A7F3D0] shrink-0">
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, -1)}
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-white text-[#065F46] flex items-center justify-center"
                          aria-label="Retirer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono text-xs font-bold text-[#065F46] w-5 text-center tabular-nums">
                          {inCart.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustQty(item.id, 1)}
                          className="w-8 h-8 sm:w-7 sm:h-7 rounded-full bg-[#059669] text-white flex items-center justify-center"
                          aria-label="Ajouter"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => addItem(item)}
                        className="h-9 sm:h-8 px-3 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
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
        <div className="no-print fixed bottom-2 pb-safe left-2 right-2 z-40 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => {
              setOrderError(null);
              setShowCart(true);
            }}
            className="pointer-events-auto w-full max-w-md h-12 px-4 rounded-full bg-[#059669] text-white shadow-lg flex items-center justify-between gap-3 hover:bg-[#047857]"
          >
            <span className="flex items-center gap-2 text-xs font-semibold">
              <span className="w-6 h-6 rounded-full bg-white text-[#059669] flex items-center justify-center font-mono text-xs font-bold tabular-nums">
                {cartCount}
              </span>
              <span>Passer la commande</span>
            </span>
            <span className="font-mono text-sm font-bold tabular-nums">
              {formatMoney(total, currency)}
            </span>
          </button>
        </div>
      )}

      {/* Compact Checkout Sheet */}
      {showCart && (
        <div className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/30 backdrop-blur-xs p-0 sm:p-3">
          <form
            onSubmit={handleConfirm}
            className="w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[92vh] flex flex-col shadow-xl border border-[#E2E8F0]"
          >
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#F1F5F9]">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">Ma commande</h2>
              <button
                type="button"
                onClick={() => setShowCart(false)}
                className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              <div className="divide-y divide-[#F1F5F9]">
                {cart.map((item) => (
                  <div key={item.menuItemId} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1E293B] truncate">{item.name}</div>
                      <div className="font-mono text-[11px] text-[#059669] tabular-nums">
                        {formatMoney(item.price * item.quantity, currency)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.menuItemId, -1)}
                        className="w-7 h-7 rounded-full border border-[#CBD5E1] flex items-center justify-center text-[#334155]"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono text-xs font-bold w-5 text-center tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.menuItemId, 1)}
                        className="w-7 h-7 rounded-full bg-[#059669] text-white flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">Table</label>
                {presetTableId && resolvedTableBadge ? (
                  <div className="w-full h-9 px-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] text-xs font-bold text-[#065F46] flex items-center">
                    {resolvedTableBadge}
                  </div>
                ) : (
                  <select
                    value={selectedTableId}
                    onChange={(e) => setSelectedTableId(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B]"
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

              <div className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[11px] font-semibold text-[#065F46]">
                <Banknote className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                <span>Paiement en espèces à la livraison</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <input
                  type="text"
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nom (facultatif)"
                  className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs"
                />
                <input
                  type="text"
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note (facultatif)"
                  className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs"
                />
              </div>
            </div>

            <div className="p-3 pb-safe bg-[#F8FAFC] border-t border-[#E2E8F0] space-y-2">
              {orderError && (
                <div className="text-[11px] font-medium text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-2.5 py-1.5 rounded-lg">
                  {orderError}
                </div>
              )}
              <div className="flex items-center justify-between text-sm font-bold text-[#1E293B]">
                <span>Total</span>
                <span className="font-mono text-base text-[#065F46] tabular-nums">
                  {formatMoney(total, currency)}
                </span>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShoppingBag className="w-4 h-4" />
                )}
                <span>{submitting ? 'Envoi…' : 'Envoyer la commande'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
