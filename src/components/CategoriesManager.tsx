import React, { useState } from 'react';
import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import type { BaseMenuCategory, MenuItem } from '../types';
import {
  getBaseCategoryForLabel,
  QUICK_MALI_CATEGORY_SUGGESTIONS,
  slugifyCategoryId,
  type CategoryItem,
} from '../lib/categories';

interface CategoriesManagerProps {
  categories: CategoryItem[];
  menuItems: MenuItem[];
  onAddCategory: (cat: CategoryItem) => void;
  onRenameCategory: (cat: CategoryItem, newLabel: string, newBase: BaseMenuCategory) => void;
  onDeleteCategory: (cat: CategoryItem) => void;
}

export const CategoriesManager: React.FC<CategoriesManagerProps> = ({
  categories,
  menuItems,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
}) => {
  const [newLabel, setNewLabel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const countForCategory = (label: string) =>
    menuItems.filter((item) => (item.category || '').toLowerCase() === label.toLowerCase()).length;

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
    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-2.5 space-y-2">
      <div className="flex items-center gap-1.5">
        <Tag className="w-3.5 h-3.5 text-[#059669]" />
        <h2 className="font-display text-base font-semibold text-[#1E293B]">
          Catégories ({categories.length})
        </h2>
      </div>

      <form onSubmit={handleAdd} className="flex gap-1.5">
        <input
          type="text"
          maxLength={40}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="Nouvelle catégorie…"
          className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
        />
        <button
          type="submit"
          disabled={!newLabel.trim()}
          className="h-9 px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] flex items-center gap-1 disabled:opacity-50 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ajouter</span>
        </button>
      </form>

      {missingSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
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
              className="h-6 px-2 rounded-full border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[11px] font-medium text-[#475569] hover:border-[#059669] hover:text-[#065F46]"
            >
              + {s.label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {categories.map((cat) => {
          const isEditing = editingId === cat.id;
          const count = countForCategory(cat.label);

          if (isEditing) {
            return (
              <div
                key={cat.id}
                className="flex items-center gap-1 px-1.5 py-1 rounded-full border border-[#059669] bg-[#ECFDF5]"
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
                      const isDup =
                        clean.toLowerCase() !== cat.label.toLowerCase() &&
                        categories.some((c) => c.label.toLowerCase() === clean.toLowerCase());
                      if (clean && !isDup) {
                        onRenameCategory(cat, clean, getBaseCategoryForLabel(clean, categories));
                      }
                      setEditingId(null);
                    } else if (e.key === 'Escape') {
                      setEditingId(null);
                    }
                  }}
                  className="w-28 h-6 px-2 rounded-full border border-[#CBD5E1] bg-white text-[11px] text-[#1E293B]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = editLabel.trim().slice(0, 40);
                    const isDup =
                      clean.toLowerCase() !== cat.label.toLowerCase() &&
                      categories.some((c) => c.label.toLowerCase() === clean.toLowerCase());
                    if (clean && !isDup) {
                      onRenameCategory(cat, clean, getBaseCategoryForLabel(clean, categories));
                    }
                    setEditingId(null);
                  }}
                  className="w-6 h-6 rounded-full bg-[#059669] text-white flex items-center justify-center"
                  aria-label="Valider"
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="w-6 h-6 rounded-full bg-white border border-[#CBD5E1] text-[#64748B] flex items-center justify-center"
                  aria-label="Annuler"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={cat.id}
              className="pl-2.5 pr-1 py-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-1"
            >
              <span className="text-[11px] font-semibold text-[#1E293B]">{cat.label}</span>
              <span className="text-[10px] font-mono text-[#64748B] tabular-nums">{count}</span>
              <button
                type="button"
                onClick={() => {
                  setEditingId(cat.id);
                  setEditLabel(cat.label);
                }}
                className="w-6 h-6 rounded-full bg-white border border-[#E2E8F0] text-[#475569] flex items-center justify-center"
                aria-label="Renommer"
              >
                <Pencil className="w-2.5 h-2.5" />
              </button>
              {confirmDeleteId === cat.id ? (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteCategory(cat);
                      setConfirmDeleteId(null);
                    }}
                    className="h-6 px-2 rounded-full bg-[#DC2626] text-white text-[10px] font-semibold"
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="w-6 h-6 rounded-full bg-white border border-[#CBD5E1] text-[#64748B] flex items-center justify-center"
                    aria-label="Annuler"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={categories.length <= 1}
                  onClick={() => setConfirmDeleteId(cat.id)}
                  className="w-6 h-6 rounded-full bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#DC2626] flex items-center justify-center disabled:opacity-40"
                  aria-label="Supprimer"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
