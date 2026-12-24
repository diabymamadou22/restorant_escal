export type StaffRole = 'admin' | 'manager' | 'waiter' | 'kitchen';

export type BaseMenuCategory = 'Plats' | 'Burgers' | 'Pizzas' | 'Bowls' | 'Desserts' | 'Boissons';

export type MenuCategory = string;

export type TableZone = 'Salle' | 'Terrasse' | 'Comptoir';

export type TableStatus = 'free' | 'occupied' | 'bill';

export type OrderSource = 'table' | 'kiosk' | 'ubereats' | 'deliveroo' | 'justeat';

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'served' | 'paid' | 'cancelled';

export type PaymentMethod = 'unpaid' | 'card' | 'contactless' | 'cash' | 'online';

export type PaidMethod = 'card' | 'contactless' | 'cash' | 'online';

export type LoyaltyTier = 'Bronze' | 'Argent' | 'Or';

export type CurrencyCode = 'EUR' | 'USD' | 'CHF' | 'XOF';

export interface StaffMember {
  id: string;
  displayName: string;
  role: StaffRole;
  station?: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  price: number;
  description?: string;
  imageUrl?: string;
  stock: number;
  lowStockThreshold: number;
  unit?: string;
  prepMinutes?: number;
  available: boolean;
  updatedAt?: unknown;
}

export interface DiningTable {
  id: string;
  number: number;
  name: string;
  zone: TableZone;
  seats: number;
  status: TableStatus;
  currentOrderId?: string;
  updatedAt?: unknown;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  source: OrderSource;
  tableId?: string;
  tableName?: string;
  deliveryPlace?: string;
  customerName?: string;
  customerId?: string;
  status: OrderStatus;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  orderId: string;
  source: OrderSource;
  tableName?: string;
  subtotal: number;
  taxAmount: number;
  discount: number;
  total: number;
  paymentMethod: PaidMethod;
  issuedBy: string;
  issuedAt?: unknown;
}

export interface LoyaltyCustomer {
  id: string;
  displayName: string;
  memberCode: string;
  points: number;
  visits: number;
  tier: LoyaltyTier;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Reward {
  id: string;
  title: string;
  description?: string;
  pointsCost: number;
  discountAmount: number;
  active: boolean;
  updatedAt?: unknown;
}

export interface DeliveryChannel {
  id: string;
  name: string;
  enabled: boolean;
  autoAccept: boolean;
  commissionPercent: number;
  ordersCount: number;
  revenue: number;
  updatedAt?: unknown;
}

export interface InventoryLog {
  id: string;
  itemId: string;
  itemName: string;
  delta: number;
  newStock: number;
  reason: string;
  updatedBy: string;
  createdAt?: unknown;
}

export interface RestaurantSettings {
  restaurantName: string;
  address?: string;
  taxRate: number;
  currency: CurrencyCode;
  wifiName?: string;
  soundAlerts: boolean;
  pushAlerts: boolean;
  updatedAt?: unknown;
}

export type AccessRole = 'admin' | 'cashier';

export type AppView = 'menu' | 'cashier' | 'admin';

export type AdminTab = 'orders' | 'places' | 'inventory' | 'settings';
