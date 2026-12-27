import type { CurrencyCode, Invoice, Order } from '../types';
import { ORDER_SOURCE_LABELS, PAYMENT_LABELS } from './constants';
import { toDateOrNull } from './firebase';

export type ExportPeriod = 'all' | 'month' | '7days' | 'today';

const CSV_DELIMITER = ';';

/**
 * Escapes a text cell for French Excel CSV (semicolon-separated) and neutralizes
 * spreadsheet formula injection (CWE-1236) for user-supplied strings.
 */
function escapeCsvText(raw: string | number | null | undefined): string {
  let value = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  if (
    value.includes(CSV_DELIMITER) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvNumber(num: number, currency: CurrencyCode): string {
  if (!Number.isFinite(num)) return '0';
  if (currency === 'XOF') return String(Math.round(num));
  return num.toFixed(2).replace('.', ',');
}

function slugifyFileName(name: string): string {
  return (name || 'restaurant')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'restaurant';
}

export function filterInvoicesByPeriod(
  invoices: Invoice[],
  period: ExportPeriod
): Invoice[] {
  if (period === 'all') return invoices;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  return invoices.filter((inv) => {
    const d = toDateOrNull(inv.issuedAt);
    if (!d) return false;
    const t = d.getTime();
    if (period === 'today') return t >= startOfToday;
    if (period === '7days') return t >= startOfToday - 6 * 24 * 60 * 60 * 1000;
    if (period === 'month') {
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }
    return true;
  });
}

export function buildSalesCsv(params: {
  invoices: Invoice[];
  ordersById: Map<string, Order>;
  currency: CurrencyCode;
}): string {
  const { invoices, ordersById, currency } = params;

  const headers = [
    'Numéro de reçu',
    'Date',
    'Heure',
    'Origine',
    'Place / Table',
    'Client',
    'Articles',
    'Sous-total',
    'Remise',
    'Total',
    'Devise',
    'Paiement',
    'Encaissé par',
  ];

  const sorted = [...invoices].sort((a, b) => {
    const ta = toDateOrNull(a.issuedAt)?.getTime() || 0;
    const tb = toDateOrNull(b.issuedAt)?.getTime() || 0;
    return tb - ta;
  });

  const rows = sorted.map((inv) => {
    const date = toDateOrNull(inv.issuedAt);
    const dateStr = date ? date.toLocaleDateString('fr-FR') : '';
    const timeStr = date
      ? date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : '';
    const order = ordersById.get(inv.orderId);
    const itemsSummary =
      order && order.items.length > 0
        ? order.items.map((item) => `${item.quantity}x ${item.name}`).join(' | ')
        : '';

    const rawIssuer = String(inv.issuedBy || '').trim();
    const formattedIssuer = rawIssuer.startsWith('cashier:')
      ? rawIssuer.slice('cashier:'.length).trim()
      : rawIssuer === 'staff-passcode'
        ? 'Admin / Équipe'
        : rawIssuer;

    const cells = [
      escapeCsvText(inv.invoiceNumber),
      escapeCsvText(dateStr),
      escapeCsvText(timeStr),
      escapeCsvText(ORDER_SOURCE_LABELS[inv.source] || inv.source),
      escapeCsvText(inv.tableName || (inv.source === 'table' ? '' : 'Comptoir')),
      escapeCsvText(order?.customerName || ''),
      escapeCsvText(itemsSummary),
      formatCsvNumber(inv.subtotal ?? 0, currency),
      formatCsvNumber(inv.discount ?? 0, currency),
      formatCsvNumber(inv.total ?? 0, currency),
      escapeCsvText(currency === 'XOF' ? 'CFA' : currency),
      escapeCsvText(PAYMENT_LABELS[inv.paymentMethod] || inv.paymentMethod),
      escapeCsvText(formattedIssuer),
    ];
    return cells.join(CSV_DELIMITER);
  });

  // UTF-8 BOM guarantees clean French accents in Excel
  return '\uFEFF' + [headers.map(escapeCsvText).join(CSV_DELIMITER), ...rows].join('\r\n');
}

export function downloadSalesCsv(params: {
  invoices: Invoice[];
  ordersById: Map<string, Order>;
  restaurantName: string;
  currency: CurrencyCode;
  period: ExportPeriod;
}): number {
  const { invoices, ordersById, restaurantName, currency, period } = params;
  const filtered = filterInvoicesByPeriod(invoices, period);
  if (filtered.length === 0) return 0;

  const csv = buildSalesCsv({ invoices: filtered, ordersById, currency });
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const suffix = period === 'all' ? '' : `-${period}`;
  const fileName = `ventes-${slugifyFileName(restaurantName)}${suffix}-${stamp}.csv`;

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return filtered.length;
}
