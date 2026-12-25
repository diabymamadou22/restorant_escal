import type { CurrencyCode, Invoice, Order, RestaurantSettings } from '../types';
import { formatMoney, PAYMENT_LABELS } from './constants';

export type ReceiptFormat = 'standard' | '80mm' | '58mm';

export function escapeHtml(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildReceiptHtml(params: {
  invoice: Invoice;
  order?: Order;
  settings: RestaurantSettings;
  dateStr: string;
  timeStr: string;
  originLabel: string;
  currency: CurrencyCode;
}): string {
  const { invoice, order, settings, dateStr, timeStr, originLabel, currency } = params;

  const itemsHtml =
    order && order.items.length > 0
      ? `<div class="section dashed">
          ${order.items
            .map(
              (item) => `
            <div class="row item">
              <span class="label"><strong>${escapeHtml(item.quantity)}×</strong> ${escapeHtml(item.name)}</span>
              <span class="amount">${escapeHtml(formatMoney(item.price * item.quantity, currency))}</span>
            </div>`
            )
            .join('')}
        </div>`
      : '';

  const taxHtml =
    settings.taxRate > 0 && invoice.taxAmount > 0
      ? `<div class="row muted">
          <span>TVA (${escapeHtml(settings.taxRate)}%)</span>
          <span class="amount">${escapeHtml(formatMoney(invoice.taxAmount, currency))}</span>
        </div>`
      : '';

  const discountHtml =
    invoice.discount > 0
      ? `<div class="row muted">
          <span>Remise</span>
          <span class="amount">-${escapeHtml(formatMoney(invoice.discount, currency))}</span>
        </div>`
      : '';

  const wifiHtml = settings.wifiName
    ? `<div class="footer dashed">Wi-Fi : <strong>${escapeHtml(settings.wifiName)}</strong></div>`
    : '';

  return `
    <div class="ticket">
      <div class="header dashed">
        <div class="brand">${escapeHtml(settings.restaurantName)}</div>
        ${settings.address ? `<div class="meta">${escapeHtml(settings.address)}</div>` : ''}
        <div class="meta">${escapeHtml(invoice.invoiceNumber)} · ${escapeHtml(dateStr)} ${escapeHtml(timeStr)}</div>
        <div class="meta strong">${escapeHtml(originLabel)}</div>
        ${order?.customerName ? `<div class="meta">${escapeHtml(order.customerName)}</div>` : ''}
      </div>
      ${itemsHtml}
      <div class="section">
        ${taxHtml}
        ${discountHtml}
        <div class="row total dashed-top">
          <span>TOTAL</span>
          <span class="amount">${escapeHtml(formatMoney(invoice.total, currency))}</span>
        </div>
        <div class="row muted">
          <span>Paiement</span>
          <span class="strong">${escapeHtml(PAYMENT_LABELS[invoice.paymentMethod] || 'Espèces')}</span>
        </div>
      </div>
      ${wifiHtml}
      <div class="thanks">Merci pour votre visite !</div>
    </div>
  `;
}

export function buildRapportZHtml(params: {
  settings: RestaurantSettings;
  selectedDayLabel: string;
  currency: CurrencyCode;
  summary: {
    invoiceCount: number;
    total: number;
    totalTax: number;
    totalDiscount: number;
    tableTotal: number;
    tableCount: number;
    counterTotal: number;
    counterCount: number;
    cancelledCount: number;
    cancelledTotal: number;
  };
}): string {
  const { settings, selectedDayLabel, currency, summary } = params;

  return `
    <div class="ticket">
      <div class="header dashed">
        <div class="meta strong">RAPPORT Z</div>
        <div class="brand">${escapeHtml(settings.restaurantName)}</div>
        ${settings.address ? `<div class="meta">${escapeHtml(settings.address)}</div>` : ''}
        <div class="meta strong">${escapeHtml(selectedDayLabel)}</div>
      </div>
      <div class="section dashed center">
        <div class="meta">TOTAL (${escapeHtml(summary.invoiceCount)} ventes)</div>
        <div class="grand-total">${escapeHtml(formatMoney(summary.total, currency))}</div>
      </div>
      <div class="section dashed">
        <div class="row">
          <span>Tables QR (${escapeHtml(summary.tableCount)})</span>
          <span class="amount strong">${escapeHtml(formatMoney(summary.tableTotal, currency))}</span>
        </div>
        <div class="row">
          <span>Comptoir (${escapeHtml(summary.counterCount)})</span>
          <span class="amount strong">${escapeHtml(formatMoney(summary.counterTotal, currency))}</span>
        </div>
      </div>
      <div class="section">
        <div class="row muted">
          <span>Paiement</span>
          <span class="strong">Espèces</span>
        </div>
        <div class="row">
          <span>Annulées (${escapeHtml(summary.cancelledCount)})</span>
          <span class="amount">${escapeHtml(formatMoney(summary.cancelledTotal, currency))}</span>
        </div>
        ${
          settings.taxRate > 0 && summary.totalTax > 0
            ? `<div class="row muted">
                <span>TVA (${escapeHtml(settings.taxRate)}%)</span>
                <span class="amount">${escapeHtml(formatMoney(summary.totalTax, currency))}</span>
              </div>`
            : ''
        }
        ${
          summary.totalDiscount > 0
            ? `<div class="row muted">
                <span>Remises</span>
                <span class="amount">-${escapeHtml(formatMoney(summary.totalDiscount, currency))}</span>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function buildTicketCssRules(format: ReceiptFormat, scope: string): string {
  const is58 = format === '58mm';
  const is80 = format === '80mm';
  const widthCss = is58 ? '54mm' : is80 ? '74mm' : '130mm';
  const fontSize = is58 ? '10px' : is80 ? '11.5px' : '12.5px';
  const fontFamily = is58 || is80
    ? '"IBM Plex Mono", ui-monospace, "Courier New", monospace'
    : 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const padding = is58 ? '2mm' : is80 ? '3mm' : '8mm';
  const p = scope ? `${scope} ` : '';

  return `
    ${scope || 'html, body'} {
      background: #FFFFFF;
      color: #000000;
      font-family: ${fontFamily};
      font-size: ${fontSize};
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    ${p}* { box-sizing: border-box; }
    ${p}.ticket {
      width: 100%;
      max-width: ${widthCss};
      margin: 0 auto;
      padding: ${padding};
      background: #FFFFFF;
      color: #000000;
    }
    ${p}.header, ${p}.center { text-align: center; }
    ${p}.brand {
      font-size: ${is58 ? '13px' : is80 ? '15px' : '20px'};
      font-weight: 700;
      text-transform: ${is58 || is80 ? 'uppercase' : 'none'};
      margin-bottom: 2px;
      color: #000000;
    }
    ${p}.meta {
      font-size: ${is58 ? '9.5px' : '10.5px'};
      margin: 1px 0;
      color: #000000;
    }
    ${p}.strong { font-weight: 700; }
    ${p}.section { padding: 6px 0; }
    ${p}.dashed { border-bottom: 1px dashed #000000; padding-bottom: 6px; }
    ${p}.dashed-top { border-top: 1px dashed #000000; padding-top: 6px; margin-top: 4px; }
    ${p}.row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      margin: 3px 0;
      color: #000000;
    }
    ${p}.label { flex: 1; min-width: 0; word-break: break-word; }
    ${p}.amount { white-space: nowrap; font-variant-numeric: tabular-nums; }
    ${p}.muted { font-size: ${is58 ? '9.5px' : '10.5px'}; color: #000000; }
    ${p}.total { font-weight: 700; font-size: ${is58 ? '13px' : '15px'}; color: #000000; }
    ${p}.grand-total { font-weight: 700; font-size: ${is58 ? '16px' : '20px'}; margin-top: 2px; font-variant-numeric: tabular-nums; color: #000000; }
    ${p}.footer { text-align: center; padding-top: 6px; font-size: ${is58 ? '9.5px' : '10.5px'}; border-top: 1px dashed #000000; color: #000000; }
    ${p}.thanks { text-align: center; margin-top: 8px; font-size: ${is58 ? '9.5px' : '10.5px'}; font-weight: 700; color: #000000; }
  `;
}

function buildPrintStyles(format: ReceiptFormat): string {
  const is58 = format === '58mm';
  const is80 = format === '80mm';
  const pageSize = is58 ? '58mm auto' : is80 ? '80mm auto' : 'A5 portrait';
  return `
    @page {
      size: ${pageSize};
      margin: ${is58 || is80 ? '2mm' : '8mm'};
    }
    html, body { margin: 0; padding: 0; }
    ${buildTicketCssRules(format, '')}
  `;
}

function buildPortalPrintStyles(format: ReceiptFormat): string {
  const is58 = format === '58mm';
  const is80 = format === '80mm';
  const pageSize = is58 ? '58mm auto' : is80 ? '80mm auto' : 'A5 portrait';
  return `
    @page {
      size: ${pageSize};
      margin: ${is58 || is80 ? '2mm' : '8mm'};
    }
    @media print {
      ${buildTicketCssRules(format, '#tf-print-root')}
    }
  `;
}

export type PrintBlockedReason = 'sandbox' | 'unsupported';

export function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface PrintOptions {
  onBlocked?: (reason: PrintBlockedReason) => void;
}

let activePrintCleanup: (() => void) | null = null;

/**
 * Prints arbitrary scoped HTML + CSS directly inside the current app window via
 * `#tf-print-root`. Calling `window.print()` synchronously inside a click
 * handler preserves the user gesture token on mobile browsers, installed PWAs,
 * and embedded WebViews (unlike hidden iframes).
 *
 * When a sandboxed iframe (missing `allow-modals`) or restricted WebView
 * silently ignores `window.print()`, `onBlocked` is invoked so the UI can show
 * clear feedback instead of failing silently.
 */
export function printCustomDocument(
  title: string,
  bodyHtml: string,
  scopedCss: string,
  options?: PrintOptions
): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    options?.onBlocked?.('unsupported');
    return false;
  }
  if (typeof window.print !== 'function') {
    options?.onBlocked?.('unsupported');
    return false;
  }

  if (activePrintCleanup) {
    activePrintCleanup();
    activePrintCleanup = null;
  }

  const prevTitle = document.title;

  let styleEl = document.getElementById('tf-print-page-style') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'tf-print-page-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = scopedCss;

  let root = document.getElementById('tf-print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'tf-print-root';
    document.body.appendChild(root);
  } else {
    root.removeAttribute('aria-hidden');
    if (root.parentNode !== document.body) {
      document.body.appendChild(root);
    }
  }

  root.innerHTML = bodyHtml;
  document.title = title;
  document.body.classList.add('tf-printing-portal');

  // Force synchronous reflow so mobile Safari / Chrome lay out #tf-print-root before printing
  void document.body.offsetHeight;
  void root.offsetHeight;

  let cleaned = false;
  let printDetected = false;
  let fallbackTimer = 0;
  let detectTimer = 0;

  const mql = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;

  const markDetected = () => {
    printDetected = true;
    window.clearTimeout(detectTimer);
  };

  const onVisibility = () => {
    if (document.hidden) markDetected();
  };

  const onMediaChange = (e: MediaQueryListEvent) => {
    if (e.matches) markDetected();
  };

  const removeDetectListeners = () => {
    window.removeEventListener('beforeprint', markDetected);
    window.removeEventListener('blur', markDetected);
    document.removeEventListener('visibilitychange', onVisibility);
    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', onMediaChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(onMediaChange);
      }
    }
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.clearTimeout(fallbackTimer);
    window.clearTimeout(detectTimer);
    window.removeEventListener('afterprint', onAfterPrint);
    removeDetectListeners();
    document.body.classList.remove('tf-printing-portal');
    if (root) root.innerHTML = '';
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    document.title = prevTitle;
    if (activePrintCleanup === cleanup) activePrintCleanup = null;
  };

  const onAfterPrint = () => {
    markDetected();
    cleanup();
  };

  activePrintCleanup = cleanup;
  window.addEventListener('beforeprint', markDetected, { once: true });
  window.addEventListener('afterprint', onAfterPrint, { once: true });
  window.addEventListener('blur', markDetected, { once: true });
  document.addEventListener('visibilitychange', onVisibility);
  if (mql) {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMediaChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onMediaChange);
    }
  }

  // Safety cleanup in case `afterprint` does not fire (some mobile WebViews)
  fallbackTimer = window.setTimeout(cleanup, 180000);

  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    window.print();
  } catch {
    cleanup();
    options?.onBlocked?.(isInsideIframe() ? 'sandbox' : 'unsupported');
    return false;
  }

  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
  if (elapsed >= 150) {
    markDetected();
  }

  if (options?.onBlocked && !printDetected) {
    detectTimer = window.setTimeout(() => {
      if (cleaned || printDetected) return;
      if (document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus())) {
        markDetected();
        return;
      }
      const reason: PrintBlockedReason = isInsideIframe() ? 'sandbox' : 'unsupported';
      cleanup();
      options.onBlocked?.(reason);
    }, 750);
  }

  return true;
}

export function printHtmlDocument(
  title: string,
  bodyHtml: string,
  format: ReceiptFormat,
  options?: PrintOptions
): boolean {
  return printCustomDocument(title, bodyHtml, buildPortalPrintStyles(format), options);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export function downloadReceiptPng(params: {
  invoice: Invoice;
  order?: Order;
  settings: RestaurantSettings;
  dateStr: string;
  timeStr: string;
  originLabel: string;
  currency: CurrencyCode;
}): void {
  const { invoice, order, settings, dateStr, timeStr, originLabel, currency } = params;
  const safeFileBase = (invoice.invoiceNumber || 'recu')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .toLowerCase();

  try {
    const width = 640;
    const padX = 44;
    const contentW = width - padX * 2;
    const scale = 2;

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    if (!mctx) throw new Error('no-2d');

    // Estimate height accurately before drawing
    let y = 52;
    mctx.font = 'bold 34px Georgia, serif';
    const titleLines = wrapCanvasText(mctx, (settings.restaurantName || 'Restaurant').toUpperCase(), contentW);
    y += titleLines.length * 40 + 8;

    mctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
    const addrLines = settings.address ? wrapCanvasText(mctx, settings.address, contentW) : [];
    y += addrLines.length * 26;
    y += 28; // invoice number + date
    y += 28; // origin
    if (order?.customerName) y += 26;
    y += 24; // dashed divider + space

    const itemRows: Array<{ labelLines: string[]; amount: string }> = [];
    if (order && order.items.length > 0) {
      mctx.font = '22px "IBM Plex Mono", ui-monospace, monospace';
      order.items.forEach((item) => {
        const amount = formatMoney(item.price * item.quantity, currency);
        const amountW = mctx.measureText(amount).width + 20;
        const labelLines = wrapCanvasText(mctx, `${item.quantity}× ${item.name}`, contentW - amountW);
        itemRows.push({ labelLines, amount });
        y += labelLines.length * 28 + 10;
      });
      y += 20; // dashed divider
    }

    if (settings.taxRate > 0 && invoice.taxAmount > 0) y += 28;
    if (invoice.discount > 0) y += 28;
    y += 58; // TOTAL line + top divider
    y += 32; // Paiement
    if (settings.wifiName) y += 54;
    y += 68; // Merci + bottom padding

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = Math.ceil(y) * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no-2d');

    ctx.scale(scale, scale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, y);

    const drawDashed = (lineY: number) => {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(padX, lineY);
      ctx.lineTo(width - padX, lineY);
      ctx.stroke();
      ctx.restore();
    };

    let cy = 52;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#065F46';
    ctx.font = 'bold 34px Georgia, serif';
    titleLines.forEach((line) => {
      ctx.fillText(line, width / 2, cy);
      cy += 40;
    });
    cy += 4;

    ctx.fillStyle = '#475569';
    ctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
    addrLines.forEach((line) => {
      ctx.fillText(line, width / 2, cy);
      cy += 26;
    });
    ctx.fillStyle = '#64748B';
    ctx.fillText(`${invoice.invoiceNumber} · ${dateStr} ${timeStr}`, width / 2, cy);
    cy += 28;
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 20px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(originLabel, width / 2, cy);
    cy += 28;
    if (order?.customerName) {
      ctx.fillStyle = '#475569';
      ctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(order.customerName, width / 2, cy);
      cy += 26;
    }

    drawDashed(cy);
    cy += 28;

    if (itemRows.length > 0) {
      ctx.font = '22px "IBM Plex Mono", ui-monospace, monospace';
      itemRows.forEach(({ labelLines, amount }) => {
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'right';
        ctx.fillText(amount, width - padX, cy);
        ctx.textAlign = 'left';
        labelLines.forEach((line, idx) => {
          ctx.fillText(line, padX, cy + idx * 28);
        });
        cy += labelLines.length * 28 + 10;
      });
      drawDashed(cy - 2);
      cy += 26;
    }

    ctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
    if (settings.taxRate > 0 && invoice.taxAmount > 0) {
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'left';
      ctx.fillText(`TVA (${settings.taxRate}%)`, padX, cy);
      ctx.textAlign = 'right';
      ctx.fillText(formatMoney(invoice.taxAmount, currency), width - padX, cy);
      cy += 28;
    }
    if (invoice.discount > 0) {
      ctx.fillStyle = '#059669';
      ctx.textAlign = 'left';
      ctx.fillText('Remise', padX, cy);
      ctx.textAlign = 'right';
      ctx.fillText(`-${formatMoney(invoice.discount, currency)}`, width - padX, cy);
      cy += 28;
    }

    cy += 8;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 30px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('TOTAL', padX, cy);
    ctx.textAlign = 'right';
    ctx.fillText(formatMoney(invoice.total, currency), width - padX, cy);
    cy += 36;

    ctx.fillStyle = '#475569';
    ctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Paiement', padX, cy);
    ctx.textAlign = 'right';
    ctx.font = 'bold 20px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(PAYMENT_LABELS[invoice.paymentMethod], width - padX, cy);
    cy += 28;

    if (settings.wifiName) {
      drawDashed(cy);
      cy += 28;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.font = '20px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillText(`Wi-Fi : ${settings.wifiName}`, width / 2, cy);
      cy += 26;
    }

    cy += 18;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#065F46';
    ctx.font = 'bold 22px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText('Merci pour votre visite !', width / 2, cy);

    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `recu-${safeFileBase}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    // Fallback to downloadable standalone HTML receipt
    const bodyHtml = buildReceiptHtml(params);
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8" /><title>Reçu ${escapeHtml(invoice.invoiceNumber)}</title><style>${buildPrintStyles('80mm')}</style></head><body>${bodyHtml}</body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recu-${safeFileBase}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}
