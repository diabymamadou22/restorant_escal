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
import { DISH_IMAGE_PRESETS, formatPriceInput, resolveLegacyDishImageUrl } from '../lib/constants';
import { getBaseCategoryForLabel, slugifyCategoryId, type CategoryItem } from '../lib/categories';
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
  categories: CategoryItem[];
  currency: 'EUR' | 'USD' | 'CHF' | 'XOF';
  onAddCategory?: (cat: CategoryItem) => void;
  onClose: () => void;
  onSave: (payload: DishFormPayload) => Promise<void>;
}

type ExtraImageTab = 'none' | 'gallery' | 'url';

export const DishEditorModal: React.FC<DishEditorModalProps> = ({
  initialItem,
  categories,
  currency,
  onAddCategory,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialItem);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initialItem?.name || '');
  const [price, setPrice] = useState(
    initialItem ? formatPriceInput(String(initialItem.price), currency !== 'XOF') : ''
  );
  const [category, setCategory] = useState<MenuCategory>(
    initialItem?.category || categories[0]?.label || 'Plats'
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
  const [imageUrl, setImageUrl] = useState(
    initialItem?.imageUrl ? resolveLegacyDishImageUrl(initialItem.imageUrl) : ''
  );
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
      setError(err instanceof Error ? err.message : "Erreur d'image.");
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
    if (trimmed.length > 500 || !isSafeImageUrl(trimmed)) {
      setError('Lien https:// invalide.');
      return;
    }
    setUploadedImage(null);
    setImageUrl(trimmed);
  };

  const handleCreateInlineCategory = () => {
    if (!onAddCategory) return;
    const clean = newCategoryDraft.trim().slice(0, 40);
    if (!clean) return;
    const existing = categories.find((c) => c.label.toLowerCase() === clean.toLowerCase());
    if (existing) {
      setCategory(existing.label);
      setNewCategoryDraft('');
      return;
    }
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
      setError('Nom requis.');
      return;
    }
    const parsedPrice = Number(price.replace(/[\s\u00A0\u202F]+/g, '').replace(',', '.'));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000000) {
      setError('Prix invalide.');
      return;
    }
    if (
      !uploadedImage &&
      extraImageTab === 'url' &&
      urlDraft.trim() &&
      (!isSafeImageUrl(urlDraft.trim()) || urlDraft.trim().length > 500)
    ) {
      setError("Lien d'image invalide.");
      return;
    }

    const stockNum = stock.trim() === '' ? 99 : Number(stock);
    const prepNum = prepMinutes.trim() === '' ? 10 : Number(prepMinutes);
    const parsedStock = Math.max(0, Math.min(100000, Math.round(Number.isFinite(stockNum) ? stockNum : 99)));
    const parsedPrep = Math.max(0, Math.min(240, Math.round(Number.isFinite(prepNum) ? prepNum : 10)));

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
      setError(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-3"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[94vh] flex flex-col shadow-2xl border border-[#E2E8F0]"
      >
        <div className="px-3 py-2.5 border-b border-[#F1F5F9] flex items-center justify-between shrink-0">
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            {isEditing ? 'Modifier le plat' : 'Nouveau plat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">Nom *</label>
              <input
                type="text"
                required
                autoFocus
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Poulet Yassa"
                className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                Prix ({currency === 'XOF' ? 'CFA' : currency}) *
              </label>
              <input
                type="text"
                inputMode={currency === 'XOF' ? 'numeric' : 'decimal'}
                required
                value={price}
                onChange={(e) => setPrice(formatPriceInput(e.target.value, currency !== 'XOF'))}
                placeholder={currency === 'XOF' ? '2 500' : '14.50'}
                className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] text-xs font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-[#475569]">Catégorie *</label>
            <div className="flex flex-wrap gap-1">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.label)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                    category === c.label ? 'bg-[#059669] text-white' : 'bg-[#F1F5F9] text-[#475569]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
            {onAddCategory && (
              <div className="flex gap-1.5">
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
                  placeholder="+ Nouvelle catégorie…"
                  className="flex-1 h-8 px-2.5 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs"
                />
                {newCategoryDraft.trim() && (
                  <button
                    type="button"
                    onClick={handleCreateInlineCategory}
                    className="h-8 px-2.5 rounded-lg bg-[#065F46] text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
            <div className="flex items-center gap-2">
              <div className="relative w-16 h-12 rounded-xl overflow-hidden bg-[#F1F5F9] border border-[#E2E8F0] shrink-0">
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
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-white text-[#DC2626] flex items-center justify-center"
                    aria-label="Retirer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              <div className="flex-1 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={compressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-semibold flex items-center gap-1"
                >
                  {compressing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraImageTab((t) => (t === 'gallery' ? 'none' : 'gallery'))}
                  className={`h-8 px-2.5 rounded-full border text-xs font-medium flex items-center gap-1 ${
                    extraImageTab === 'gallery'
                      ? 'border-[#059669] text-[#065F46] bg-[#ECFDF5]'
                      : 'border-[#E2E8F0] text-[#475569] bg-white'
                  }`}
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Exemples</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraImageTab((t) => (t === 'url' ? 'none' : 'url'))}
                  className={`h-8 px-2.5 rounded-full border text-xs font-medium flex items-center gap-1 ${
                    extraImageTab === 'url'
                      ? 'border-[#059669] text-[#065F46] bg-[#ECFDF5]'
                      : 'border-[#E2E8F0] text-[#475569] bg-white'
                  }`}
                >
                  <Link2 className="w-3 h-3" />
                  <span>Lien</span>
                </button>
              </div>
            </div>

            {extraImageTab === 'gallery' && (
              <div className="grid grid-cols-7 gap-1">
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
                      className={`relative aspect-[4/3] rounded-lg overflow-hidden border-2 ${
                        selected ? 'border-[#059669]' : 'border-transparent'
                      }`}
                    >
                      <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                      {selected && (
                        <span className="absolute inset-0 bg-[#065F46]/40 flex items-center justify-center text-white">
                          <Check className="w-3.5 h-3.5" />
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
                placeholder="https://…"
                className="w-full h-8 px-2.5 rounded-lg border border-[#CBD5E1] text-xs"
              />
            )}
          </div>

          <div className="border-t border-[#F1F5F9] pt-1">
            <button
              type="button"
              onClick={() => setShowMoreOptions((v) => !v)}
              className="w-full py-1 flex items-center justify-between text-[11px] font-semibold text-[#64748B]"
            >
              <span>Options (stock, description)</span>
              {showMoreOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showMoreOptions && (
              <div className="space-y-2 pt-1.5">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-medium text-[#475569] mb-0.5">Stock</label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-medium text-[#475569] mb-0.5">Prep (m)</label>
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={prepMinutes}
                      onChange={(e) => setPrepMinutes(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => setAvailable((a) => !a)}
                      className={`w-full h-8 px-2 rounded-lg border text-[11px] font-semibold ${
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
                  placeholder="Description (optionnel)"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] text-xs resize-none"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg bg-[#FEF2F2] border border-[#FECACA] px-2.5 py-1.5 text-[11px] font-medium text-[#B91C1C]">
              {error}
            </div>
          )}
        </div>

        <div className="px-3 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-full border border-[#CBD5E1] bg-white text-xs font-medium text-[#475569]"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving || compressing}
            className="h-9 px-4 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? '…' : isEditing ? 'Enregistrer' : 'Ajouter'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
