import React, { useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  FileBarChart2,
  MessageCircle,
  Printer,
  QrCode,
  Store,
  X,
} from 'lucide-react';
import type { CurrencyCode, Invoice, Order, PaidMethod, RestaurantSettings } from '../types';
import { formatMoney } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import type { ReceiptFormat } from './ReceiptModal';

interface RapportZModalProps {
  invoices: Invoice[];
  orders: Order[];
  settings: RestaurantSettings;
  onClose: () => void;
}

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateKeyFr(key: string): string {
  const parts = key.split('-');
  if (parts.length !== 3) return key;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const FORMAT_LABELS: Record<ReceiptFormat, string> = {
  standard: 'Standard',
  '80mm': 'Ticket 80mm',
  '58mm': 'Ticket 58mm',
};

export const RapportZModal: React.FC<RapportZModalProps> = ({
  invoices,
  orders,
  settings,
  onClose,
}) => {
  const [selectedDay, setSelectedDay] = useState<string>(() => getLocalDateKey(new Date()));
  const [format, setFormat] = useState<ReceiptFormat>('80mm');
  const [copied, setCopied] = useState(false);

  const currency: CurrencyCode = settings.currency || 'XOF';

  const summary = useMemo(() => {
    const dayInvoices = invoices.filter((inv) => {
      const d = timestampToDate(inv.issuedAt);
      return getLocalDateKey(d) === selectedDay;
    });

    const dayCancelled = orders.filter((ord) => {
      if (ord.status !== 'cancelled') return false;
      const d = timestampToDate(ord.updatedAt || ord.createdAt);
      return getLocalDateKey(d) === selectedDay;
    });

    let total = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let tableTotal = 0;
    let tableCount = 0;
    let counterTotal = 0;
    let counterCount = 0;

    const byPayment: Record<PaidMethod, { count: number; total: number }> = {
      cash: { count: 0, total: 0 },
      online: { count: 0, total: 0 },
      contactless: { count: 0, total: 0 },
      card: { count: 0, total: 0 },
    };

    dayInvoices.forEach((inv) => {
      const amount = inv.total || 0;
      total += amount;
      totalTax += inv.taxAmount || 0;
      totalDiscount += inv.discount || 0;
      if (inv.source === 'table') {
        tableTotal += amount;
        tableCount += 1;
      } else {
        counterTotal += amount;
        counterCount += 1;
      }
      if (byPayment[inv.paymentMethod]) {
        byPayment[inv.paymentMethod].count += 1;
        byPayment[inv.paymentMethod].total += amount;
      }
    });

    const cancelledTotal = dayCancelled.reduce((s, o) => s + (o.total || 0), 0);

    return {
      invoiceCount: dayInvoices.length,
      total,
      totalTax,
      totalDiscount,
      tableTotal,
      tableCount,
      counterTotal,
      counterCount,
      byPayment,
      cancelledCount: dayCancelled.length,
      cancelledTotal,
    };
  }, [invoices, orders, selectedDay]);

  const reportText = useMemo(() => {
    const lines = [
      `*RAPPORT Z — ${settings.restaurantName}*`,
      ...(settings.address ? [settings.address] : []),
      `Journée : ${formatDateKeyFr(selectedDay)}`,
      '--------------------',
      `*TOTAL ENCAISSÉ : ${formatMoney(summary.total, currency)}*`,
      `Nombre de ventes : ${summary.invoiceCount}`,
      '--------------------',
      `Tables (QR) : ${summary.tableCount} (${formatMoney(summary.tableTotal, currency)})`,
      `Comptoir : ${summary.counterCount} (${formatMoney(summary.counterTotal, currency)})`,
      '--------------------',
      `Paiement (Espèces) : ${summary.invoiceCount} — ${formatMoney(summary.total, currency)}`,
    ];
    if (summary.cancelledCount > 0) {
      lines.push('--------------------');
      lines.push(
        `Annulées : ${summary.cancelledCount} (${formatMoney(summary.cancelledTotal, currency)})`
      );
    }
    if (settings.taxRate > 0 && summary.totalTax > 0) {
      lines.push(`TVA collectée : ${formatMoney(summary.totalTax, currency)}`);
    }
    lines.push('--------------------');
    lines.push(`Édité le ${new Date().toLocaleString('fr-FR')}`);
    return lines.join('\n');
  }, [settings, selectedDay, summary, currency]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(reportText)}`,
    [reportText]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText.replace(/\*/g, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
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
      <div className="w-full max-w-lg bg-white border border-[#E2E8F0] shadow-2xl rounded-3xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="no-print flex items-center justify-between px-5 py-4 border-b border-[#F1F5F9]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center">
              <FileBarChart2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-[#1E293B] leading-tight">
                Rapport Z du jour
              </h3>
              <p className="text-[11px] text-[#64748B]">Clôture de caisse et détail par paiement</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#1E293B]"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Date & Format controls */}
        <div className="no-print px-5 pt-4 pb-3 border-b border-[#F1F5F9] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor="rapport-z-date" className="text-xs font-semibold text-[#475569]">
              Journée :
            </label>
            <input
              id="rapport-z-date"
              type="date"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              className="h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs font-mono text-[#1E293B] focus:outline-none focus:border-[#059669]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(['standard', '80mm', '58mm'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                  format === fmt
                    ? 'bg-[#065F46] text-white'
                    : 'bg-[#F1F5F9] text-[#475569] hover:text-[#065F46]'
                }`}
              >
                {FORMAT_LABELS[fmt]}
              </button>
            ))}
          </div>
        </div>

        {/* Printable Report Content */}
        <div className="flex-1 overflow-y-auto p-5 flex justify-center bg-[#F8FAFC]">
          <div
            className={`print-area ${printClass} w-full bg-white text-[#1E293B] border border-[#E2E8F0] rounded-2xl transition-all ${
              format === '58mm'
                ? 'max-w-[235px] p-3 font-mono text-[11px] leading-snug'
                : format === '80mm'
                ? 'max-w-[310px] p-4 font-mono text-xs leading-snug'
                : 'max-w-md p-6 text-sm'
            }`}
          >
            {/* Title block */}
            <div className="text-center border-b border-dashed border-[#CBD5E1] pb-3 space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#059669]">
                Rapport Z · Clôture
              </p>
              <h2 className={`${isThermal ? 'text-sm font-bold uppercase' : 'font-display text-2xl font-semibold text-[#065F46]'}`}>
                {settings.restaurantName}
              </h2>
              {settings.address && (
                <p className="text-[10px] text-[#64748B]">{settings.address}</p>
              )}
              <p className="text-xs font-semibold text-[#1E293B] pt-1">
                {formatDateKeyFr(selectedDay)}
              </p>
            </div>

            {/* Grand total */}
            <div className="py-3 border-b border-dashed border-[#CBD5E1] text-center">
              <p className="text-[10px] uppercase tracking-wider text-[#64748B]">
                Total encaissé ({summary.invoiceCount} vente{summary.invoiceCount > 1 ? 's' : ''})
              </p>
              <p className={`font-mono font-bold text-[#065F46] tabular-nums mt-0.5 ${isThermal ? 'text-lg' : 'text-3xl'}`}>
                {formatMoney(summary.total, currency)}
              </p>
            </div>

            {/* Origin breakdown */}
            <div className="py-3 border-b border-dashed border-[#CBD5E1] space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                Par origine
              </p>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  {!isThermal && <QrCode className="w-3.5 h-3.5 text-[#059669]" />}
                  Tables (QR) ({summary.tableCount})
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatMoney(summary.tableTotal, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  {!isThermal && <Store className="w-3.5 h-3.5 text-[#D97706]" />}
                  Comptoir ({summary.counterCount})
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatMoney(summary.counterTotal, currency)}
                </span>
              </div>
            </div>

            {/* Payment method (Cash only) */}
            <div className="py-3 border-b border-dashed border-[#CBD5E1] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#475569]">Mode de paiement</span>
              <span className="font-mono font-bold text-[#065F46] tabular-nums">
                Espèces · {formatMoney(summary.total, currency)}
              </span>
            </div>

            {/* Extra info: cancelled orders & tax */}
            <div className="pt-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 text-[#B91C1C]">
                <span className="flex items-center gap-1.5">
                  {!isThermal && <Ban className="w-3.5 h-3.5" />}
                  Commandes annulées ({summary.cancelledCount})
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatMoney(summary.cancelledTotal, currency)}
                </span>
              </div>
              {settings.taxRate > 0 && (
                <div className="flex items-center justify-between gap-2 text-[#64748B]">
                  <span>TVA collectée ({settings.taxRate}%)</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(summary.totalTax, currency)}
                  </span>
                </div>
              )}
              {summary.totalDiscount > 0 && (
                <div className="flex items-center justify-between gap-2 text-[#64748B]">
                  <span>Remises accordées</span>
                  <span className="font-mono tabular-nums">
                    -{formatMoney(summary.totalDiscount, currency)}
                  </span>
                </div>
              )}
              <p className="pt-2.5 text-center text-[10px] text-[#64748B]">
                Édité le {new Date().toLocaleDateString('fr-FR')} à{' '}
                {new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="no-print px-5 py-4 bg-white border-t border-[#E2E8F0] space-y-2.5">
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
              <span>{copied ? 'Copié !' : 'Copier'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569] hover:text-[#1E293B]"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
