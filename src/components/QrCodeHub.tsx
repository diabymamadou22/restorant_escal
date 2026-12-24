import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { DiningTable, TableZone } from '../types';

const ZONES: TableZone[] = ['Salle', 'Terrasse', 'Comptoir'];
const QR_BASE_URL_KEY = 'tf_public_qr_base_url_v1';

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

function toPublicOrigin(origin: string): string {
  return origin.replace('://ais-dev-', '://ais-pre-');
}

function isPrivateDevUrl(url: string): boolean {
  return /^https?:\/\/ais-dev-/i.test(url.trim());
}

function isAiStudioPreviewUrl(url: string): boolean {
  return /^https?:\/\/ais-(dev|pre)-/i.test(url.trim());
}

function getDefaultPublicBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const currentOrigin = normalizeBaseUrl(window.location.origin);
  const currentIsPreview = isAiStudioPreviewUrl(currentOrigin);

  try {
    const saved = window.localStorage.getItem(QR_BASE_URL_KEY);
    const normalizedSaved = saved ? normalizeBaseUrl(saved) : '';
    if (
      normalizedSaved &&
      isValidHttpOrigin(normalizedSaved) &&
      !isPrivateDevUrl(normalizedSaved) &&
      // Never let an old ais-pre preview URL override a real published domain
      (currentIsPreview || !isAiStudioPreviewUrl(normalizedSaved))
    ) {
      return normalizedSaved;
    }
  } catch {
    // ignore
  }
  return currentIsPreview ? toPublicOrigin(currentOrigin) : currentOrigin;
}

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
  onDeleteTable: (table: DiningTable) => Promise<{ hiddenLocally?: boolean }>;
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
  const [tiles, setTiles] = useState<QrTile[]>([]);
  const [generalQr, setGeneralQr] = useState<{ url: string; dataUrl: string } | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'Toutes' | TableZone>('Toutes');
  const [qrBaseUrl, setQrBaseUrl] = useState<string>(() => getDefaultPublicBaseUrl());
  const [qrBaseDraft, setQrBaseDraft] = useState<string>(() => getDefaultPublicBaseUrl());
  const [showUrlEditor, setShowUrlEditor] = useState(() =>
    isAiStudioPreviewUrl(getDefaultPublicBaseUrl())
  );
  const [urlSavedNotice, setUrlSavedNotice] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printOnlyId, setPrintOnlyId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; printId?: string } | null>(null);

  // Add / edit place modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<DiningTable | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [number, setNumber] = useState('');
  const [zone, setZone] = useState<TableZone>('Salle');
  const [seats, setSeats] = useState('4');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const normalized = normalizeBaseUrl(qrBaseUrl);
    const base = isValidHttpOrigin(normalized) ? normalized : getDefaultPublicBaseUrl();

    const generateAll = async () => {
      const generalUrl = `${base}/?menu=1`;
      try {
        const generalDataUrl = await QRCode.toDataURL(generalUrl, {
          width: 480,
          margin: 4,
          errorCorrectionLevel: 'M',
          color: { dark: '#000000', light: '#FFFFFF' },
        });
        if (active) setGeneralQr({ url: generalUrl, dataUrl: generalDataUrl });
      } catch {
        // skip
      }

      const sorted = [...tables].sort((a, b) => a.number - b.number);
      const results: QrTile[] = [];
      for (const t of sorted) {
        const url = `${base}/?menu=1&table=${encodeURIComponent(t.id)}&name=${encodeURIComponent(t.name)}`;
        try {
          const dataUrl = await QRCode.toDataURL(url, {
            width: 480,
            margin: 4,
            errorCorrectionLevel: 'M',
            color: { dark: '#000000', light: '#FFFFFF' },
          });
          results.push({
            id: t.id,
            title: t.name,
            subtitle: `N° ${t.number} · ${t.zone} · ${t.seats} place${t.seats > 1 ? 's' : ''}`,
            url,
            dataUrl,
            table: t,
          });
        } catch {
          // skip
        }
      }
      if (active) setTiles(results);
    };

    void generateAll();
    return () => {
      active = false;
    };
  }, [tables, qrBaseUrl]);

  const saveBaseUrl = (value: string) => {
    setQrBaseDraft(value);
    const rawTrimmed = value.trim();
    if (!rawTrimmed) {
      const fallback = getDefaultPublicBaseUrl();
      setQrBaseUrl(fallback);
      try {
        window.localStorage.removeItem(QR_BASE_URL_KEY);
      } catch {
        // ignore
      }
      return;
    }

    const clean = normalizeBaseUrl(rawTrimmed);
    if (!isValidHttpOrigin(clean)) return;

    const finalOrigin = isPrivateDevUrl(clean) ? toPublicOrigin(clean) : clean;
    setQrBaseUrl(finalOrigin);
    try {
      if (!isPrivateDevUrl(finalOrigin)) {
        window.localStorage.setItem(QR_BASE_URL_KEY, finalOrigin);
      } else {
        window.localStorage.removeItem(QR_BASE_URL_KEY);
      }
    } catch {
      // ignore
    }
  };

  const visibleTiles = useMemo(
    () =>
      zoneFilter === 'Toutes'
        ? tiles
        : tiles.filter((tile) => tile.table.zone === zoneFilter),
    [tiles, zoneFilter]
  );

  const copyLink = async (tile: QrTile) => {
    try {
      await navigator.clipboard.writeText(tile.url);
      setCopiedId(tile.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const printAll = () => {
    setPrintOnlyId(null);
    window.setTimeout(() => window.print(), 50);
  };

  const printOne = (id: string) => {
    setPrintOnlyId(id);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => setPrintOnlyId(null), 300);
    }, 60);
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
      setError('Indiquez le nom de la place.');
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
        text: editing
          ? `« ${trimmed} » mise à jour — son code QR est à jour.`
          : `« ${trimmed} » ajoutée — son code QR est prêt à imprimer !`,
        printId: savedId,
      });
      window.setTimeout(() => setHighlightId(null), 4500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (table: DiningTable) => {
    try {
      const res = await onDeleteTable(table);
      setConfirmDeleteId(null);
      setNotice({
        text: res.hiddenLocally
          ? `« ${table.name} » supprimée de cet appareil.`
          : `« ${table.name} » supprimée.`,
      });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Impossible de supprimer cette place.',
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
            Places &amp; Codes QR ({tables.length})
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Ajoutez une place : son code QR est généré aussitôt pour imprimer, modifier ou supprimer.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {visibleTiles.length > 0 && (
            <button
              type="button"
              onClick={printAll}
              className="min-h-[42px] px-4 rounded-full border border-[#CBD5E1] bg-white text-[#1E293B] text-xs font-semibold flex items-center justify-center gap-2 hover:border-[#059669] hover:text-[#065F46] transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer tout</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-2 hover:bg-[#047857] transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter une place</span>
          </button>
        </div>
      </div>

      {/* Public QR URL bar (fixes 403 error from private ais-dev URL) */}
      <div className="no-print bg-white border border-[#E2E8F0] rounded-2xl px-4 py-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#475569] min-w-0">
            <Globe className="w-4 h-4 text-[#059669] shrink-0" />
            <span className="truncate">
              Lien public QR :{' '}
              <strong className="font-mono text-[#065F46]">{qrBaseUrl}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowUrlEditor((v) => !v)}
            className="text-xs font-semibold text-[#059669] hover:text-[#047857] self-start sm:self-auto shrink-0"
          >
            {showUrlEditor ? 'Fermer' : 'Changer le lien'}
          </button>
        </div>

        {isAiStudioPreviewUrl(qrBaseUrl) && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-3.5 py-3 text-xs space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <div className="space-y-1">
                <p className="font-bold">
                  Collez votre lien Vercel pour activer le scan sur téléphone
                </p>
                <p className="leading-relaxed">
                  Le lien actuel (<strong className="font-mono">ais-dev / ais-pre</strong>) est un aperçu privé. Collez ci-dessous l’adresse de votre déploiement <strong>Vercel</strong> (ou ouvrez l’application directement sur Vercel) : tous les QR codes s’y mettront à jour aussitôt.
                </p>
              </div>
            </div>
          </div>
        )}

        {!isAiStudioPreviewUrl(qrBaseUrl) && (
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2">
            <span>
              {urlSavedNotice
                ? 'Lien public enregistré — tous les QR codes sont prêts pour téléphone !'
                : 'Lien public actif — prêt pour les téléphones clients.'}
            </span>
            <a
              href={`${qrBaseUrl}/?menu=1`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline inline-flex items-center gap-1 shrink-0"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Tester</span>
            </a>
          </div>
        )}

        {showUrlEditor && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveBaseUrl(qrBaseDraft);
              const cleaned = normalizeBaseUrl(qrBaseDraft);
              if (cleaned && isValidHttpOrigin(cleaned)) {
                setQrBaseDraft(isPrivateDevUrl(cleaned) ? toPublicOrigin(cleaned) : cleaned);
                setUrlSavedNotice(true);
                window.setTimeout(() => setUrlSavedNotice(false), 4000);
              }
            }}
            className="pt-1 space-y-2"
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                inputMode="url"
                value={qrBaseDraft}
                onChange={(e) => setQrBaseDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = qrBaseDraft.trim();
                  if (!trimmed) {
                    setQrBaseDraft(qrBaseUrl);
                    return;
                  }
                  const cleaned = normalizeBaseUrl(trimmed);
                  if (cleaned && isValidHttpOrigin(cleaned)) {
                    saveBaseUrl(trimmed);
                    setQrBaseDraft(isPrivateDevUrl(cleaned) ? toPublicOrigin(cleaned) : cleaned);
                  }
                }}
                placeholder="https://votre-app.vercel.app"
                className="flex-1 min-h-[38px] px-3 rounded-xl border border-[#CBD5E1] text-xs font-mono text-[#1E293B]"
              />
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] shrink-0"
              >
                Appliquer
              </button>
              <button
                type="button"
                onClick={() => {
                  const cur = normalizeBaseUrl(window.location.origin);
                  const target = isPrivateDevUrl(cur) ? toPublicOrigin(cur) : cur;
                  saveBaseUrl(target);
                  setQrBaseDraft(target);
                }}
                className="min-h-[38px] px-3.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-semibold text-[#475569] hover:border-[#059669] shrink-0"
              >
                Adresse actuelle
              </button>
            </div>
            <p className="text-[11px] text-[#64748B]">
              Collez votre adresse Vercel (ex. <span className="font-mono">https://mon-resto.vercel.app</span>). Seul le domaine est conservé et tous vos QR codes ouvrent directement la carte des plats.
            </p>
          </form>
        )}
      </div>

      {/* Zone filters */}
      {tables.length > 0 && (
        <div className="no-print flex items-center gap-1 p-1 bg-white border border-[#E2E8F0] rounded-full self-start w-fit overflow-x-auto max-w-full">
          {(['Toutes', ...ZONES] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoneFilter(z)}
              className={`min-h-[36px] px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                zoneFilter === z
                  ? 'bg-[#065F46] text-white'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              {z}
            </button>
          ))}
        </div>
      )}

      {/* Instant feedback banner after adding / editing / deleting */}
      {notice && (
        <div className="no-print bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-medium px-4 py-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>{notice.text}</span>
          <div className="flex items-center gap-2 shrink-0">
            {notice.printId && (
              <button
                type="button"
                onClick={() => printOne(notice.printId!)}
                className="min-h-[34px] px-3.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimer maintenant</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="underline font-semibold"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Grid of places with QR code */}
      {visibleTiles.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
          {generalQr && (
            <div className="print-area qr-grid bg-white border-2 border-[#059669]/30 rounded-3xl p-6 flex flex-col items-center text-center justify-between gap-4 shadow-sm">
              <div>
                <p className="text-xs font-semibold tracking-wider uppercase text-[#059669]">
                  {restaurantName}
                </p>
                <h3 className="font-display text-2xl font-semibold text-[#1E293B] mt-1">
                  Menu des plats (QR direct)
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Ouvre directement la carte pour commander
                </p>
              </div>
              <div className="p-3 bg-[#F4F7F5] rounded-2xl border border-[#E2E8F0]">
                <img
                  src={generalQr.dataUrl}
                  alt="QR Menu des plats"
                  className="w-44 h-44 object-contain rounded-lg"
                />
              </div>
              <p className="text-xs font-semibold text-[#065F46]">
                Scannez pour voir les plats et commander
              </p>
              <div className="no-print flex items-center gap-2 w-full">
                <button
                  type="button"
                  onClick={() => printOne('__menu__')}
                  className="flex-1 min-h-[38px] px-3 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#047857]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGuestMenu(undefined)}
                  className="min-h-[38px] px-3 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:border-[#059669] hover:text-[#065F46] flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Voir le menu</span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#E2E8F0] rounded-3xl p-10 text-center flex flex-col items-center justify-center space-y-3">
            <QrCode className="w-10 h-10 text-[#059669] mx-auto opacity-75" />
            <p className="font-display text-xl font-semibold text-[#1E293B]">
              {tables.length === 0
                ? 'Aucune place enregistrée'
                : 'Aucune place dans cette zone'}
            </p>
            <p className="text-xs text-[#64748B] max-w-sm mx-auto">
              Créez une place (ex. Table 1, Terrasse A) pour obtenir son propre QR code identifiant automatiquement la table.
            </p>
            {tables.length === 0 && (
              <button
                type="button"
                onClick={openAdd}
                className="mt-2 min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#047857]"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter ma première place</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          className={`print-area qr-grid grid gap-5 ${
            printOnlyId
              ? 'grid-cols-1 max-w-sm mx-auto'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
          }`}
        >
          {visibleTiles.map((tile) => {
            const hiddenForPrint = printOnlyId !== null && printOnlyId !== tile.id;
            const isHighlighted = highlightId === tile.id;
            const isConfirming = confirmDeleteId === tile.id;

            return (
              <div
                key={tile.id}
                className={`bg-white rounded-3xl p-6 flex flex-col items-center text-center justify-between gap-4 transition-all break-inside-avoid ${
                  isHighlighted
                    ? 'border-2 border-[#059669] ring-4 ring-[#059669]/15 shadow-lg'
                    : 'border-2 border-[#E2E8F0] shadow-[0_4px_20px_-6px_rgba(15,23,42,0.06)]'
                } ${hiddenForPrint ? 'no-print' : ''}`}
              >
                <div>
                  <p className="text-xs font-semibold tracking-wider uppercase text-[#059669]">
                    {restaurantName}
                  </p>
                  <h3 className="font-display text-3xl font-semibold text-[#1E293B] mt-1">
                    {tile.title}
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5 flex items-center justify-center gap-1">
                    <span>{tile.subtitle}</span>
                    <Users className="w-3 h-3 inline text-[#059669]" />
                  </p>
                </div>

                <div className="p-3 bg-[#F4F7F5] rounded-2xl border border-[#E2E8F0]">
                  <img
                    src={tile.dataUrl}
                    alt={`QR ${tile.title}`}
                    className="w-44 h-44 object-contain rounded-lg"
                  />
                </div>

                <p className="text-xs font-semibold text-[#065F46]">
                  Scannez pour voir le menu et commander
                </p>
                <a
                  href={tile.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="no-print text-[10px] font-mono text-[#64748B] hover:text-[#059669] truncate max-w-full underline decoration-[#CBD5E1]"
                  title={tile.url}
                >
                  {tile.url.replace(/^https?:\/\//i, '')}
                </a>

                {/* Non-printable management controls */}
                <div className="no-print w-full space-y-2 pt-2 border-t border-[#F1F5F9]">
                  <div className="flex items-center gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => printOne(tile.id)}
                      className="flex-1 min-h-[38px] px-3 rounded-full bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#047857]"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Imprimer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenGuestMenu(tile.table)}
                      className="min-h-[38px] w-10 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669] hover:text-[#065F46]"
                      title="Tester le menu de cette place"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyLink(tile)}
                      className="min-h-[38px] w-10 rounded-full border border-[#E2E8F0] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                      title="Copier le lien QR"
                    >
                      {copiedId === tile.id ? (
                        <Check className="w-3.5 h-3.5 text-[#059669]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {isConfirming ? (
                    <div className="flex items-center gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => void handleDelete(tile.table)}
                        className="flex-1 min-h-[36px] rounded-full bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#B91C1C]"
                      >
                        Confirmer
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="flex-1 min-h-[36px] rounded-full border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold"
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => openEdit(tile.table)}
                        className="flex-1 min-h-[36px] px-3 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium text-[#1E293B] hover:border-[#059669] hover:text-[#065F46] flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Modifier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(tile.id)}
                        className="min-h-[36px] px-3 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#DC2626] hover:bg-[#FEE2E2] flex items-center justify-center gap-1.5 transition-colors"
                        aria-label="Supprimer la place"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Place Modal */}
      {editorOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white rounded-3xl border border-[#E2E8F0] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-[#F1F5F9] flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold text-[#1E293B]">
                {editing ? 'Modifier la place' : 'Nouvelle place'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Numéro
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Nom de la place
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex : Table 1, Terrasse A"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Zone
                  </label>
                  <select
                    value={zone}
                    onChange={(e) => setZone(e.target.value as TableZone)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] bg-white text-sm"
                  >
                    {ZONES.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Places assises
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    required
                    value={seats}
                    onChange={(e) => setSeats(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#CBD5E1] text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {!editing && (
                <p className="text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-3 py-2">
                  Un code QR unique prêt à imprimer sera créé automatiquement pour cette place.
                </p>
              )}

              {error && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-xl">
                  {error}
                </p>
              )}
            </div>

            <div className="px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="min-h-[42px] px-4 rounded-full border border-[#CBD5E1] bg-white text-sm font-medium text-[#475569]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] disabled:opacity-60"
              >
                {saving
                  ? 'Création...'
                  : editing
                    ? 'Enregistrer'
                    : 'Créer & générer QR'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
