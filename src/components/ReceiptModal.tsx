import React, { useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, Printer, X } from 'lucide-react';
import type { CurrencyCode, Invoice, Order, RestaurantSettings } from '../types';
import { formatMoney, ORDER_SOURCE_LABELS, PAYMENT_LABELS } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';

export type ReceiptFormat = 'standard' | '80mm' | '58mm';

interface ReceiptModalProps {
  invoice: Invoice;
  order?: Order;
  settings: RestaurantSettings;
  onClose: () => void;
}

const FORMAT_LABELS: Record<ReceiptFormat, string> = {
  standard: 'Standard',
  '80mm': 'Ticket 80mm',
  '58mm': 'Ticket 58mm',
};

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ invoice, order, settings, onClose }) => {
  const [format, setFormat] = useState<ReceiptFormat>('80mm');
  const [copied, setCopied] = useState(false);

  const currency: CurrencyCode = settings.currency || 'XOF';
  const issuedDate = timestampToDate(invoice.issuedAt);
  const dateStr = issuedDate.toLocaleDateString('fr-FR');
  const timeStr = issuedDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const originLabel = `${ORDER_SOURCE_LABELS[invoice.source]}${invoice.tableName ? ` · ${invoice.tableName}` : ''}`;

  const receiptText = useMemo(() => {
    const lines: string[] = [
      `*${settings.restaurantName}*`,
      ...(settings.address ? [settings.address] : []),
      '--------------------',
      `Reçu : ${invoice.invoiceNumber}`,
      `Date : ${dateStr} à ${timeStr}`,
      `Origine : ${originLabel}`,
      ...(order?.customerName ? [`Client : ${order.customerName}`] : []),
      '--------------------',
    ];

    if (order && order.items.length > 0) {
      order.items.forEach((item) => {
        lines.push(`${item.quantity}x ${item.name} — ${formatMoney(item.price * item.quantity, currency)}`);
      });
      lines.push('--------------------');
    }

    if (settings.taxRate > 0 && invoice.taxAmount > 0) {
      lines.push(`TVA (${settings.taxRate}%) : ${formatMoney(invoice.taxAmount, currency)}`);
    }
    if (invoice.discount > 0) {
      lines.push(`Remise : -${formatMoney(invoice.discount, currency)}`);
    }
    lines.push(`*TOTAL : ${formatMoney(invoice.total, currency)}*`);
    lines.push(`Paiement : ${PAYMENT_LABELS[invoice.paymentMethod]}`);
    if (settings.wifiName) {
      lines.push('--------------------');
      lines.push(`Wi-Fi : ${settings.wifiName}`);
    }
    lines.push('Merci pour votre visite !');
    return lines.join('\n');
  }, [settings, invoice, order, currency, dateStr, timeStr, originLabel]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(receiptText)}`,
    [receiptText]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText.replace(/\*/g, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const isThermal = format === '58mm' || format === '80mm';
  const printClass =
    format === '58mm'
      ? 'thermal-58'
      : format === '80mm'
      ? 'thermal-80'
      : 'standard-sheet';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-md bg-white border border-[#E2E8F0] shadow-2xl rounded-3xl overflow-hidden my-auto">
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-[#F1F5F9]">
          <h3 className="font-display text-lg font-semibold text-[#1E293B]">Reçu de paiement</h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#1E293B]"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Thermal / Standard format switcher */}
        <div className="no-print px-5 pt-4 flex items-center gap-1.5 justify-center">
          {(['standard', '80mm', '58mm'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormat(fmt)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                format === fmt
                  ? 'bg-[#065F46] text-white'
                  : 'bg-[#F1F5F9] text-[#475569] hover:text-[#065F46]'
              }`}
            >
              {FORMAT_LABELS[fmt]}
            </button>
          ))}
        </div>

        {/* Ticket Preview & Printable Area */}
        <div className="p-5 flex justify-center bg-[#F8FAFC] sm:bg-white">
          <div
            className={`print-area ${printClass} w-full bg-white text-[#1E293B] border border-[#E2E8F0] rounded-2xl transition-all ${
              format === '58mm'
                ? 'max-w-[235px] p-3 font-mono text-[11px] leading-snug'
                : format === '80mm'
                ? 'max-w-[302px] p-4 font-mono text-xs leading-snug'
                : 'max-w-sm p-6 text-sm'
            }`}
          >
            <div className={`text-center border-b border-dashed border-[#CBD5E1] ${isThermal ? 'pb-2.5 space-y-0.5' : 'pb-4 space-y-1'}`}>
              <h2
                className={`${
                  isThermal
                    ? format === '58mm'
                      ? 'text-sm font-bold uppercase tracking-wide text-black'
                      : 'text-base font-bold uppercase tracking-wide text-black'
                    : 'font-display text-2xl font-semibold text-[#065F46]'
                }`}
              >
                {settings.restaurantName}
              </h2>
              {settings.address && (
                <p className={`${isThermal ? 'text-[10px]' : 'text-xs'} text-[#475569]`}>
                  {settings.address}
                </p>
              )}
              <p className={`${isThermal ? 'text-[10px]' : 'text-xs'} text-[#64748B] tabular-nums pt-0.5`}>
                {invoice.invoiceNumber} · {dateStr} {timeStr}
              </p>
              <p className={`${isThermal ? 'text-[10px] font-semibold' : 'text-xs'} text-[#475569]`}>
                {originLabel}
              </p>
              {order?.customerName && (
                <p className={`${isThermal ? 'text-[10px]' : 'text-xs'} text-[#64748B]`}>
                  Client : {order.customerName}
                </p>
              )}
            </div>

            {order && order.items.length > 0 && (
              <div className={`border-b border-dashed border-[#CBD5E1] ${isThermal ? 'py-2.5 space-y-1.5' : 'py-4 space-y-2'}`}>
                {order.items.map((item, idx) => (
                  <div
                    key={`${item.menuItemId}-${idx}`}
                    className={`flex items-start justify-between gap-2 ${isThermal ? 'text-[11px]' : 'text-sm'}`}
                  >
                    <div className="min-w-0">
                      <span className={`${isThermal ? 'font-bold mr-1' : 'font-mono text-xs text-[#059669] font-semibold mr-2'} tabular-nums`}>
                        {item.quantity}×
                      </span>
                      <span className="break-words">{item.name}</span>
                    </div>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatMoney(item.price * item.quantity, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className={`${isThermal ? 'pt-2.5 space-y-1' : 'pt-4 space-y-1.5'}`}>
              {settings.taxRate > 0 && (
                <div className={`flex justify-between text-[#64748B] ${isThermal ? 'text-[10px]' : 'text-sm'}`}>
                  <span>TVA ({settings.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(invoice.taxAmount, currency)}</span>
                </div>
              )}
              {invoice.discount > 0 && (
                <div className={`flex justify-between text-[#059669] ${isThermal ? 'text-[10px]' : 'text-sm'}`}>
                  <span>Remise</span>
                  <span className="font-mono tabular-nums">-{formatMoney(invoice.discount, currency)}</span>
                </div>
              )}
              <div
                className={`flex justify-between pt-2 border-t border-dashed border-[#CBD5E1] font-bold text-[#0F172A] ${
                  format === '58mm' ? 'text-xs' : format === '80mm' ? 'text-sm' : 'text-base'
                }`}
              >
                <span>TOTAL</span>
                <span className="font-mono tabular-nums">{formatMoney(invoice.total, currency)}</span>
              </div>
              <div className={`flex justify-between text-[#475569] pt-0.5 ${isThermal ? 'text-[10px]' : 'text-xs'}`}>
                <span>Paiement</span>
                <span className="font-semibold">{PAYMENT_LABELS[invoice.paymentMethod]}</span>
              </div>
              {settings.wifiName && (
                <div className="pt-2.5 mt-2 border-t border-dashed border-[#CBD5E1] text-center text-[10px] text-[#64748B]">
                  Wi-Fi : <span className="font-mono font-semibold text-[#1E293B]">{settings.wifiName}</span>
                </div>
              )}
              <p className="pt-2 text-center text-[10px] text-[#64748B]">
                Merci pour votre visite !
              </p>
            </div>
          </div>
        </div>

        {/* Actions: Print, WhatsApp, Copy */}
        <div className="no-print px-5 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer</span>
            </button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#16A34A] text-white text-sm font-semibold hover:bg-[#15803D] transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[40px] flex items-center justify-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155] hover:border-[#059669] hover:text-[#065F46] transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copié !' : 'Copier le reçu'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569] hover:text-[#1E293B]"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
