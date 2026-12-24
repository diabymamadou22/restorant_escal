import type {
  CurrencyCode,
  DeliveryChannel,
  DiningTable,
  LoyaltyCustomer,
  MenuCategory,
  MenuItem,
  OrderSource,
  OrderStatus,
  PaidMethod,
  PaymentMethod,
  RestaurantSettings,
  Reward,
  StaffRole,
} from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'diabymamadou3344@gmail.com';

export const HERO_IMAGE = '/src/assets/images/hero_bistro_dining_1798113837097.jpg';
export const HERO_IMAGE_DAY = '/src/assets/images/hero_bistro_dining_1798113837097.jpg';

export const MENU_CATEGORIES: MenuCategory[] = [
  'Plats',
  'Burgers',
  'Pizzas',
  'Bowls',
  'Desserts',
  'Boissons',
];

export const DISH_IMAGE_PRESETS: Array<{ label: string; url: string; category: MenuCategory }> = [
  { label: 'Burger', url: '/src/assets/images/dish_burger_artisan_1798113838622.jpg', category: 'Burgers' },
  { label: 'Pâtes truffes', url: '/src/assets/images/dish_pasta_truffle_1798113838201.jpg', category: 'Plats' },
  { label: 'Pizza feu', url: '/src/assets/images/dish_woodfire_pizza_1798113839837.jpg', category: 'Pizzas' },
  { label: 'Bowl saumon', url: '/src/assets/images/dish_salmon_bowl_1798113837086.jpg', category: 'Bowls' },
  { label: 'Tiramisu', url: '/src/assets/images/dish_tiramisu_dessert_1798113839431.jpg', category: 'Desserts' },
  { label: 'Mocktail', url: '/src/assets/images/dish_citrus_mocktail_1798114500150.jpg', category: 'Boissons' },
  { label: 'Espresso', url: '/src/assets/images/dish_espresso_artisan_1798114500273.jpg', category: 'Boissons' },
];

export const ROLE_LABELS: Record<StaffRole, string> = {
  admin: 'Administrateur',
  manager: 'Gérant',
  waiter: 'Caissier / Serveur',
  kitchen: 'Cuisine',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Nouvelle',
  preparing: 'En préparation',
  ready: 'À livrer',
  served: 'Livrée',
  paid: 'Livrée & Payée',
  cancelled: 'Annulée',
};

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  table: 'QR Table',
  kiosk: 'Commande Mobile',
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

export const PAID_METHODS: PaidMethod[] = ['cash'];

export const DEFAULT_SETTINGS: Omit<RestaurantSettings, 'updatedAt'> = {
  restaurantName: 'Mon Restaurant',
  address: '',
  taxRate: 0,
  currency: 'XOF',
  wifiName: '',
  soundAlerts: true,
  pushAlerts: true,
};

export function formatMoney(amount: number, currency: CurrencyCode = 'XOF'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'XOF') {
    const formatted = new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Math.round(safe));
    return `${formatted} FCFA`;
  }
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${safe.toFixed(2)} ${currency}`;
  }
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export function computeTier(points: number): 'Bronze' | 'Argent' | 'Or' {
  if (points >= 500) return 'Or';
  if (points >= 200) return 'Argent';
  return 'Bronze';
}

export const STARTER_MENU_ITEMS: Omit<MenuItem, 'id' | 'updatedAt'>[] = [
  {
    name: 'Burger Brioché Maison',
    category: 'Burgers',
    price: 16.5,
    description: 'Steak maturé, cheddar affiné, oignons confits, frites aux herbes.',
    imageUrl: '/src/assets/images/dish_burger_artisan_1798113838622.jpg',
    stock: 28,
    lowStockThreshold: 6,
    unit: 'portions',
    prepMinutes: 12,
    available: true,
  },
  {
    name: 'Tagliatelles aux Truffes',
    category: 'Plats',
    price: 19.0,
    description: 'Pâtes fraîches, champignons sauvages, crème truffée, parmesan 24 mois.',
    imageUrl: '/src/assets/images/dish_pasta_truffle_1798113838201.jpg',
    stock: 18,
    lowStockThreshold: 5,
    unit: 'portions',
    prepMinutes: 14,
    available: true,
  },
  {
    name: 'Pizza Margherita au Feu',
    category: 'Pizzas',
    price: 14.5,
    description: 'Tomates San Marzano, mozzarella di bufala, basilic frais, pâte levée 48h.',
    imageUrl: '/src/assets/images/dish_woodfire_pizza_1798113839837.jpg',
    stock: 22,
    lowStockThreshold: 6,
    unit: 'pièces',
    prepMinutes: 10,
    available: true,
  },
  {
    name: 'Bowl Saumon Sésame',
    category: 'Bowls',
    price: 17.5,
    description: 'Saumon mi-cuit, avocat, edamame, riz jasmin, radis marinés, glaçage sésame.',
    imageUrl: '/src/assets/images/dish_salmon_bowl_1798113837086.jpg',
    stock: 16,
    lowStockThreshold: 5,
    unit: 'bowls',
    prepMinutes: 9,
    available: true,
  },
  {
    name: 'Tiramisu du Bistro',
    category: 'Desserts',
    price: 7.5,
    description: 'Mascarpone onctueux, biscuits imbibés à l’espresso, cacao amer.',
    imageUrl: '/src/assets/images/dish_tiramisu_dessert_1798113839431.jpg',
    stock: 14,
    lowStockThreshold: 4,
    unit: 'parts',
    prepMinutes: 3,
    available: true,
  },
  {
    name: 'Mocktail Orange Sanguine',
    category: 'Boissons',
    price: 6.5,
    description: 'Orange sanguine pétillante, romarin frais, zeste d’agrume et glace claire.',
    imageUrl: '/src/assets/images/dish_citrus_mocktail_1798114500150.jpg',
    stock: 42,
    lowStockThreshold: 10,
    unit: 'verres',
    prepMinutes: 2,
    available: true,
  },
  {
    name: 'Espresso Signature',
    category: 'Boissons',
    price: 3.2,
    description: 'Assemblage arabica torréfié maison, servi avec biscuit caramélisé.',
    imageUrl: '/src/assets/images/dish_espresso_artisan_1798114500273.jpg',
    stock: 80,
    lowStockThreshold: 15,
    unit: 'tasses',
    prepMinutes: 1,
    available: true,
  },
];

export const STARTER_TABLES: Omit<DiningTable, 'id' | 'updatedAt'>[] = [
  { number: 1, name: 'Table 1', zone: 'Salle', seats: 2, status: 'free' },
  { number: 2, name: 'Table 2', zone: 'Salle', seats: 4, status: 'free' },
  { number: 3, name: 'Table 3', zone: 'Salle', seats: 4, status: 'free' },
  { number: 4, name: 'Table 4', zone: 'Salle', seats: 6, status: 'free' },
  { number: 5, name: 'Terrasse 1', zone: 'Terrasse', seats: 2, status: 'free' },
  { number: 6, name: 'Terrasse 2', zone: 'Terrasse', seats: 4, status: 'free' },
  { number: 7, name: 'Comptoir A', zone: 'Comptoir', seats: 2, status: 'free' },
  { number: 8, name: 'Comptoir B', zone: 'Comptoir', seats: 2, status: 'free' },
];

export const STARTER_REWARDS: Omit<Reward, 'id' | 'updatedAt'>[] = [
  {
    title: 'Café ou boisson offerte',
    description: 'Une boisson chaude ou citronnade maison au choix.',
    pointsCost: 80,
    discountAmount: 4.5,
    active: true,
  },
  {
    title: 'Dessert du bistro offert',
    description: 'Tiramisu maison offert sur votre addition.',
    pointsCost: 150,
    discountAmount: 7.5,
    active: true,
  },
  {
    title: 'Remise fidélité 15 €',
    description: 'Valable sur place, à la borne ou à emporter.',
    pointsCost: 300,
    discountAmount: 15,
    active: true,
  },
];

export const STARTER_DELIVERY_CHANNELS: Omit<DeliveryChannel, 'id' | 'updatedAt'>[] = [
  { name: 'Uber Eats', enabled: true, autoAccept: true, commissionPercent: 28, ordersCount: 0, revenue: 0 },
  { name: 'Deliveroo', enabled: true, autoAccept: false, commissionPercent: 26, ordersCount: 0, revenue: 0 },
  { name: 'Just Eat', enabled: false, autoAccept: false, commissionPercent: 20, ordersCount: 0, revenue: 0 },
];

export const STARTER_LOYALTY_CUSTOMERS: Omit<LoyaltyCustomer, 'id' | 'createdAt' | 'updatedAt'>[] = [
  { displayName: 'Aminata Diallo', memberCode: 'TF-1042', points: 240, visits: 9, tier: 'Argent' },
  { displayName: 'Lucas Martin', memberCode: 'TF-1088', points: 520, visits: 19, tier: 'Or' },
];
