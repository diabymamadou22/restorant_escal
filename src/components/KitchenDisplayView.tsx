import React, { useMemo, useState } from 'react';
import { Bell, BellOff, Check, ChefHat, Clock, Volume2, VolumeX } from 'lucide-react';
import type { Order, OrderStatus } from '../types';
import { ORDER_SOURCE_LABELS, ORDER_STATUS_LABELS } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import { getNotificationPermission, playKitchenChime } from '../lib/notifications';

interface KitchenDisplayViewProps {
  orders: Order[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onEnablePush: () => Promise<void>;
  onUpdateStatus: (order: Order, status: OrderStatus) => Promise<void>;
}

const NEXT_STATUS: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  new: { status: 'preparing', label: 'Préparer' },
  preparing: { status: 'ready', label: 'Prête' },
  ready: { status: 'served', label: 'Livrée' },
};

export const KitchenDisplayView: React.FC<KitchenDisplayViewProps> = ({
  orders,
  soundEnabled,
  onToggleSound,
  onEnablePush,
  onUpdateStatus,
}) => {
  const [filter, setFilter] = useState<'active' | 'new' | 'preparing' | 'ready'>('active');
  const [busyId, setBusyId] = useState<string | null>(null);
  const pushPermission = getNotificationPermission();

  const activeOrders = useMemo(() => {
    return orders
      .filter((o) => {
        if (filter === 'active') return ['new', 'preparing', 'ready'].includes(o.status);
        return o.status === filter;
      })
      .sort((a, b) => timestampToDate(a.createdAt).getTime() - timestampToDate(b.createdAt).getTime());
  }, [orders, filter]);

  const counts = useMemo(() => ({
    new: orders.filter((o) => o.status === 'new').length,
    preparing: orders.filter((o) => o.status === 'preparing').length,
    ready: orders.filter((o) => o.status === 'ready').length,
  }), [orders]);

  const handleAdvance = async (order: Order, status: OrderStatus) => {
    setBusyId(order.id);
    try {
      await onUpdateStatus(order, status);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#E2E8F0] shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-baseline gap-4 flex-wrap">
          <h1 className="font-display text-3xl font-semibold text-[#1E293B]">
            Cuisine
          </h1>
          <span className="text-sm font-medium text-[#059669] tabular-nums">
            {counts.new + counts.preparing + counts.ready} actives
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onToggleSound();
              if (!soundEnabled) playKitchenChime();
            }}
            className="min-h-[40px] px-4 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] text-xs font-semibold flex items-center gap-1.5"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-[#059669]" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundEnabled ? 'Son' : 'Muet'}</span>
          </button>

          <button
            type="button"
            onClick={onEnablePush}
            className={`min-h-[40px] px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
              pushPermission === 'granted'
                ? 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#059669] text-white'
            }`}
          >
            {pushPermission === 'granted' ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            <span>Alertes</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1.5 p-1 bg-white border border-[#E2E8F0] rounded-full self-start inline-flex overflow-x-auto max-w-full no-scrollbar">
        {[
          { key: 'active', label: `Toutes (${counts.new + counts.preparing + counts.ready})` },
          { key: 'new', label: `Nouvelles (${counts.new})` },
          { key: 'preparing', label: `En cours (${counts.preparing})` },
          { key: 'ready', label: `Prêtes (${counts.ready})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key as typeof filter)}
            className={`min-h-[38px] px-4 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              filter === tab.key ? 'bg-[#059669] text-white' : 'text-[#64748B] hover:text-[#1E293B]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeOrders.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-12 text-center space-y-2">
          <ChefHat className="w-9 h-9 text-[#059669] mx-auto opacity-60" />
          <p className="font-display text-lg font-semibold text-[#1E293B]">Cuisine libre</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {activeOrders.map((order) => {
            const created = timestampToDate(order.createdAt);
            const minsAgo = Math.max(0, Math.floor((Date.now() - created.getTime()) / 60000));
            const nextAction = NEXT_STATUS[order.status];
            const isUrgent = minsAgo >= 15 && order.status !== 'ready';

            return (
              <div
                key={order.id}
                className={`bg-white border rounded-3xl overflow-hidden flex flex-col justify-between shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] ${
                  isUrgent
                    ? 'border-[#EF4444]'
                    : order.status === 'new'
                    ? 'border-[#F59E0B]'
                    : order.status === 'ready'
                    ? 'border-[#10B981]'
                    : 'border-[#E2E8F0]'
                }`}
              >
                <div className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2 border-b border-[#F1F5F9] pb-3">
                    <div>
                      <div className="font-mono text-lg font-bold text-[#1E293B] tabular-nums">
                        {order.orderNumber}
                      </div>
                      <div className="text-xs text-[#64748B]">
                        {ORDER_SOURCE_LABELS[order.source]}
                        {(order.deliveryPlace || order.tableName) ? ` · ${order.deliveryPlace || order.tableName}` : ''}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`text-xs font-semibold ${
                          order.status === 'new'
                            ? 'text-[#D97706]'
                            : order.status === 'ready'
                            ? 'text-[#059669]'
                            : 'text-[#2563EB]'
                        }`}
                      >
                        {ORDER_STATUS_LABELS[order.status]}
                      </div>
                      <div className={`flex items-center justify-end gap-1 text-xs mt-0.5 font-mono tabular-nums ${isUrgent ? 'text-[#DC2626] font-bold' : 'text-[#64748B]'}`}>
                        <Clock className="w-3 h-3" />
                        <span>{minsAgo}m</span>
                      </div>
                    </div>
                  </div>

                  <ul className="space-y-2">
                    {order.items.map((item, idx) => (
                      <li key={`${item.menuItemId}-${idx}`} className="flex items-start gap-2.5 text-sm">
                        <span className="font-mono font-bold text-[#059669] bg-[#ECFDF5] px-2 py-0.5 rounded-lg text-xs tabular-nums shrink-0">
                          {item.quantity}×
                        </span>
                        <span className="text-[#1E293B] font-medium">{item.name}</span>
                      </li>
                    ))}
                  </ul>

                  {order.notes && (
                    <div className="bg-[#FFFBEB] text-[#92400E] rounded-2xl px-3 py-2 text-xs">
                      {order.notes}
                    </div>
                  )}
                </div>

                {nextAction && (
                  <div className="p-3 bg-[#F8FAFC] border-t border-[#F1F5F9]">
                    <button
                      type="button"
                      disabled={busyId === order.id}
                      onClick={() => handleAdvance(order, nextAction.status)}
                      className={`w-full min-h-[46px] flex items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors disabled:opacity-50 ${
                        order.status === 'ready'
                          ? 'bg-[#059669] text-white hover:bg-[#047857]'
                          : order.status === 'new'
                          ? 'bg-[#D97706] text-white hover:bg-[#B45309]'
                          : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>{nextAction.label}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
