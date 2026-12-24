import React from 'react';
import { Printer, X } from 'lucide-react';
import type { CurrencyCode, Invoice, Order, RestaurantSettings } from '../types';
import { formatMoney, ORDER_SOURCE_LABELS, PAYMENT_LABELS } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';

interface ReceiptModalProps {
  invoice: Invoice;
  order?: Order;
  settings: RestaurantSettings;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ invoice, order, settings, onClose }) => {
  const currency: CurrencyCode = settings.currency || 'EUR';
  const issuedDate = timestampToDate(invoice.issuedAt);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-sm bg-white border border-[#E2E8F0] shadow-2xl rounded-3xl overflow-hidden my-auto">
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-[#F1F5F9]">
          <h3 className="font-display text-lg font-semibold text-[#1E293B]">Ticket</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569]"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-[#1E293B]">
          <div className="text-center space-y-1 border-b border-dashed border-[#CBD5E1] pb-4">
            <h2 className="font-display text-2xl font-semibold text-[#065F46]">{settings.restaurantName}</h2>
            <p className="text-xs text-[#64748B] tabular-nums">
              {invoice.invoiceNumber} · {issuedDate.toLocaleDateString('fr-FR')} {issuedDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
            </p>
            <p className="text-xs text-[#64748B]">
              {ORDER_SOURCE_LABELS[invoice.source]}
              {invoice.tableName ? ` · ${invoice.tableName}` : ''}
            </p>
          </div>

          {order && order.items.length > 0 && (
            <div className="space-y-2 border-b border-dashed border-[#CBD5E1] pb-4">
              {order.items.map((item, idx) => (
                <div key={`${item.menuItemId}-${idx}`} className="flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className="font-mono text-xs text-[#059669] font-semibold mr-2 tabular-nums">{item.quantity}×</span>
                    <span>{item.name}</span>
                  </div>
                  <span className="font-mono tabular-nums shrink-0">
                    {formatMoney(item.price * item.quantity, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-[#64748B]">
              <span>TVA ({settings.taxRate}%)</span>
              <span className="font-mono tabular-nums">{formatMoney(invoice.taxAmount, currency)}</span>
            </div>
            {invoice.discount > 0 && (
              <div className="flex justify-between text-[#059669]">
                <span>Remise</span>
                <span className="font-mono tabular-nums">-{formatMoney(invoice.discount, currency)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-[#E2E8F0] text-base font-bold text-[#0F172A]">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatMoney(invoice.total, currency)}</span>
            </div>
            <div className="flex justify-between text-xs text-[#64748B] pt-1">
              <span>Paiement</span>
              <span>{PAYMENT_LABELS[invoice.paymentMethod]}</span>
            </div>
          </div>
        </div>

        <div className="no-print flex items-center gap-2.5 px-5 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors"
          >
            <Printer className="w-4 h-4" />
            Imprimer
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full border border-[#CBD5E1] bg-white text-sm font-medium text-[#334155]"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
