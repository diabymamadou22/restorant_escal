import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { DiningTable, TableZone } from '../types';
import { DEFAULT_PUBLIC_APP_URL } from '../lib/constants';
import { escapeHtml, printCustomDocument } from '../lib/print';
import { buildRestaurantUrl } from '../lib/tenant';
import { useTenantId } from '../lib/TenantContext';

const ZONES: TableZone[] = ['Salle', 'Terrasse', 'Comptoir'];

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

function isValidHttpOrigin(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isNonPublicOrigin(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host.endsWith('.run.app')
    );
  } catch {
    return true;
  }
}

function getDefaultPublicBaseUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_PUBLIC_APP_URL;
  const currentOrigin = normalizeBaseUrl(window.location.origin);
  return !currentOrigin || isNonPublicOrigin(currentOrigin)
    ? DEFAULT_PUBLIC_APP_URL
    : currentOrigin;
}

const QR_OPTIONS: QRCode.QRCodeToDataURLOptions = {
  width: 512,
  margin: 4,
  errorCorrectionLevel: 'M',
  // Maximum black/white contrast ensures instant scanning on all phone cameras
  color: { dark: '#000000', light: '#FFFFFF' },
};

export interface TableFormPayload {
  id?: string;
  number: number;
  name: string;
  zone: TableZone;
  seats: number;
}

interface QrCodeHubProps {
  tables: DiningTable[];
  restaurantName: string;
  onOpenGuestMenu: (table?: DiningTable) => void;
  onSaveTable: (payload: TableFormPayload) => Promise<string>;
  onDeleteTable: (table: DiningTable) => Promise<void>;
}

interface QrTile {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  dataUrl: string;
  table: DiningTable;
}

export const QrCodeHub: React.FC<QrCodeHubProps> = ({
  tables,
  restaurantName,
  onOpenGuestMenu,
  onSaveTable,
  onDeleteTable,
}) => {
  const tenantId = useTenantId();
  const [tiles, setTiles] = useState<QrTile[]>([]);
  const [generalQr, setGeneralQr] = useState<{ url: string; dataUrl: string } | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'Toutes' | TableZone>('Toutes');
  const [qrBaseUrl] = useState<string>(() => getDefaultPublicBaseUrl());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; printId?: string } | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<DiningTable | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [zone, setZone] = useState<TableZone>('Salle');
  const [seats, setSeats] = useState('4');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolvedBase = useMemo(() => {
    const normalized = normalizeBaseUrl(qrBaseUrl);
    return isValidHttpOrigin(normalized) ? normalized : DEFAULT_PUBLIC_APP_URL;
  }, [qrBaseUrl]);

  useEffect(() => {
    let active = true;

    const generateAll = async () => {
      const generalUrl = buildRestaurantUrl(resolvedBase, tenantId, 'menu');
      try {
        const generalDataUrl = await QRCode.toDataURL(generalUrl, QR_OPTIONS);
        if (active) setGeneralQr({ url: generalUrl, dataUrl: generalDataUrl });
      } catch {
        // ignore
      }

      const sorted = [...tables].sort((a, b) => a.number - b.number);
      const results: QrTile[] = [];
      for (const t of sorted) {
        const url = buildRestaurantUrl(resolvedBase, tenantId, 'menu', { id: t.id, name: t.name });
        try {
          const dataUrl = await QRCode.toDataURL(url, QR_OPTIONS);
          results.push({
            id: t.id,
            title: t.name,
            subtitle: `N°${t.number} · ${t.zone} · ${t.seats} pl.`,
            url,
            dataUrl,
            table: t,
          });
        } catch {
          // ignore
        }
      }
      if (active) setTiles(results);
    };

    void generateAll();
    return () => {
      active = false;
    };
  }, [tables, resolvedBase, tenantId]);

  const visibleTiles = useMemo(
    () => (zoneFilter === 'Toutes' ? tiles : tiles.filter((tile) => tile.table.zone === zoneFilter)),
    [tiles, zoneFilter]
  );

  const copyLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const downloadPng = (dataUrl: string, fileLabel: string) => {
    const safeName =
      fileLabel
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'qr';
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `qr-${safeName}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getAllPrintableCards = () => {
    const cards: Array<{ id: string; title: string; subtitle: string; dataUrl: string }> = [];
    if (generalQr) {
      cards.push({
        id: '__menu__',
        title: 'QR Menu Général',
        subtitle: 'Comptoir ou toute table',
        dataUrl: generalQr.dataUrl,
      });
    }
    tiles.forEach((t) => {
      cards.push({
        id: t.id,
        title: t.title,
        subtitle: t.subtitle,
        dataUrl: t.dataUrl,
      });
    });
    return cards;
  };

  const printCards = (
    cards: Array<{ title: string; subtitle: string; dataUrl: string }>,
    docTitle: string,
    singleMode: boolean
  ) => {
    if (cards.length === 0) return;

    const gridCols = singleMode ? '1fr' : 'repeat(2, minmax(0, 1fr))';
    const qrSize = singleMode ? '85mm' : '56mm';

    const scopedCss = `
      @page {
        size: A4 portrait;
        margin: 10mm;
      }
      @media print {
        #tf-print-root {
          background: #FFFFFF;
          color: #000000;
          font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        #tf-print-root * { box-sizing: border-box; }
        #tf-print-root .qr-print-grid {
          display: grid;
          grid-template-columns: ${gridCols};
          gap: 8mm;
          width: 100%;
          ${singleMode ? 'max-width: 130mm; margin: 15mm auto 0;' : ''}
        }
        #tf-print-root .qr-print-card {
          border: 1.5px solid #065F46;
          border-radius: 12px;
          padding: ${singleMode ? '10mm' : '6mm'};
          text-align: center;
          background: #FFFFFF;
          break-inside: avoid;
          page-break-inside: avoid;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3mm;
        }
        #tf-print-root .qr-print-brand {
          font-size: ${singleMode ? '12pt' : '9pt'};
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: #059669;
          margin: 0;
        }
        #tf-print-root .qr-print-title {
          font-size: ${singleMode ? '22pt' : '16pt'};
          font-weight: 700;
          color: #0F172A;
          margin: 0;
          line-height: 1.15;
        }
        #tf-print-root .qr-print-sub {
          font-size: ${singleMode ? '11pt' : '9pt'};
          color: #475569;
          margin: 0;
        }
        #tf-print-root .qr-print-img-wrap {
          border: 1px solid #E2E8F0;
          border-radius: 8px;
          padding: 3mm;
          background: #FFFFFF;
        }
        #tf-print-root .qr-print-img {
          width: ${qrSize};
          height: ${qrSize};
          display: block;
          image-rendering: pixelated;
        }
        #tf-print-root .qr-print-cta {
          font-size: ${singleMode ? '12pt' : '9.5pt'};
          font-weight: 700;
          color: #065F46;
          margin: 0;
        }
      }
    `;

    const cardsHtml = cards
      .map(
        (c) => `
      <div class="qr-print-card">
        <p class="qr-print-brand">${escapeHtml(restaurantName)}</p>
        <h3 class="qr-print-title">${escapeHtml(c.title)}</h3>
        <p class="qr-print-sub">${escapeHtml(c.subtitle)}</p>
        <div class="qr-print-img-wrap">
          <img class="qr-print-img" src="${c.dataUrl}" alt="${escapeHtml(c.title)}" />
        </div>
        <p class="qr-print-cta">Scannez pour commander</p>
      </div>`
      )
      .join('');

    printCustomDocument(docTitle, `<div class="qr-print-grid">${cardsHtml}</div>`, scopedCss, {
      onBlocked: (reason) => {
        setNotice({
          text:
            reason === 'sandbox'
              ? "Impression bloquée dans cet aperçu. Ouvrez dans votre navigateur (Vercel) ou utilisez « Télécharger tout »."
              : "Impression directe bloquée par ce navigateur. Utilisez « Télécharger tout » ou ouvrez dans Chrome / Safari.",
        });
      },
    });
  };

  const printAll = () => {
    const cards = getAllPrintableCards();
    printCards(cards, `QR Codes - ${restaurantName}`, false);
  };

  const printOne = (id: string) => {
    const cards = getAllPrintableCards().filter((c) => c.id === id);
    if (cards.length === 0) return;
    printCards(cards, `QR ${cards[0].title}`, true);
  };

  const drawRoundedRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) => {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  };

  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image-load-error'));
      img.src = src;
    });

  const downloadAllQrCodes = async () => {
    const cards = getAllPrintableCards();
    if (cards.length === 0 || downloadingAll) return;

    setDownloadingAll(true);
    try {
      const cols = Math.min(3, Math.max(1, cards.length));
      const rows = Math.ceil(cards.length / cols);
      const cardW = 420;
      const cardH = 520;
      const gap = 36;
      const padX = 48;
      const headerH = 96;
      const padBottom = 48;

      const canvasW = padX * 2 + cols * cardW + (cols - 1) * gap;
      const canvasH = headerH + rows * cardH + (rows - 1) * gap + padBottom;

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas-unavailable');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasW, canvasH);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#065F46';
      ctx.font = 'bold 34px Georgia, serif';
      ctx.fillText(restaurantName || 'Menu QR', canvasW / 2, 52);
      ctx.fillStyle = '#64748B';
      ctx.font = '600 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${cards.length} QR code${cards.length > 1 ? 's' : ''} · Scannez pour commander`, canvasW / 2, 80);

      const loadedImages = await Promise.all(cards.map((c) => loadImage(c.dataUrl)));

      cards.forEach((card, index) => {
        const col = index % cols;
        const row = Math.floor(index / cols);
        const x = padX + col * (cardW + gap);
        const y = headerH + row * (cardH + gap);

        // Card background + border
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = card.id === '__menu__' ? '#059669' : '#CBD5E1';
        ctx.lineWidth = 3;
        drawRoundedRect(ctx, x, y, cardW, cardH, 22);
        ctx.fill();
        ctx.stroke();

        const cx = x + cardW / 2;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#059669';
        ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
        ctx.fillText((restaurantName || '').toUpperCase().slice(0, 32), cx, y + 34);

        ctx.fillStyle = '#0F172A';
        ctx.font = 'bold 26px Georgia, serif';
        ctx.fillText(card.title.slice(0, 26), cx, y + 68);

        ctx.fillStyle = '#64748B';
        ctx.font = '500 16px system-ui, -apple-system, sans-serif';
        ctx.fillText(card.subtitle.slice(0, 34), cx, y + 94);

        // Crisp QR code box
        const qrSize = 320;
        const qrX = x + (cardW - qrSize) / 2;
        const qrY = y + 114;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 14);
        ctx.fill();
        ctx.stroke();

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(loadedImages[index], qrX, qrY, qrSize, qrSize);
        ctx.imageSmoothingEnabled = true;

        ctx.fillStyle = '#065F46';
        ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
        ctx.fillText('Scannez pour commander', cx, y + cardH - 28);
      });

      const safeRest =
        (restaurantName || 'restaurant')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'restaurant';

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `qr-tous-${safeRest}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setNotice({
        text: `Planche téléchargée (${cards.length} QR codes).`,
      });
    } catch {
      setNotice({
        text: 'Impossible de générer la planche QR.',
      });
    } finally {
      setDownloadingAll(false);
    }
  };

  const openAdd = () => {
    const nextNum = tables.reduce((max, t) => Math.max(max, t.number), 0) + 1;
    setEditing(null);
    setNumber(String(nextNum));
    setName(`Table ${nextNum}`);
    setZone('Salle');
    setSeats('4');
    setError(null);
    setEditorOpen(true);
  };

  const openEdit = (t: DiningTable) => {
    setEditing(t);
    setNumber(String(t.number));
    setName(t.name);
    setZone(t.zone);
    setSeats(String(t.seats));
    setError(null);
    setEditorOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.max(1, Math.min(500, Math.round(Number(number) || 1)));
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Indiquez le nom.');
      return;
    }
    const seatCount = Math.max(1, Math.min(40, Math.round(Number(seats) || 2)));

    setSaving(true);
    setError(null);
    try {
      const savedId = await onSaveTable({
        id: editing?.id,
        number: num,
        name: trimmed.slice(0, 40),
        zone,
        seats: seatCount,
      });
      setEditorOpen(false);
      setZoneFilter('Toutes');
      setHighlightId(savedId);
      setNotice({
        text: editing ? `« ${trimmed} » modifiée.` : `« ${trimmed} » ajoutée.`,
        printId: savedId,
      });
      window.setTimeout(() => setHighlightId(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (table: DiningTable) => {
    try {
      await onDeleteTable(table);
      setConfirmDeleteId(null);
      setNotice({ text: `« ${table.name} » supprimée.` });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="no-print flex items-center justify-between gap-2 flex-wrap">
        <h2 className="font-display text-lg font-semibold text-[#1E293B]">
          Places &amp; QR ({tables.length})
        </h2>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(generalQr || tiles.length > 0) && (
            <>
              <button
                type="button"
                onClick={printAll}
                className="h-9 sm:h-8 px-3 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-xs font-semibold flex items-center gap-1 hover:border-[#059669]"
              >
                <Printer className="w-3.5 h-3.5 text-[#059669]" />
                <span>Imprimer tout</span>
              </button>
              <button
                type="button"
                disabled={downloadingAll}
                onClick={() => void downloadAllQrCodes()}
                className="h-9 sm:h-8 px-3 rounded-full border border-[#059669] bg-[#ECFDF5] text-[#065F46] text-xs font-semibold flex items-center gap-1 hover:bg-[#D1FAE5] disabled:opacity-60"
              >
                {downloadingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Télécharger tout</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="h-9 sm:h-8 px-3 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center gap-1 hover:bg-[#047857]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter</span>
          </button>
        </div>
      </div>

      {tables.length > 0 && (
        <div className="no-print flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(['Toutes', ...ZONES] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoneFilter(z)}
              className={`h-7 px-2.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
                zoneFilter === z
                  ? 'bg-[#065F46] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569]'
              }`}
            >
              {z}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <div className="no-print bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2">
          <span>{notice.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {notice.printId && (
              <button
                type="button"
                onClick={() => printOne(notice.printId!)}
                className="h-6 px-2.5 rounded-full bg-[#059669] text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Printer className="w-3 h-3" />
                <span>Imprimer</span>
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} className="underline font-semibold">
              OK
            </button>
          </div>
        </div>
      )}

      {/* Printable QR Grid: always includes general QR Menu + table QR codes */}
      <div className="print-area qr-grid grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {generalQr && (
          <div className="bg-white border border-[#A7F3D0] rounded-2xl p-3 flex flex-col items-center text-center justify-between gap-2 break-inside-avoid">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#059669]">
                {restaurantName}
              </p>
              <h3 className="font-display text-xl font-semibold text-[#1E293B] leading-tight">
                QR Menu Général
              </h3>
              <p className="text-[11px] text-[#64748B]">Comptoir ou toute table</p>
            </div>

            <div className="p-2 bg-white rounded-xl border border-[#E2E8F0]">
              <img
                src={generalQr.dataUrl}
                alt="QR Menu Général"
                className="w-40 h-40 object-contain"
              />
            </div>

            <p className="text-[11px] font-semibold text-[#065F46]">
              Scannez pour commander
            </p>

            <div className="no-print w-full space-y-1.5 pt-1.5 border-t border-[#F1F5F9]">
              <div className="flex items-center gap-1.5 w-full">
                <button
                  type="button"
                  onClick={() => printOne('__menu__')}
                  className="flex-1 h-8 px-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadPng(generalQr.dataUrl, 'menu-general')}
                  className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                  title="Télécharger PNG"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGuestMenu(undefined)}
                  className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                  title="Tester la commande"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void copyLink('__menu__', generalQr.url)}
                  className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                  title="Copier le lien"
                >
                  {copiedId === '__menu__' ? (
                    <Check className="w-3.5 h-3.5 text-[#059669]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <a
                href={generalQr.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-[10px] font-mono text-[#64748B] truncate hover:text-[#059669]"
              >
                {generalQr.url}
              </a>
            </div>
          </div>
        )}

        {visibleTiles.map((tile) => {
          const isHighlighted = highlightId === tile.id;
          const isConfirming = confirmDeleteId === tile.id;

          return (
            <div
              key={tile.id}
              className={`bg-white rounded-2xl p-3 flex flex-col items-center text-center justify-between gap-2 break-inside-avoid ${
                isHighlighted ? 'border-2 border-[#059669]' : 'border border-[#E2E8F0]'
              }`}
            >
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#059669]">
                  {restaurantName}
                </p>
                <h3 className="font-display text-xl font-semibold text-[#1E293B] leading-tight">
                  {tile.title}
                </h3>
                <p className="text-[11px] text-[#64748B] flex items-center justify-center gap-1">
                  <span>{tile.subtitle}</span>
                  <Users className="w-3 h-3 text-[#059669]" />
                </p>
              </div>

              <div className="p-2 bg-white rounded-xl border border-[#E2E8F0]">
                <img
                  src={tile.dataUrl}
                  alt={`QR ${tile.title}`}
                  className="w-40 h-40 object-contain"
                />
              </div>

              <p className="text-[11px] font-semibold text-[#065F46]">
                Scannez pour commander
              </p>

              <div className="no-print w-full space-y-1.5 pt-1.5 border-t border-[#F1F5F9]">
                <div className="flex items-center gap-1.5 w-full">
                  <button
                    type="button"
                    onClick={() => printOne(tile.id)}
                    className="flex-1 h-8 px-2.5 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadPng(tile.dataUrl, tile.title)}
                    className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                    title="Télécharger PNG"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenGuestMenu(tile.table)}
                    className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                    title="Tester la commande"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyLink(tile.id, tile.url)}
                    className="h-8 w-8 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                    title="Copier le lien"
                  >
                    {copiedId === tile.id ? (
                      <Check className="w-3.5 h-3.5 text-[#059669]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {isConfirming ? (
                  <div className="flex items-center gap-1.5 w-full">
                    <button
                      type="button"
                      onClick={() => void handleDelete(tile.table)}
                      className="flex-1 h-7 rounded-full bg-[#DC2626] text-white text-xs font-semibold"
                    >
                      OK
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="flex-1 h-7 rounded-full border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold"
                    >
                      Non
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 w-full">
                    <button
                      type="button"
                      onClick={() => openEdit(tile.table)}
                      className="flex-1 h-7 px-2 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-medium text-[#1E293B] hover:border-[#059669] flex items-center justify-center gap-1"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Modifier</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(tile.id)}
                      className="h-7 px-2.5 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[11px] font-medium text-[#DC2626] flex items-center justify-center"
                      aria-label="Supprimer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <a
                  href={tile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[10px] font-mono text-[#64748B] truncate hover:text-[#059669]"
                >
                  {tile.url}
                </a>
              </div>
            </div>
          );
        })}

        {visibleTiles.length === 0 && (
          <div className="no-print bg-white border border-[#E2E8F0] rounded-2xl p-5 text-center flex flex-col items-center justify-center gap-2">
            <QrCode className="w-7 h-7 text-[#059669] opacity-75" />
            <p className="font-display text-base font-semibold text-[#1E293B]">
              {tables.length === 0 ? 'Aucune table créée' : 'Aucune table dans cette zone'}
            </p>
            {tables.length === 0 && (
              <button
                type="button"
                onClick={openAdd}
                className="h-8 px-3.5 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter une table</span>
              </button>
            )}
          </div>
        )}
      </div>

      {editorOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-3"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-sm bg-white rounded-2xl border border-[#E2E8F0] shadow-xl overflow-hidden"
          >
            <div className="px-3 py-2.5 border-b border-[#F1F5F9] flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#1E293B]">
                {editing ? 'Modifier' : 'Nouvelle place'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">N°</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Nom</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Table 1"
                    className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Zone</label>
                  <select
                    value={zone}
                    onChange={(e) => setZone(e.target.value as TableZone)}
                    className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs"
                  >
                    {ZONES.map((z) => (
                      <option key={z} value={z}>{z}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Places</label>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    required
                    value={seats}
                    onChange={(e) => setSeats(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] text-xs font-mono tabular-nums"
                  />
                </div>
              </div>

              {error && (
                <p className="text-[11px] text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-2.5 py-1.5 rounded-lg">
                  {error}
                </p>
              )}
            </div>

            <div className="px-3 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="h-9 px-3 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium text-[#475569]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-60"
              >
                {saving ? '…' : editing ? 'Enregistrer' : 'Créer QR'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
