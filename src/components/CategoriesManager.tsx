import React, { useState } from 'react';
import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import type { BaseMenuCategory, MenuItem } from '../types';
import {
  getBaseCategoryForLabel,
  getDishDisplayCategory,
  QUICK_MALI_CATEGORY_SUGGESTIONS,
  slugifyCategoryId,
  type CategoryItem,
} from '../lib/categories';

interface CategoriesManagerProps {
  categories: CategoryItem[];
  menuItems: MenuItem[];
  dishCategoryLabels: Record<string, string>;
  onAddCategory: (cat: CategoryItem) => void;
  onRenameCategory: (cat: CategoryItem, newLabel: string, newBase: BaseMenuCategory) => void;
  onDeleteCategory: (cat: CategoryItem) => void;
}

export const CategoriesManager: React.FC<CategoriesManagerProps> = ({
  categories,
  menuItems,
  dishCategoryLabels,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const countForCategory = (label: string) =>
    menuItems.filter(
      (item) =>
        getDishDisplayCategory(item, dishCategoryLabels).toLowerCase() ===
        label.toLowerCase()
    ).length;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLabel.trim().slice(0, 40);
    if (!clean) return;
    if (categories.some((c) => c.label.toLowerCase() === clean.toLowerCase())) {
      setNewLabel('');
      return;
    }
    onAddCategory({
      id: slugifyCategoryId(clean),
      label: clean,
      baseCategory: getBaseCategoryForLabel(clean, categories),
    });
    setNewLabel('');
  };

  const missingSuggestions = QUICK_MALI_CATEGORY_SUGGESTIONS.filter(
    (s) => !categories.some((c) => c.label.toLowerCase() === s.label.toLowerCase())
  );

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-3xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#059669]" />
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">
            Catégories ({categories.length})
          </h2>
        </div>
        <p className="text-xs text-[#64748B]">
          Tapez juste un nom pour ajouter une catégorie en un clic.
        </p>
      </div>

      {/* Ultra-simple 1-field add form */}
      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          type="text"
          maxLength={40}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Ex : Grillades, Jus naturels, Petits-déjeuners..."
          className="flex-1 min-w-0 min-h-[44px] px-4 rounded-xl border border-[#CBD5E1] bg-white text-sm text-[#1E293B] focus:outline-none focus:border-[#059669]"
        />
        <button
          type="submit"
          disabled={!newLabel.trim()}
          className="min-h-[44px] px-5 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857] transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Ajouter</span>
        </button>
      </form>

      {/* 1-tap quick suggestions */}
      {missingSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#64748B] mr-1">
            Ajouts rapides :
          </span>
          {missingSuggestions.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() =>
                onAddCategory({
                  id: slugifyCategoryId(s.label),
                  label: s.label,
                  baseCategory: s.baseCategory,
                })
              }
              className="min-h-[32px] px-3 rounded-full border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs font-medium text-[#475569] hover:border-[#059669] hover:text-[#065F46] hover:bg-[#ECFDF5] transition-colors"
            >
              + {s.label}
            </button>
          ))}
        </div>
      )}

      {/* Existing categories */}
      <div className="flex flex-wrap gap-2 pt-1">
        {categories.map((cat) => {
          const isEditing = editingId === cat.id;
          const count = countForCategory(cat.label);

          if (isEditing) {
            return (
              <div
                key={cat.id}
                className="flex items-center gap-1.5 px-2 py-1.5 rounded-full border border-[#059669] bg-[#ECFDF5]"
              >
                <input
                  type="text"
                  maxLength={40}
                  value={editLabel}
                  autoFocus
                  onChange={(e) => setEditLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = editLabel.trim().slice(0, 40);
                      if (clean) {
                        onRenameCategory(
                          cat,
                          clean,
                          getBaseCategoryForLabel(clean, categories)
                        );
                      }
                      setEditingId(null);
                    } else if (e.key === 'Escape') {
                      setEditingId(null);
                    }
                  }}
                  className="w-36 h-7 px-2.5 rounded-full border border-[#CBD5E1] bg-white text-xs text-[#1E293B]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = editLabel.trim().slice(0, 40);
                    if (clean) {
                      onRenameCategory(
                        cat,
                        clean,
                        getBaseCategoryForLabel(clean, categories)
                      );
                    }
                    setEditingId(null);
                  }}
                  className="w-7 h-7 rounded-full bg-[#059669] text-white flex items-center justify-center"
                  aria-label="Valider"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="w-7 h-7 rounded-full bg-white border border-[#CBD5E1] text-[#64748B] flex items-center justify-center"
                  aria-label="Annuler"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={cat.id}
              className="pl-3.5 pr-1.5 py-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2"
            >
              <span className="text-xs font-semibold text-[#1E293B]">
                {cat.label}
              </span>
              <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                {count}
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingId(cat.id);
                  setEditLabel(cat.label);
                }}
                className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669] hover:text-[#065F46] flex items-center justify-center"
                aria-label="Renommer"
              >
                <Pencil className="w-3 h-3" />
              </button>
              {confirmDeleteId === cat.id ? (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteCategory(cat);
                    setConfirmDeleteId(null);
                  }}
                  className="h-7 px-2.5 rounded-full bg-[#DC2626] text-white text-[11px] font-semibold"
                >
                  OK
                </button>
              ) : (
                <button
                  type="button"
                  disabled={categories.length <= 1}
                  onClick={() => setConfirmDeleteId(cat.id)}
                  className="w-7 h-7 rounded-full bg-white border border-[#E2E8F0] text-[#64748B] hover:border-[#DC2626] hover:text-[#DC2626] flex items-center justify-center disabled:opacity-40"
                  aria-label="Supprimer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
