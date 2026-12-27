import type { BaseMenuCategory, MenuItem } from '../types';
import { tenantStorageKey } from './tenant';

export interface CategoryItem {
  id: string;
  label: string;
  baseCategory: BaseMenuCategory;
}

const CATEGORIES_STORAGE_KEY = 'tf_custom_categories_v1';

const BASE_MENU_CATEGORIES: BaseMenuCategory[] = [
  'Plats',
  'Burgers',
  'Pizzas',
  'Bowls',
  'Desserts',
  'Boissons',
];

export const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 'cat_plats', label: 'Plats', baseCategory: 'Plats' },
  { id: 'cat_grillades', label: 'Grillades', baseCategory: 'Plats' },
  { id: 'cat_boissons', label: 'Boissons', baseCategory: 'Boissons' },
  { id: 'cat_desserts', label: 'Desserts', baseCategory: 'Desserts' },
];

export const QUICK_MALI_CATEGORY_SUGGESTIONS: Array<{ label: string; baseCategory: BaseMenuCategory }> = [
  { label: 'Plats maliens', baseCategory: 'Plats' },
  { label: 'Grillades', baseCategory: 'Plats' },
  { label: 'Poissons', baseCategory: 'Plats' },
  { label: 'Accompagnements', baseCategory: 'Bowls' },
  { label: 'Sandwichs / Burgers', baseCategory: 'Burgers' },
  { label: 'Pizzas', baseCategory: 'Pizzas' },
  { label: 'Jus naturels', baseCategory: 'Boissons' },
  { label: 'Thé & Café', baseCategory: 'Boissons' },
  { label: 'Desserts', baseCategory: 'Desserts' },
  { label: 'Petit-déjeuner', baseCategory: 'Plats' },
];

function isBaseMenuCategory(value: string): value is BaseMenuCategory {
  return (BASE_MENU_CATEGORIES as string[]).includes(value);
}

export function slugifyCategoryId(label: string): string {
  const slug = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `cat_${slug || Date.now()}`;
}

export function loadCategories(tenantId?: string | null): CategoryItem[] {
  try {
    if (typeof window === 'undefined') return DEFAULT_CATEGORIES;
    const raw = window.localStorage.getItem(tenantStorageKey(CATEGORIES_STORAGE_KEY, tenantId));
    if (!raw) return DEFAULT_CATEGORIES;
    const parsed = JSON.parse(raw) as CategoryItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_CATEGORIES;
    return parsed
      .filter((c) => c && typeof c.label === 'string' && c.label.trim().length > 0)
      .map((c) => ({
        id: c.id || slugifyCategoryId(c.label),
        label: c.label.trim().slice(0, 40),
        baseCategory: isBaseMenuCategory(c.baseCategory) ? c.baseCategory : 'Plats',
      }));
  } catch {
    return DEFAULT_CATEGORIES;
  }
}

export function saveCategories(categories: CategoryItem[], tenantId?: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      tenantStorageKey(CATEGORIES_STORAGE_KEY, tenantId),
      JSON.stringify(categories)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getBaseCategoryForLabel(label: string, categories: CategoryItem[]): BaseMenuCategory {
  if (isBaseMenuCategory(label)) return label;
  const match = categories.find((c) => c.label.toLowerCase() === label.trim().toLowerCase());
  return match ? match.baseCategory : 'Plats';
}

export function mergeCategoriesFromMenuItems(
  baseCategories: CategoryItem[],
  menuItems: Array<Pick<MenuItem, 'category'>>
): CategoryItem[] {
  const seen = new Set(baseCategories.map((c) => c.label.trim().toLowerCase()));
  const extras: CategoryItem[] = [];
  menuItems.forEach((item) => {
    const label = (item.category || '').trim().slice(0, 40);
    if (!label) return;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      extras.push({
        id: slugifyCategoryId(label),
        label,
        baseCategory: isBaseMenuCategory(label) ? label : 'Plats',
      });
    }
  });
  return extras.length > 0 ? [...baseCategories, ...extras] : baseCategories;
}
