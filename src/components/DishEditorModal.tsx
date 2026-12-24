import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Image as ImageIcon,
  Link2,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MenuCategory, MenuItem } from '../types';
import { DISH_IMAGE_PRESETS, formatMoney, MENU_CATEGORIES } from '../lib/constants';
import { compressDishImageFile, isSafeImageUrl } from '../lib/imageUtils';
import { DishImage } from './DishImage';

export interface DishFormPayload {
  id?: string;
  name: string;
  category: MenuCategory;
  price: number;
  stock: number;
  lowStockThreshold: number;
  unit: string;
  prepMinutes: number;
  description: string;
  imageUrl?: string;
  uploadedImage?: { dataUrl: string; mimeType: 'image/jpeg' | 'image/webp' } | null;
  available: boolean;
}

interface DishEditorModalProps {
  initialItem?: MenuItem | null;
  currency: 'EUR' | 'USD' | 'CHF' | 'XOF';
  onClose: () => void;
  onSave: (payload: DishFormPayload) => Promise<void>;
}

type ImageMode = 'upload' | 'gallery' | 'url';

export const DishEditorModal: React.FC<DishEditorModalProps> = ({
  initialItem,
  currency,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialItem);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initialItem?.name || '');
  const [category, setCategory] = useState<MenuCategory>(initialItem?.category || 'Plats');
  const [price, setPrice] = useState(initialItem ? String(initialItem.price) : '');
  const [stock, setStock] = useState(initialItem ? String(initialItem.stock) : '20');
  const [prepMinutes, setPrepMinutes] = useState(
    initialItem?.prepMinutes !== undefined ? String(initialItem.prepMinutes) : '10'
  );
  const [description, setDescription] = useState(initialItem?.description || '');
  const [available, setAvailable] = useState(initialItem ? initialItem.available : true);

  const [imageMode, setImageMode] = useState<ImageMode>('upload');
  const [imageUrl, setImageUrl] = useState(initialItem?.imageUrl || '');
  const [uploadedImage, setUploadedImage] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg' | 'image/webp';
  } | null>(null);
  const [urlDraft, setUrlDraft] = useState(
    initialItem?.imageUrl &&
      !initialItem.imageUrl.startsWith('/src/assets/') &&
      !initialItem.imageUrl.startsWith('dish-img://')
      ? initialItem.imageUrl
      : ''
  );

  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const previewSrc = uploadedImage?.dataUrl || imageUrl || undefined;

  const processFile = async (file: File) => {
    setError(null);
    setCompressing(true);
    try {
      const compressed = await compressDishImageFile(file);
      setUploadedImage(compressed);
      setImageUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger l'image.");
    } finally {
      setCompressing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleApplyUrl = (value: string) => {
    setUrlDraft(value);
    setError(null);
    const trimmed = value.trim();
    if (!trimmed) {
      if (!uploadedImage) setImageUrl('');
      return;
    }
    if (trimmed.length > 500) {
      setError("Le lien de l'image est trop long (500 caractères maximum).");
      return;
    }
    if (!isSafeImageUrl(trimmed)) {
      setError('Utilisez un lien commençant par https://');
      return;
    }
    setUploadedImage(null);
    setImageUrl(trimmed);
  };

  const handleClearImage = () => {
    setUploadedImage(null);
    setImageUrl('');
    setUrlDraft('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Indiquez le nom du plat.');
      return;
    }

    const parsedPrice = Number(price.replace(',', '.'));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000) {
      setError('Indiquez un prix valide.');
      return;
    }

    const parsedStock = Math.max(0, Math.min(100000, Math.round(Number(stock) || 0)));
    const parsedPrep = Math.max(0, Math.min(240, Math.round(Number(prepMinutes) || 10)));

    if (imageMode === 'url' && urlDraft.trim() && (!isSafeImageUrl(urlDraft.trim()) || urlDraft.trim().length > 500)) {
      setError("Le lien d'image n'est pas valide.");
      return;
    }

    setSaving(true);
    try {
      await onSave({
        id: initialItem?.id,
        name: trimmedName.slice(0, 80),
        category,
        price: Number(parsedPrice.toFixed(2)),
        stock: parsedStock,
        lowStockThreshold: initialItem?.lowStockThreshold ?? 5,
        unit: initialItem?.unit || 'portions',
        prepMinutes: parsedPrep,
        description: description.trim().slice(0, 240),
        imageUrl: uploadedImage ? undefined : imageUrl.trim() || undefined,
        uploadedImage,
        available,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'enregistrement du plat.");
    } finally {
      setSaving(false);
    }
  };

  const previewPrice = Number(price.replace(',', '.'));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Modifier le plat' : 'Ajouter un plat'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[94vh] flex flex-col shadow-2xl border border-[#E2E8F0]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#F1F5F9] flex items-center justify-between gap-4 shrink-0">
          <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
            {isEditing ? 'Modifier le plat' : 'Ajouter un plat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center hover:bg-[#E2E8F0] transition-colors"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Live card preview + photo controls */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <div className="md:col-span-5 space-y-2">
              <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E2E8F0]">
                <DishImage
                  src={previewSrc}
                  alt={name || 'Aperçu du plat'}
                  category={category}
                  className="w-full h-full"
                />
                {previewSrc && (
                  <button
                    type="button"
                    onClick={handleClearImage}
                    className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 text-[#B91C1C] shadow-sm flex items-center justify-center hover:bg-white transition-colors"
                    aria-label="Retirer l'image"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2 px-1">
                <span className="font-display text-base font-semibold text-[#1E293B] truncate">
                  {name.trim() || 'Nom du plat'}
                </span>
                <span className="font-mono text-sm font-bold text-[#065F46] tabular-nums shrink-0">
                  {formatMoney(Number.isFinite(previewPrice) && previewPrice >= 0 ? previewPrice : 0, currency)}
                </span>
              </div>
            </div>

            <div className="md:col-span-7 space-y-3">
              {/* Simple image mode switcher */}
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-full">
                {([
                  { id: 'upload', label: 'Photo', icon: <Camera className="w-3.5 h-3.5" /> },
                  { id: 'gallery', label: 'Galerie', icon: <ImageIcon className="w-3.5 h-3.5" /> },
                  { id: 'url', label: 'Lien web', icon: <Link2 className="w-3.5 h-3.5" /> },
                ] as const).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setImageMode(m.id);
                      setError(null);
                    }}
                    className={`flex-1 min-h-[36px] px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      imageMode === m.id
                        ? 'bg-white text-[#065F46] shadow-xs'
                        : 'text-[#64748B] hover:text-[#1E293B]'
                    }`}
                  >
                    {m.icon}
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>

              {imageMode === 'upload' && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                    isDragging
                      ? 'border-[#059669] bg-[#ECFDF5]'
                      : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#059669]/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {compressing ? (
                    <div className="py-3 flex flex-col items-center gap-2 text-[#065F46]">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span className="text-xs font-medium">Préparation de la photo...</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-[#475569]">
                        Prenez une photo du plat ou importez une image. Elle est optimisée automatiquement.
                      </p>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[42px] px-5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] transition-colors inline-flex items-center gap-2 shadow-xs"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{uploadedImage ? 'Changer la photo' : 'Choisir une photo'}</span>
                      </button>
                      {uploadedImage && (
                        <div className="text-[11px] font-medium text-[#065F46] flex items-center justify-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>Photo prête</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {imageMode === 'gallery' && (
                <div className="grid grid-cols-4 gap-2">
                  {DISH_IMAGE_PRESETS.map((preset) => {
                    const selected = !uploadedImage && imageUrl === preset.url;
                    return (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => {
                          setUploadedImage(null);
                          setImageUrl(preset.url);
                          setUrlDraft('');
                          setError(null);
                        }}
                        className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all ${
                          selected
                            ? 'border-[#059669] ring-2 ring-[#059669]/25'
                            : 'border-transparent hover:border-[#CBD5E1]'
                        }`}
                        title={preset.label}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {selected && (
                          <span className="absolute inset-0 bg-[#065F46]/35 flex items-center justify-center text-white">
                            <Check className="w-5 h-5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {imageMode === 'url' && (
                <div className="space-y-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-4">
                  <label className="block text-xs font-medium text-[#475569]">
                    Collez le lien d’une image (https://...)
                  </label>
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => handleApplyUrl(e.target.value)}
                    placeholder="https://exemple.com/mon-plat.jpg"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Core dish fields */}
          <div className="space-y-4 pt-4 border-t border-[#F1F5F9]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Nom du plat
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex : Poulet Yassa, Burger Chef..."
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Prix ({currency})
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="14.50"
                  className="w-full min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono tabular-nums text-[#1E293B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">
                Catégorie
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MENU_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={`min-h-[38px] px-4 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                      category === c
                        ? 'bg-[#059669] text-white'
                        : 'bg-[#F1F5F9] text-[#475569] hover:text-[#1E293B]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Stock disponible
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Préparation (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={prepMinutes}
                  onChange={(e) => setPrepMinutes(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2 sm:col-span-1 flex items-end">
                <button
                  type="button"
                  onClick={() => setAvailable((a) => !a)}
                  className={`w-full min-h-[42px] px-4 rounded-xl border text-xs font-semibold transition-colors ${
                    available
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                      : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#64748B]'
                  }`}
                >
                  {available ? 'Visible sur le menu' : 'En pause (masqué)'}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#475569]">
                  Ingrédients / courte description (optionnel)
                </label>
                <span className="text-[11px] font-mono text-[#94A3B8] tabular-nums">
                  {description.length}/240
                </span>
              </div>
              <textarea
                rows={2}
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex : Riz parfumé, sauce citron-oignons, poulet grillé au feu de bois."
                className="w-full px-4 py-2.5 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] resize-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-2.5 text-xs font-medium text-[#B91C1C]">
              {error}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full border border-[#CBD5E1] bg-white text-sm font-medium text-[#475569] hover:text-[#1E293B]"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving || compressing}
            className="min-h-[44px] px-6 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center gap-2 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'Enregistrement...' : isEditing ? 'Enregistrer' : 'Ajouter à la carte'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
