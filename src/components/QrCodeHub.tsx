import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ExternalLink, Printer, QrCode, Copy, Check } from 'lucide-react';
import type { DiningTable } from '../types';

interface QrCodeHubProps {
  tables: DiningTable[];
  restaurantName: string;
  onOpenGuestMenu: (table?: DiningTable) => void;
}

interface QrTile {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  dataUrl: string;
  table?: DiningTable;
}

export const QrCodeHub: React.FC<QrCodeHubProps> = ({
  tables,
  restaurantName,
  onOpenGuestMenu,
}) => {
  const [tiles, setTiles] = useState<QrTile[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    const generateAll = async () => {
      const targets: Array<{ id: string; title: string; subtitle: string; url: string; table?: DiningTable }> = [
        {
          id: 'general',
          title: 'Livraison / Emporter',
          subtitle: 'Menu général',
          url: `${origin}/?menu=1&mode=delivery`,
        },
        ...[...tables]
          .sort((a, b) => a.number - b.number)
          .map((t) => ({
            id: t.id,
            title: t.name,
            subtitle: `${t.zone} · ${t.seats} pl.`,
            url: `${origin}/?menu=1&table=${encodeURIComponent(t.id)}&name=${encodeURIComponent(t.name)}`,
            table: t,
          })),
      ];

      const results: QrTile[] = [];
      for (const item of targets) {
        try {
          const dataUrl = await QRCode.toDataURL(item.url, {
            width: 320,
            margin: 2,
            color: { dark: '#065F46', light: '#FFFFFF' },
          });
          results.push({ ...item, dataUrl });
        } catch {
          // skip
        }
      }
      if (active) setTiles(results);
    };

    generateAll();
    return () => {
      active = false;
    };
  }, [tables]);

  const copyLink = async (tile: QrTile) => {
    try {
      await navigator.clipboard.writeText(tile.url);
      setCopiedId(tile.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
          Codes QR
        </h2>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold flex items-center gap-2 hover:bg-[#047857] transition-colors shrink-0 shadow-sm"
        >
          <Printer className="w-4 h-4" />
          <span>Imprimer</span>
        </button>
      </div>

      {tiles.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-3xl p-10 text-center">
          <QrCode className="w-8 h-8 text-[#059669] mx-auto" />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {tiles.map((tile) => (
            <div
              key={tile.id}
              className="bg-white border border-[#E2E8F0] rounded-3xl p-5 flex flex-col items-center text-center justify-between gap-4 shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)] break-inside-avoid"
            >
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#059669]">
                  {restaurantName}
                </p>
                <h3 className="font-display text-xl font-semibold text-[#1E293B] mt-0.5">
                  {tile.title}
                </h3>
                <p className="text-xs text-[#64748B]">{tile.subtitle}</p>
              </div>

              <div className="p-2.5 bg-[#F4F7F5] rounded-2xl">
                <img
                  src={tile.dataUrl}
                  alt={`QR ${tile.title}`}
                  className="w-36 h-36 object-contain rounded-lg"
                />
              </div>

              <div className="no-print flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => onOpenGuestMenu(tile.table)}
                  className="flex-1 min-h-[38px] px-3 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#047857]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ouvrir</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyLink(tile)}
                  className="min-h-[38px] w-10 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:bg-[#F8FAFC]"
                  title="Copier"
                >
                  {copiedId === tile.id ? (
                    <Check className="w-3.5 h-3.5 text-[#059669]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
