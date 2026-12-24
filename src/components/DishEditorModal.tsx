import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { MenuCategory, MenuItem } from '../types';
import { DISH_IMAGE_PRESETS } from '../lib/constants';
import {
  getBaseCategoryForLabel,
  slugifyCategoryId,
  type CategoryItem,
} from '../lib/categories';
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
  initialCategoryLabel?: string;
  categories: CategoryItem[];
  currency: 'EUR' | 'USD' | 'CHF' | 'XOF';
  onAddCategory?: (cat: CategoryItem) => void;
  onClose: () => void;
  onSave: (payload: DishFormPayload) => Promise<void>;
}

type ExtraImageTab = 'none' | 'gallery' | 'url';

export const DishEditorModal: React.FC<DishEditorModalProps> = ({
  initialItem,
  initialCategoryLabel,
  categories,
  currency,
  onAddCategory,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialItem);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initialItem?.name || '');
  const [price, setPrice] = useState(initialItem ? String(initialItem.price) : '');
  const [category, setCategory] = useState<MenuCategory>(
    initialCategoryLabel || initialItem?.category || categories[0]?.label || 'Plats'
  );
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [stock, setStock] = useState(initialItem ? String(initialItem.stock) : '99');
  const [prepMinutes, setPrepMinutes] = useState(
    initialItem?.prepMinutes !== undefined ? String(initialItem.prepMinutes) : '10'
  );
  const [description, setDescription] = useState(initialItem?.description || '');
  const [available, setAvailable] = useState(initialItem ? initialItem.available : true);
  const [showMoreOptions, setShowMoreOptions] = useState(isEditing);

  const [extraImageTab, setExtraImageTab] = useState<ExtraImageTab>('none');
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

  const previewSrc = uploadedImage?.dataUrl || imageUrl || undefined;

  const processFile = async (file: File) => {
    setError(null);
    setCompressing(true);
    try {
      const compressed = await compressDishImageFile(file);
      setUploadedImage(compressed);
      setImageUrl('');
      setExtraImageTab('none');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de charger l'image.");
    } finally {
      setCompressing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
    e.target.value = '';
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
      setError("Lien d'image trop long (500 caractères max).");
      return;
    }
    if (!isSafeImageUrl(trimmed)) {
      setError('Utilisez un lien commençant par https://');
      return;
    }
    setUploadedImage(null);
    setImageUrl(trimmed);
  };

  const handleCreateInlineCategory = () => {
    if (!onAddCategory) return;
    const clean = newCategoryDraft.trim().slice(0, 40);
    if (!clean) return;
    const created: CategoryItem = {
      id: slugifyCategoryId(clean),
      label: clean,
      baseCategory: getBaseCategoryForLabel(clean, categories),
    };
    onAddCategory(created);
    setCategory(created.label);
    setNewCategoryDraft('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Indiquez le nom du plat.');
      return;
    }

    const parsedPrice = Number(price.replace(/\s+/g, '').replace(',', '.'));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000000) {
      setError('Indiquez un prix valide.');
      return;
    }

    if (
      extraImageTab === 'url' &&
      urlDraft.trim() &&
      (!isSafeImageUrl(urlDraft.trim()) || urlDraft.trim().length > 500)
    ) {
      setError("Le lien d'image n'est pas valide.");
      return;
    }

    const parsedStock = Math.max(0, Math.min(100000, Math.round(Number(stock) || 99)));
    const parsedPrep = Math.max(0, Math.min(240, Math.round(Number(prepMinutes) || 10)));

    setSaving(true);
    try {
      await onSave({
        id: initialItem?.id,
        name: trimmedName.slice(0, 80),
        category: category.trim().slice(0, 40) || 'Plats',
        price: currency === 'XOF' ? Math.round(parsedPrice) : Number(parsedPrice.toFixed(2)),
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
      setError(
        err instanceof Error ? err.message : "Erreur lors de l'enregistrement du plat."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Modifier le plat' : 'Nouveau plat'}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[94vh] flex flex-col shadow-2xl border border-[#E2E8F0]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#F1F5F9] flex items-center justify-between gap-4 shrink-0">
          <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
            {isEditing ? 'Modifier le plat' : 'Nouveau plat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center hover:bg-[#E2E8F0]"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Fast body: Name + Price + Category + Photo */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1. Name & Price */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#475569] mb-1">
                Nom du plat *
              </label>
              <input
                type="text"
                required
                autoFocus
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex : Poulet Yassa, Thiéboudienne..."
                className="w-full min-h-[46px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1">
                Prix ({currency === 'XOF' ? 'FCFA' : currency}) *
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={currency === 'XOF' ? '2500' : '14.50'}
                className="w-full min-h-[46px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm font-mono tabular-nums text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
            </div>
          </div>

          {/* 2. Category + direct inline add */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#475569]">
              Catégorie *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.label)}
                  className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                    category === c.label
                      ? 'bg-[#059669] text-white'
                      : 'bg-[#F1F5F9] text-[#475569] hover:text-[#1E293B]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              {!categories.some((c) => c.label === category) && category && (
                <button
                  type="button"
                  onClick={() => setCategory(category)}
                  className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold bg-[#059669] text-white whitespace-nowrap"
                >
                  {category}
                </button>
              )}
            </div>
            {onAddCategory && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  maxLength={40}
                  value={newCategoryDraft}
                  onChange={(e) => setNewCategoryDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateInlineCategory();
                    }
                  }}
                  placeholder="+ Créer une nouvelle catégorie..."
                  className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs focus:outline-none focus:border-[#059669] focus:bg-white"
                />
                {newCategoryDraft.trim() && (
                  <button
                    type="button"
                    onClick={handleCreateInlineCategory}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#065F46] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Créer</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. One-tap optional photo */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-[#475569]">
              Photo du plat (optionnel)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex items-center gap-3">
              <div className="relative w-20 h-16 rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E2E8F0] shrink-0">
                <DishImage
                  src={previewSrc}
                  alt={name || 'Aperçu'}
                  category={category}
                  className="w-full h-full object-cover"
                />
                {previewSrc && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedImage(null);
                      setImageUrl('');
                      setUrlDraft('');
                    }}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-white/95 text-[#DC2626] flex items-center justify-center shadow-xs"
                    aria-label="Retirer la photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="flex-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={compressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[42px] px-4 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-semibold hover:bg-[#D1FAE5] flex items-center gap-2 transition-colors"
                >
                  {compressing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>{previewSrc ? 'Changer' : 'Choisir une photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExtraImageTab((t) => (t === 'gallery' ? 'none' : 'gallery'))
                  }
                  className={`min-h-[42px] px-3.5 rounded-full border text-xs font-medium flex items-center gap-1.5 ${
                    extraImageTab === 'gallery'
                      ? 'border-[#059669] text-[#065F46] bg-[#ECFDF5]'
                      : 'border-[#E2E8F0] text-[#475569] bg-white'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Exemples</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExtraImageTab((t) => (t === 'url' ? 'none' : 'url'))
                  }
                  className={`min-h-[42px] px-3.5 rounded-full border text-xs font-medium flex items-center gap-1.5 ${
                    extraImageTab === 'url'
                      ? 'border-[#059669] text-[#065F46] bg-[#ECFDF5]'
                      : 'border-[#E2E8F0] text-[#475569] bg-white'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Lien</span>
                </button>
              </div>
            </div>

            {extraImageTab === 'gallery' && (
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 pt-1">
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
                        setExtraImageTab('none');
                      }}
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 ${
                        selected ? 'border-[#059669]' : 'border-transparent'
                      }`}
                      title={preset.label}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="w-full h-full object-cover"
                      />
                      {selected && (
                        <span className="absolute inset-0 bg-[#065F46]/40 flex items-center justify-center text-white">
                          <Check className="w-4 h-4" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {extraImageTab === 'url' && (
              <input
                type="url"
                value={urlDraft}
                onChange={(e) => handleApplyUrl(e.target.value)}
                placeholder="https://exemple.com/mon-plat.jpg"
                className="w-full min-h-[40px] px-3.5 rounded-xl border border-[#CBD5E1] bg-white text-xs"
              />
            )}
          </div>

          {/* 4. Optional details toggle */}
          <div className="pt-1 border-t border-[#F1F5F9]">
            <button
              type="button"
              onClick={() => setShowMoreOptions((v) => !v)}
              className="w-full py-2 flex items-center justify-between text-xs font-semibold text-[#64748B] hover:text-[#1E293B]"
            >
              <span>Plus d’options (stock, description, visibilité)</span>
              {showMoreOptions ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showMoreOptions && (
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1">
                      Stock
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1">
                      Prep (min)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={prepMinutes}
                      onChange={(e) => setPrepMinutes(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-[#CBD5E1] text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 flex items-end">
                    <button
                      type="button"
                      onClick={() => setAvailable((a) => !a)}
                      className={`w-full min-h-[40px] px-3 rounded-xl border text-xs font-semibold ${
                        available
                          ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                          : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#64748B]'
                      }`}
                    >
                      {available ? 'Visible' : 'Masqué'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Courte description (optionnel)"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#CBD5E1] text-xs resize-none"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-2.5 text-xs font-medium text-[#B91C1C]">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full border border-[#CBD5E1] bg-white text-sm font-medium text-[#475569]"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving || compressing}
            className="min-h-[44px] px-6 rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center gap-2 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{saving ? 'Enregistrement...' : isEditing ? 'Enregistrer' : 'Ajouter'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
