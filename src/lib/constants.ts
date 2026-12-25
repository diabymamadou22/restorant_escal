import type {
  CurrencyCode,
  MenuCategory,
  OrderSource,
  PaymentMethod,
  RestaurantSettings,
} from '../types';

import dishBurgerImg from '../assets/images/dish_burger_artisan_1798113838622.jpg';
import dishPastaImg from '../assets/images/dish_pasta_truffle_1798113838201.jpg';
import dishPizzaImg from '../assets/images/dish_woodfire_pizza_1798113839837.jpg';
import dishSalmonImg from '../assets/images/dish_salmon_bowl_1798113837086.jpg';
import dishTiramisuImg from '../assets/images/dish_tiramisu_dessert_1798113839431.jpg';
import dishMocktailImg from '../assets/images/dish_citrus_mocktail_1798114500150.jpg';
import dishEspressoImg from '../assets/images/dish_espresso_artisan_1798114500273.jpg';

export const DEFAULT_PUBLIC_APP_URL = 'https://restorant-escal.vercel.app';

const LEGACY_PRESET_URL_MAP: Record<string, string> = {
  '/src/assets/images/dish_burger_artisan_1798113838622.jpg': dishBurgerImg,
  '/src/assets/images/dish_pasta_truffle_1798113838201.jpg': dishPastaImg,
  '/src/assets/images/dish_woodfire_pizza_1798113839837.jpg': dishPizzaImg,
  '/src/assets/images/dish_salmon_bowl_1798113837086.jpg': dishSalmonImg,
  '/src/assets/images/dish_tiramisu_dessert_1798113839431.jpg': dishTiramisuImg,
  '/src/assets/images/dish_citrus_mocktail_1798114500150.jpg': dishMocktailImg,
  '/src/assets/images/dish_espresso_artisan_1798114500273.jpg': dishEspressoImg,
};

export function resolveLegacyDishImageUrl(url: string): string {
  return LEGACY_PRESET_URL_MAP[url] || url;
}

export const DISH_IMAGE_PRESETS: Array<{ label: string; url: string; category: MenuCategory }> = [
  { label: 'Burger', url: dishBurgerImg, category: 'Burgers' },
  { label: 'Pâtes truffes', url: dishPastaImg, category: 'Plats' },
  { label: 'Pizza feu', url: dishPizzaImg, category: 'Pizzas' },
  { label: 'Bowl saumon', url: dishSalmonImg, category: 'Bowls' },
  { label: 'Tiramisu', url: dishTiramisuImg, category: 'Desserts' },
  { label: 'Mocktail', url: dishMocktailImg, category: 'Boissons' },
  { label: 'Espresso', url: dishEspressoImg, category: 'Boissons' },
];

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  table: 'QR Table',
  kiosk: 'Comptoir',
  ubereats: 'Livraison 1',
  deliveroo: 'Livraison 2',
  justeat: 'Livraison 3',
};

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  unpaid: 'Espèces',
  cash: 'Espèces',
  online: 'Espèces',
  contactless: 'Espèces',
  card: 'Espèces',
};

export const DEFAULT_SETTINGS: Omit<RestaurantSettings, 'updatedAt'> = {
  restaurantName: 'Mon Restaurant',
  address: '',
  taxRate: 0,
  currency: 'XOF',
  wifiName: '',
  soundAlerts: true,
  pushAlerts: true,
};

export function formatNumberSpacing(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  const sign = rounded < 0 ? '-' : '';
  const grouped = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${sign}${grouped}`;
}

export function formatPriceInput(raw: string, allowDecimals = false): string {
  const cleaned = raw.replace(/\s+/g, '').replace(/\u00A0/g, '').replace(',', '.');
  if (!cleaned) return '';
  if (!allowDecimals) {
    const digits = cleaned.replace(/\D/g, '');
    if (!digits) return '';
    return digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
  const parts = cleaned.replace(/[^\d.]/g, '').split('.');
  const intPart = (parts[0] || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  if (parts.length > 1) {
    return `${intPart || '0'}.${parts.slice(1).join('').slice(0, 2)}`;
  }
  return intPart;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'XOF'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'XOF') {
    return `${formatNumberSpacing(safe)}\u00A0CFA`;
  }
  try {
    const formatted = new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      useGrouping: true,
    }).format(safe);
    return formatted.replace(/[\u202F\u00A0 ]/g, '\u00A0');
  } catch {
    const [intPart, decPart] = safe.toFixed(2).split('.');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return `${grouped},${decPart}\u00A0${currency}`;
  }
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
