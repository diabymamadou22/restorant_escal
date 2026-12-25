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
import type { CurrencyCode, Invoice, Order, RestaurantSettings } from '../types';
import { formatMoney } from '../lib/constants';
import { timestampToDate } from '../lib/firebase';
import { buildRapportZHtml, printHtmlDocument, type ReceiptFormat } from '../lib/print';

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
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : key;
}

const FORMAT_LABELS: Record<ReceiptFormat, string> = {
  standard: 'Standard',
  '80mm': '80mm',
  '58mm': '58mm',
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
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const currency: CurrencyCode = settings.currency || 'XOF';

  const summary = useMemo(() => {
    const dayInvoices = invoices.filter(
      (inv) => getLocalDateKey(timestampToDate(inv.issuedAt)) === selectedDay
    );
    const dayCancelled = orders.filter(
      (ord) =>
        ord.status === 'cancelled' &&
        getLocalDateKey(timestampToDate(ord.updatedAt || ord.createdAt)) === selectedDay
    );

    let total = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let tableTotal = 0;
    let tableCount = 0;
    let counterTotal = 0;
    let counterCount = 0;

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
    });

    return {
      invoiceCount: dayInvoices.length,
      total,
      totalTax,
      totalDiscount,
      tableTotal,
      tableCount,
      counterTotal,
      counterCount,
      cancelledCount: dayCancelled.length,
      cancelledTotal: dayCancelled.reduce((s, o) => s + (o.total || 0), 0),
    };
  }, [invoices, orders, selectedDay]);

  const reportText = useMemo(() => {
    const lines = [
      `*RAPPORT Z — ${settings.restaurantName}*`,
      ...(settings.address ? [settings.address] : []),
      `Date : ${formatDateKeyFr(selectedDay)}`,
      '--------------------',
      `*TOTAL : ${formatMoney(summary.total, currency)}*`,
      `Ventes : ${summary.invoiceCount}`,
      `Tables (QR) : ${summary.tableCount} (${formatMoney(summary.tableTotal, currency)})`,
      `Comptoir : ${summary.counterCount} (${formatMoney(summary.counterTotal, currency)})`,
      `Paiement : Espèces`,
    ];
    if (summary.cancelledCount > 0) {
      lines.push(`Annulées : ${summary.cancelledCount} (${formatMoney(summary.cancelledTotal, currency)})`);
    }
    if (settings.taxRate > 0 && summary.totalTax > 0) {
      lines.push(`TVA : ${formatMoney(summary.totalTax, currency)}`);
    }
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
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setPrintNotice('Impossible de copier automatiquement.');
    }
  };

  const handlePrint = () => {
    const dayLabel = formatDateKeyFr(selectedDay);
    const html = buildRapportZHtml({
      settings,
      selectedDayLabel: dayLabel,
      currency,
      summary,
    });
    const ok = printHtmlDocument(`Rapport Z ${dayLabel}`, html, format, {
      onBlocked: (reason) => {
        setPrintNotice(
          reason === 'sandbox'
            ? "Impression bloquée dans cet aperçu. Ouvrez dans votre navigateur (Vercel) ou envoyez par WhatsApp."
            : "Impression bloquée sur cet appareil. Utilisez WhatsApp ou Copier."
        );
      },
    });
    if (!ok) {
      setPrintNotice("Impression bloquée sur cet appareil. Utilisez WhatsApp ou Copier.");
    } else {
      setPrintNotice(null);
    }
  };

  const isThermal = format === '58mm' || format === '80mm';
  const printClass =
    format === '58mm' ? 'thermal-58' : format === '80mm' ? 'thermal-80' : 'standard-sheet';

  return (
    <div className="print-modal-root fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/30 backdrop-blur-xs p-0 sm:p-3 overflow-y-auto">
      <div className="print-modal-card w-full max-w-md bg-white border border-[#E2E8F0] shadow-2xl rounded-t-3xl sm:rounded-2xl overflow-hidden my-auto max-h-[95vh] flex flex-col">
        <div className="no-print flex items-center justify-between px-4 py-3 border-b border-[#F1F5F9]">
          <div className="flex items-center gap-2">
            <FileBarChart2 className="w-4 h-4 text-[#059669]" />
            <h3 className="font-display text-lg font-semibold text-[#1E293B]">Rapport Z</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569]"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="no-print px-3 py-2 border-b border-[#F1F5F9] flex items-center justify-between gap-2 flex-wrap">
          <input
            type="date"
            value={selectedDay}
            onChange={(e) => setSelectedDay(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-xs font-mono text-[#1E293B]"
          />
          <div className="flex items-center gap-1">
            {(['standard', '80mm', '58mm'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`h-8 px-3 rounded-full text-xs font-semibold ${
                  format === fmt ? 'bg-[#065F46] text-white' : 'bg-[#F1F5F9] text-[#475569]'
                }`}
              >
                {FORMAT_LABELS[fmt]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 flex justify-center bg-[#F8FAFC]">
          <div
            className={`print-area ${printClass} w-full bg-white text-[#1E293B] border border-[#E2E8F0] rounded-xl ${
              format === '58mm'
                ? 'max-w-[230px] p-2.5 font-mono text-[11px]'
                : format === '80mm'
                ? 'max-w-[300px] p-3 font-mono text-xs'
                : 'max-w-sm p-4 text-xs'
            }`}
          >
            <div className="text-center border-b border-dashed border-[#CBD5E1] pb-2">
              <p className="text-[10px] font-bold uppercase text-[#059669]">Rapport Z</p>
              <h2 className={`${isThermal ? 'text-sm font-bold uppercase' : 'font-display text-lg font-semibold text-[#065F46]'}`}>
                {settings.restaurantName}
              </h2>
              <p className="text-[11px] font-semibold">{formatDateKeyFr(selectedDay)}</p>
            </div>

            <div className="py-2 border-b border-dashed border-[#CBD5E1] text-center">
              <p className="text-[10px] uppercase text-[#64748B]">
                Total ({summary.invoiceCount})
              </p>
              <p className={`font-mono font-bold text-[#065F46] tabular-nums ${isThermal ? 'text-base' : 'text-2xl'}`}>
                {formatMoney(summary.total, currency)}
              </p>
            </div>

            <div className="py-2 border-b border-dashed border-[#CBD5E1] space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1">
                  {!isThermal && <QrCode className="w-3 h-3 text-[#059669]" />}
                  Tables ({summary.tableCount})
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatMoney(summary.tableTotal, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1">
                  {!isThermal && <Store className="w-3 h-3 text-[#D97706]" />}
                  Comptoir ({summary.counterCount})
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatMoney(summary.counterTotal, currency)}
                </span>
              </div>
            </div>

            <div className="py-2 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-[#64748B]">Paiement</span>
                <span className="font-semibold">Espèces</span>
              </div>
              <div className="flex justify-between text-[#B91C1C]">
                <span className="flex items-center gap-1">
                  {!isThermal && <Ban className="w-3 h-3" />}
                  Annulées ({summary.cancelledCount})
                </span>
                <span className="font-mono tabular-nums">{formatMoney(summary.cancelledTotal, currency)}</span>
              </div>
              {settings.taxRate > 0 && (
                <div className="flex justify-between text-[#64748B]">
                  <span>TVA ({settings.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(summary.totalTax, currency)}</span>
                </div>
              )}
              {summary.totalDiscount > 0 && (
                <div className="flex justify-between text-[#64748B]">
                  <span>Remises</span>
                  <span className="font-mono tabular-nums">-{formatMoney(summary.totalDiscount, currency)}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="no-print px-3 pt-2.5 pb-safe bg-white border-t border-[#E2E8F0] space-y-2">
          {printNotice && (
            <p className="text-[11px] font-medium text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-2.5 py-1.5 text-center">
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
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 flex items-center justify-center gap-1.5 rounded-full bg-[#16A34A] active:bg-[#15803D] text-white text-sm font-semibold"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="h-10 flex items-center justify-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#334155]"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copié !' : 'Copier'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
