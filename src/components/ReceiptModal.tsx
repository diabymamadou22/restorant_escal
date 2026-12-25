import React, { useEffect, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type { CurrencyCode, Invoice, Order, RestaurantSettings } from '../types';
import { formatMoney, ORDER_SOURCE_LABELS, PAYMENT_LABELS } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import {
  buildReceiptHtml,
  downloadReceiptPng,
  printHtmlDocument,
  type ReceiptFormat,
} from '../lib/print';

export type { ReceiptFormat };

interface ReceiptModalProps {
  invoice: Invoice;
  order?: Order;
  settings: RestaurantSettings;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ invoice, order, settings, onClose }) => {
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const currency: CurrencyCode = settings.currency || 'XOF';
  const issuedDate = timestampToDate(invoice.issuedAt);
  const dateStr = issuedDate.toLocaleDateString('fr-FR');
  const timeStr = issuedDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const originLabel = `${ORDER_SOURCE_LABELS[invoice.source]}${invoice.tableName ? ` · ${invoice.tableName}` : ''}`;

  useEffect(() => {
    mountedRef.current = true;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handlePrint = () => {
    setPrintNotice(null);
    const html = buildReceiptHtml({
      invoice,
      order,
      settings,
      dateStr,
      timeStr,
      originLabel,
      currency,
    });
    printHtmlDocument(`Reçu ${invoice.invoiceNumber}`, html, '80mm', {
      onBlocked: (reason) => {
        if (!mountedRef.current) return;
        setPrintNotice(
          reason === 'sandbox'
            ? "Impression bloquée dans cet aperçu intégré. Ouvrez le site dans votre navigateur (Vercel) pour imprimer directement, ou utilisez « Télécharger »."
            : "Impression directe bloquée par ce navigateur. Ouvrez dans Chrome / Safari ou utilisez « Télécharger »."
        );
      },
    });
  };

  const handleDownload = () => {
    setPrintNotice(null);
    downloadReceiptPng({
      invoice,
      order,
      settings,
      dateStr,
      timeStr,
      originLabel,
      currency,
    });
  };

  return (
    <div
      onClick={onClose}
      className="print-modal-root fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/30 backdrop-blur-xs p-0 sm:p-3 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="print-modal-card w-full max-w-sm bg-white border border-[#E2E8F0] shadow-2xl rounded-t-3xl sm:rounded-2xl overflow-hidden my-auto max-h-[95vh] flex flex-col"
      >
        <div className="flex-1 overflow-y-auto p-3 flex justify-center bg-[#F8FAFC]">
          <div className="print-area thermal-80 w-full max-w-[300px] p-3 font-mono text-xs bg-white text-[#1E293B] border border-[#E2E8F0] rounded-xl">
            <div className="text-center border-b border-dashed border-[#CBD5E1] pb-2 space-y-0.5">
              <h2 className="text-sm font-bold uppercase text-[#065F46]">
                {settings.restaurantName}
              </h2>
              {settings.address && <p className="text-[10px] text-[#475569]">{settings.address}</p>}
              <p className="text-[10px] text-[#64748B] tabular-nums">
                {invoice.invoiceNumber} · {dateStr} {timeStr}
              </p>
              <p className="text-[10px] font-semibold text-[#475569]">{originLabel}</p>
              {order?.customerName && <p className="text-[10px] text-[#64748B]">{order.customerName}</p>}
            </div>

            {order && order.items.length > 0 && (
              <div className="border-b border-dashed border-[#CBD5E1] py-2 space-y-1">
                {order.items.map((item, idx) => (
                  <div key={`${item.menuItemId}-${idx}`} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <span className="font-bold mr-1 tabular-nums">{item.quantity}×</span>
                      <span className="break-words">{item.name}</span>
                    </div>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatMoney(item.price * item.quantity, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 space-y-1">
              {settings.taxRate > 0 && invoice.taxAmount > 0 && (
                <div className="flex justify-between text-[#64748B] text-[10px]">
                  <span>TVA ({settings.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(invoice.taxAmount, currency)}</span>
                </div>
              )}
              {invoice.discount > 0 && (
                <div className="flex justify-between text-[#059669] text-[10px]">
                  <span>Remise</span>
                  <span className="font-mono tabular-nums">-{formatMoney(invoice.discount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-dashed border-[#CBD5E1] font-bold text-[#0F172A] text-sm">
                <span>TOTAL</span>
                <span className="font-mono tabular-nums">{formatMoney(invoice.total, currency)}</span>
              </div>
              <div className="flex justify-between text-[#475569] text-[10px]">
                <span>Paiement</span>
                <span className="font-semibold">{PAYMENT_LABELS[invoice.paymentMethod] || 'Espèces'}</span>
              </div>
              {settings.wifiName && (
                <div className="pt-1.5 border-t border-dashed border-[#CBD5E1] text-center text-[10px] text-[#64748B]">
                  Wi-Fi : <span className="font-mono font-semibold text-[#1E293B]">{settings.wifiName}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="no-print px-3 pt-2.5 pb-safe bg-white border-t border-[#E2E8F0] space-y-2">
          {printNotice && (
            <p
              role="alert"
              className="text-[11px] leading-snug font-medium text-[#92400E] bg-[#FEF3C7] border border-[#FDE68A] rounded-xl px-2.5 py-2 text-center"
            >
              {printNotice}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="h-11 flex items-center justify-center gap-1.5 rounded-full bg-[#059669] active:bg-[#047857] text-white text-sm font-semibold"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="h-11 flex items-center justify-center gap-1.5 rounded-full border border-[#059669] bg-[#ECFDF5] active:bg-[#D1FAE5] text-[#065F46] text-sm font-semibold"
            >
              <Download className="w-4 h-4" />
              <span>Télécharger</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
