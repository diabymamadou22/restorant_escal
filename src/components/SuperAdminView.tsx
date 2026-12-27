import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import type { CurrencyCode, RestaurantRecord } from '../types';
import { commitOfflineSafe, db, toDateOrNull } from '../lib/firebase';
import { DEFAULT_CATEGORIES } from '../lib/categories';
import {
  constantTimeEqual,
  DEFAULT_CASHIER_PIN,
  hashPasscode,
  PASSCODE_LENGTH,
} from '../lib/passcodes';
import {
  buildRestaurantUrl,
  isValidRestaurantSlug,
  slugifyRestaurantName,
} from '../lib/tenant';
import { DEFAULT_PUBLIC_APP_URL } from '../lib/constants';

interface SuperAdminViewProps {
  onBack: () => void;
  onOpenRestaurant: (slug: string | null) => void;
}

type RestaurantFilter = 'all' | 'active' | 'suspended' | 'billing' | 'archived';

type BillingCode = 'none' | 'ok' | 'soon' | 'overdue';

interface BillingStatus {
  code: BillingCode;
  daysDiff: number | null;
  label: string;
}

interface TenantDailyStats {
  ordersToday: number;
  salesToday: number;
  currency: CurrencyCode;
  error?: boolean;
}

function getPlatformBaseOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_PUBLIC_APP_URL;
  return window.location.origin;
}

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  XOF: 'CFA (XOF)',
  EUR: 'Euro (EUR)',
  USD: 'Dollar (USD)',
  CHF: 'CHF',
};

const CURRENCY_SHORT: Record<CurrencyCode, string> = {
  XOF: 'CFA',
  EUR: '€',
  USD: '$',
  CHF: 'CHF',
};

function formatAmount(amount: number, currency: CurrencyCode): string {
  const rounded = currency === 'XOF' ? Math.round(amount) : Math.round(amount * 100) / 100;
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: currency === 'XOF' ? 0 : 2,
  }).format(rounded);
  return `${formatted} ${CURRENCY_SHORT[currency]}`;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDateLocal(iso?: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function formatDateFr(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function addOneMonthIso(baseIso?: string): string {
  const base = parseIsoDateLocal(baseIso) || new Date();
  const y = base.getFullYear();
  const m = base.getMonth();
  const d = base.getDate();
  const nextMonthStart = new Date(y, m + 1, 1);
  const maxDay = new Date(nextMonthStart.getFullYear(), nextMonthStart.getMonth() + 1, 0).getDate();
  const target = new Date(nextMonthStart.getFullYear(), nextMonthStart.getMonth(), Math.min(d, maxDay));
  return toLocalDateKey(target);
}

function getBillingStatus(r: RestaurantRecord): BillingStatus {
  const due = parseIsoDateLocal(r.nextBillingDate);
  if (!due) return { code: 'none', daysDiff: null, label: '' };
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysDiff = Math.round((due.getTime() - todayMidnight.getTime()) / 86400000);
  if (daysDiff < 0) {
    return { code: 'overdue', daysDiff, label: `En retard (${Math.abs(daysDiff)}j)` };
  }
  if (daysDiff <= 5) {
    return {
      code: 'soon',
      daysDiff,
      label: daysDiff === 0 ? "Échéance aujourd'hui" : `Échéance dans ${daysDiff}j`,
    };
  }
  return { code: 'ok', daysDiff, label: 'À jour' };
}

function normalizePhoneForWhatsApp(raw?: string): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 8) digits = `223${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

function buildWhatsAppUrl(phoneDigits: string, message: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}

const STARTER_MENU_ITEMS = [
  {
    id: 'sample_poulet_yassa',
    name: 'Poulet Yassa',
    category: 'Plats',
    priceXof: 2500,
    priceOther: 12,
    description: 'Poulet mariné au citron et oignons caramélisés, servi avec riz.',
    stock: 20,
    lowStockThreshold: 5,
    unit: 'portion',
    prepMinutes: 20,
  },
  {
    id: 'sample_thieboudienne',
    name: 'Thieboudienne',
    category: 'Plats',
    priceXof: 3000,
    priceOther: 14,
    description: 'Riz au poisson et légumes mijotés façon maison.',
    stock: 15,
    lowStockThreshold: 4,
    unit: 'portion',
    prepMinutes: 25,
  },
  {
    id: 'sample_brochettes_boeuf',
    name: 'Brochettes de bœuf',
    category: 'Plats',
    priceXof: 3500,
    priceOther: 16,
    description: 'Brochettes grillées tendres avec accompagnement.',
    stock: 25,
    lowStockThreshold: 6,
    unit: 'portion',
    prepMinutes: 15,
  },
  {
    id: 'sample_jus_bissap',
    name: 'Jus de bissap',
    category: 'Boissons',
    priceXof: 1000,
    priceOther: 4,
    description: 'Boisson fraîche maison à la fleur d’hibiscus.',
    stock: 40,
    lowStockThreshold: 10,
    unit: 'verre',
    prepMinutes: 2,
  },
];

const STARTER_TABLES = [
  { id: 'sample_table_1', number: 1, name: 'Table 1', zone: 'Salle', seats: 4 },
  { id: 'sample_table_2', number: 2, name: 'Table 2', zone: 'Terrasse', seats: 4 },
];

async function deleteCollectionInChunks(
  slug: string,
  subName: string,
  filterConstraint: QueryConstraint
): Promise<void> {
  const colRef = collection(db, 'restaurants', slug, subName);
  for (let i = 0; i < 20; i += 1) {
    const snap = await getDocs(query(colRef, filterConstraint, limit(200)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < 200) break;
  }
}

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  onBack,
  onOpenRestaurant,
}) => {
  const [configLoaded, setConfigLoaded] = useState(false);
  const [superHash, setSuperHash] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configRetryTick, setConfigRetryTick] = useState(0);

  // First-run setup form
  const [setupPin, setSetupPin] = useState('');
  const [setupPinConfirm, setSetupPinConfirm] = useState('');
  const [setupSaving, setSetupSaving] = useState(false);

  // Login PIN
  const [loginPin, setLoginPin] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);

  // Restaurants registry
  const [restaurants, setRestaurants] = useState<RestaurantRecord[]>([]);
  const [restaurantsLoaded, setRestaurantsLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RestaurantFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Global stats (one-time bounded reads)
  const [statsBySlug, setStatsBySlug] = useState<Record<string, TenantDailyStats>>({});
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsUpdatedAt, setStatsUpdatedAt] = useState<string | null>(null);
  const hasLoadedInitialStatsRef = useRef(false);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [formCurrency, setFormCurrency] = useState<CurrencyCode>('XOF');
  const [formAddress, setFormAddress] = useState('');
  const [formWifi, setFormWifi] = useState('');
  const [formOwnerPhone, setFormOwnerPhone] = useState('');
  const [formMonthlyFee, setFormMonthlyFee] = useState('');
  const [formNextBillingDate, setFormNextBillingDate] = useState('');
  const [formAdminPin, setFormAdminPin] = useState('');
  const [seedSamples, setSeedSamples] = useState(true);
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Change Super Admin PIN
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newSuperPin, setNewSuperPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  // Action states
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const baseOrigin = useMemo(() => getPlatformBaseOrigin(), []);

  useEffect(() => {
    let active = true;
    setConfigLoaded(false);
    setConfigError(null);
    getDoc(doc(db, 'platformConfig', 'main'))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const hash = snap.data()?.superAdminPinHash;
          setSuperHash(typeof hash === 'string' ? hash.toLowerCase() : null);
        } else {
          setSuperHash(null);
        }
        setConfigLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setConfigError('Impossible de vérifier la configuration plateforme. Vérifiez votre connexion.');
        setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [configRetryTick]);

  useEffect(() => {
    if (!unlocked) {
      setRestaurants([]);
      setRestaurantsLoaded(false);
      setStatsBySlug({});
      setStatsUpdatedAt(null);
      hasLoadedInitialStatsRef.current = false;
      return;
    }
    const q = query(
      collection(db, 'restaurants'),
      where('active', 'in', [true, false]),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RestaurantRecord, 'id'>),
        }));
        list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        setRestaurants(list);
        setRestaurantsLoaded(true);
      },
      (err) => {
        console.warn('SuperAdmin restaurants listener error:', err.message);
        setNotice({ type: 'err', text: 'Synchronisation des restaurants interrompue.' });
        setRestaurantsLoaded(true);
      }
    );
    return () => unsub();
  }, [unlocked]);

  const refreshStats = useCallback(async (targetList: RestaurantRecord[]) => {
    const targets = targetList.filter((r) => !r.archived);
    if (targets.length === 0) {
      setStatsBySlug({});
      setStatsUpdatedAt(
        new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      );
      return;
    }
    setStatsLoading(true);
    const todayKey = toLocalDateKey(new Date());
    const nextStats: Record<string, TenantDailyStats> = {};

    try {
      await Promise.all(
        targets.map(async (r) => {
          try {
            const [ordersSnap, invoicesSnap] = await Promise.all([
              getDocs(
                query(
                  collection(db, 'restaurants', r.slug, 'orders'),
                  where('status', 'in', ['new', 'preparing', 'ready', 'served', 'paid']),
                  limit(500)
                )
              ),
              getDocs(
                query(
                  collection(db, 'restaurants', r.slug, 'invoices'),
                  where('total', '>=', 0),
                  limit(500)
                )
              ),
            ]);

            let ordersToday = 0;
            ordersSnap.docs.forEach((d) => {
              const data = d.data();
              const dt = toDateOrNull(data.createdAt);
              if (dt && toLocalDateKey(dt) === todayKey) {
                ordersToday += 1;
              }
            });

            let salesToday = 0;
            invoicesSnap.docs.forEach((d) => {
              const data = d.data();
              const dt = toDateOrNull(data.issuedAt);
              if (dt && toLocalDateKey(dt) === todayKey) {
                const total = Number(data.total);
                if (Number.isFinite(total)) salesToday += total;
              }
            });

            nextStats[r.slug] = {
              ordersToday,
              salesToday,
              currency: r.currency || 'XOF',
            };
          } catch {
            nextStats[r.slug] = {
              ordersToday: 0,
              salesToday: 0,
              currency: r.currency || 'XOF',
              error: true,
            };
          }
        })
      );
      setStatsBySlug(nextStats);
      setStatsUpdatedAt(
        new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      );
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!unlocked || !restaurantsLoaded || hasLoadedInitialStatsRef.current) return;
    hasLoadedInitialStatsRef.current = true;
    void refreshStats(restaurants);
  }, [unlocked, restaurantsLoaded, restaurants, refreshStats]);

  const handleFirstSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(setupPin)) {
      setLoginError('Le code Super Admin doit contenir exactement 5 chiffres.');
      return;
    }
    if (setupPin !== setupPinConfirm) {
      setLoginError('Les deux codes ne correspondent pas.');
      return;
    }
    setSetupSaving(true);
    setLoginError(null);
    try {
      const digest = hashPasscode(setupPin);
      await commitOfflineSafe(
        setDoc(doc(db, 'platformConfig', 'main'), {
          superAdminPinHash: digest,
          updatedAt: serverTimestamp(),
        })
      );
      setSuperHash(digest);
      setUnlocked(true);
      setSetupPin('');
      setSetupPinConfirm('');
      setNotice({ type: 'ok', text: 'Code Super Admin enregistré.' });
    } catch {
      setLoginError("Impossible d'enregistrer le code Super Admin.");
    } finally {
      setSetupSaving(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(loginPin)) {
      setLoginError('Entrez un code à 5 chiffres.');
      return;
    }
    if (!superHash) {
      setLoginError('Configuration introuvable.');
      return;
    }
    const digest = hashPasscode(loginPin);
    if (constantTimeEqual(digest, superHash)) {
      setLoginError(null);
      setLoginPin('');
      setUnlocked(true);
    } else {
      setLoginError('Code Super Admin incorrect.');
      setLoginPin('');
    }
  };

  const handleChangeSuperPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{5}$/.test(newSuperPin)) {
      setNotice({ type: 'err', text: '5 chiffres requis.' });
      return;
    }
    setPinSaving(true);
    try {
      const digest = hashPasscode(newSuperPin);
      await commitOfflineSafe(
        setDoc(doc(db, 'platformConfig', 'main'), {
          superAdminPinHash: digest,
          updatedAt: serverTimestamp(),
        })
      );
      setSuperHash(digest);
      setNewSuperPin('');
      setPinModalOpen(false);
      setNotice({ type: 'ok', text: 'Code Super Admin mis à jour.' });
    } catch {
      setNotice({ type: 'err', text: 'Erreur lors de la mise à jour du code.' });
    } finally {
      setPinSaving(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormSlug('');
    setSlugTouched(false);
    setFormCurrency('XOF');
    setFormAddress('');
    setFormWifi('');
    setFormOwnerPhone('');
    setFormMonthlyFee('');
    setFormNextBillingDate(addOneMonthIso());
    setFormAdminPin('');
    setSeedSamples(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (r: RestaurantRecord) => {
    setEditing(r);
    setFormName(r.name);
    setFormSlug(r.slug);
    setSlugTouched(true);
    setFormCurrency(r.currency || 'XOF');
    setFormAddress(r.address || '');
    setFormWifi(r.wifiName || '');
    setFormOwnerPhone(r.ownerPhone || '');
    setFormMonthlyFee(
      typeof r.monthlyFee === 'number' && r.monthlyFee > 0 ? String(r.monthlyFee) : ''
    );
    setFormNextBillingDate(r.nextBillingDate || '');
    setFormAdminPin('');
    setSeedSamples(false);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim().slice(0, 80);
    if (!cleanName) {
      setFormError('Nom du restaurant requis.');
      return;
    }
    const cleanSlug = (editing ? editing.slug : formSlug).trim().toLowerCase();
    if (!isValidRestaurantSlug(cleanSlug)) {
      setFormError(
        'Identifiant invalide (2 à 40 caractères : lettres minuscules, chiffres et tirets uniquement).'
      );
      return;
    }
    if (!editing && restaurants.some((r) => r.id === cleanSlug)) {
      setFormError('Cet identifiant est déjà utilisé par un autre restaurant.');
      return;
    }
    const cleanPin = formAdminPin.trim();
    if (!editing && !/^\d{5}$/.test(cleanPin)) {
      setFormError('Choisissez un code Admin initial à 5 chiffres pour ce restaurant.');
      return;
    }
    if (editing && cleanPin && !/^\d{5}$/.test(cleanPin)) {
      setFormError('Le nouveau code Admin doit contenir exactement 5 chiffres.');
      return;
    }

    const cleanPhone = formOwnerPhone.trim().slice(0, 30);
    const feeRaw = formMonthlyFee.trim().replace(',', '.');
    let cleanFee = 0;
    if (feeRaw) {
      const parsed = Number(feeRaw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000000) {
        setFormError('Montant mensuel invalide.');
        return;
      }
      cleanFee = Math.round(parsed * 100) / 100;
    }
    const cleanNextBilling = formNextBillingDate.trim();
    if (cleanNextBilling && !parseIsoDateLocal(cleanNextBilling)) {
      setFormError("Date d'échéance invalide.");
      return;
    }

    setFormSaving(true);
    setFormError(null);
    try {
      const cleanAddr = formAddress.trim().slice(0, 160);
      const cleanWifi = formWifi.trim().slice(0, 60);

      if (!editing) {
        const batch = writeBatch(db);
        const restPayload: Record<string, unknown> = {
          name: cleanName,
          slug: cleanSlug,
          currency: formCurrency,
          active: true,
          archived: false,
          monthlyFee: cleanFee,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanAddr) restPayload.address = cleanAddr;
        if (cleanWifi) restPayload.wifiName = cleanWifi;
        if (cleanPhone) restPayload.ownerPhone = cleanPhone;
        if (cleanNextBilling) restPayload.nextBillingDate = cleanNextBilling;

        batch.set(doc(db, 'restaurants', cleanSlug), restPayload);
        batch.set(doc(db, 'restaurants', cleanSlug, 'settings', 'main'), {
          restaurantName: cleanName,
          address: cleanAddr,
          taxRate: 0,
          currency: formCurrency,
          wifiName: cleanWifi,
          soundAlerts: true,
          pushAlerts: true,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'restaurants', cleanSlug, 'settings', 'app_config'), {
          categoriesJson: JSON.stringify(DEFAULT_CATEGORIES),
          cashiersJson: '[]',
          adminPinHash: hashPasscode(cleanPin),
          cashierPinHash: hashPasscode(DEFAULT_CASHIER_PIN),
          updatedAt: serverTimestamp(),
        });
        await commitOfflineSafe(batch.commit());

        let seedWarning = false;
        if (seedSamples) {
          try {
            const seedBatch = writeBatch(db);
            STARTER_MENU_ITEMS.forEach((item) => {
              seedBatch.set(doc(db, 'restaurants', cleanSlug, 'menuItems', item.id), {
                name: item.name,
                category: item.category,
                price: formCurrency === 'XOF' ? item.priceXof : item.priceOther,
                description: item.description,
                stock: item.stock,
                lowStockThreshold: item.lowStockThreshold,
                unit: item.unit,
                prepMinutes: item.prepMinutes,
                available: true,
                updatedAt: serverTimestamp(),
              });
            });
            STARTER_TABLES.forEach((tbl) => {
              seedBatch.set(doc(db, 'restaurants', cleanSlug, 'diningTables', tbl.id), {
                number: tbl.number,
                name: tbl.name,
                zone: tbl.zone,
                seats: tbl.seats,
                status: 'free',
                updatedAt: serverTimestamp(),
              });
            });
            await commitOfflineSafe(seedBatch.commit());
          } catch (seedErr) {
            console.warn('Starter seed failed:', seedErr);
            seedWarning = true;
          }
        }

        setStatsBySlug((prev) => ({
          ...prev,
          [cleanSlug]: {
            ordersToday: 0,
            salesToday: 0,
            currency: formCurrency,
          },
        }));
        setModalOpen(false);
        setNotice({
          type: 'ok',
          text: seedSamples && !seedWarning
            ? `Restaurant « ${cleanName} » créé avec 4 plats et 2 tables d’exemple.`
            : seedWarning
              ? `Restaurant « ${cleanName} » créé (les exemples n’ont pas pu être ajoutés).`
              : `Restaurant « ${cleanName} » créé. Copiez ses liens ci-dessous.`,
        });
      } else {
        const batch = writeBatch(db);
        batch.update(doc(db, 'restaurants', editing.id), {
          name: cleanName,
          currency: formCurrency,
          address: cleanAddr,
          wifiName: cleanWifi,
          ownerPhone: cleanPhone,
          monthlyFee: cleanFee,
          nextBillingDate: cleanNextBilling,
          updatedAt: serverTimestamp(),
        });
        const mainSettingsRef = doc(db, 'restaurants', editing.id, 'settings', 'main');
        const mainSnap = await getDoc(mainSettingsRef);
        const prevMain = mainSnap.exists() ? mainSnap.data() : null;
        batch.set(
          mainSettingsRef,
          {
            restaurantName: cleanName,
            address: cleanAddr,
            taxRate: 0,
            currency: formCurrency,
            wifiName: cleanWifi,
            soundAlerts: typeof prevMain?.soundAlerts === 'boolean' ? prevMain.soundAlerts : true,
            pushAlerts: typeof prevMain?.pushAlerts === 'boolean' ? prevMain.pushAlerts : true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        if (cleanPin) {
          const cfgSnap = await getDoc(doc(db, 'restaurants', editing.id, 'settings', 'app_config'));
          const prevCfg = cfgSnap.exists() ? cfgSnap.data() : {};
          batch.set(doc(db, 'restaurants', editing.id, 'settings', 'app_config'), {
            categoriesJson:
              typeof prevCfg?.categoriesJson === 'string' && prevCfg.categoriesJson.length >= 2
                ? prevCfg.categoriesJson
                : JSON.stringify(DEFAULT_CATEGORIES),
            cashiersJson:
              typeof prevCfg?.cashiersJson === 'string' ? prevCfg.cashiersJson : '[]',
            adminPinHash: hashPasscode(cleanPin),
            cashierPinHash:
              typeof prevCfg?.cashierPinHash === 'string' && /^[a-f0-9]{64}$/i.test(prevCfg.cashierPinHash)
                ? prevCfg.cashierPinHash
                : hashPasscode(DEFAULT_CASHIER_PIN),
            updatedAt: serverTimestamp(),
          });
        }
        await commitOfflineSafe(batch.commit());
        setModalOpen(false);
        setNotice({
          type: 'ok',
          text: cleanPin
            ? `« ${cleanName} » mis à jour et code Admin réinitialisé.`
            : `« ${cleanName} » mis à jour.`,
        });
      }
    } catch (err) {
      console.error('SuperAdmin save error:', err);
      setFormError("Impossible d'enregistrer ce restaurant. Vérifiez votre connexion.");
    } finally {
      setFormSaving(false);
    }
  };

  const handleToggleActive = async (r: RestaurantRecord) => {
    if (r.archived) return;
    setTogglingId(r.id);
    try {
      await commitOfflineSafe(
        updateDoc(doc(db, 'restaurants', r.id), {
          active: !r.active,
          updatedAt: serverTimestamp(),
        })
      );
      setNotice({
        type: 'ok',
        text: !r.active
          ? `« ${r.name} » réactivé.`
          : `« ${r.name} » suspendu (accès et commandes bloqués).`,
      });
    } catch {
      setNotice({ type: 'err', text: 'Impossible de modifier le statut.' });
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleArchive = async (r: RestaurantRecord) => {
    setArchivingId(r.id);
    const nextArchived = !r.archived;
    try {
      await commitOfflineSafe(
        updateDoc(doc(db, 'restaurants', r.id), {
          archived: nextArchived,
          active: false,
          updatedAt: serverTimestamp(),
        })
      );
      setConfirmDeleteId(null);
      setNotice({
        type: 'ok',
        text: nextArchived
          ? `« ${r.name} » archivé et désactivé.`
          : `« ${r.name} » restauré (suspendu — réactivez-le si besoin).`,
      });
    } catch {
      setNotice({ type: 'err', text: "Impossible d'archiver ou restaurer ce restaurant." });
    } finally {
      setArchivingId(null);
    }
  };

  const handleDeleteRestaurant = async (r: RestaurantRecord) => {
    setDeletingId(r.id);
    try {
      await Promise.all([
        deleteCollectionInChunks(r.slug, 'menuItems', where('available', 'in', [true, false])),
        deleteCollectionInChunks(
          r.slug,
          'menuImages',
          where('mimeType', 'in', ['image/jpeg', 'image/webp', 'image/png'])
        ),
        deleteCollectionInChunks(
          r.slug,
          'diningTables',
          where('status', 'in', ['free', 'occupied', 'bill'])
        ),
        deleteCollectionInChunks(
          r.slug,
          'orders',
          where('status', 'in', ['new', 'preparing', 'ready', 'served', 'paid', 'cancelled'])
        ),
        deleteCollectionInChunks(r.slug, 'invoices', where('total', '>=', 0)),
        deleteCollectionInChunks(r.slug, 'expenses', where('amount', '>=', 0)),
      ]);

      const settingsBatch = writeBatch(db);
      settingsBatch.delete(doc(db, 'restaurants', r.slug, 'settings', 'main'));
      settingsBatch.delete(doc(db, 'restaurants', r.slug, 'settings', 'app_config'));
      await settingsBatch.commit();

      await deleteDoc(doc(db, 'restaurants', r.id));
      setStatsBySlug((prev) => {
        const copy = { ...prev };
        delete copy[r.slug];
        return copy;
      });
      setConfirmDeleteId(null);
      setNotice({
        type: 'ok',
        text: `« ${r.name} » et toutes ses données ont été supprimés définitivement.`,
      });
    } catch (err) {
      console.error('Delete restaurant error:', err);
      setNotice({
        type: 'err',
        text: 'Suppression incomplète. Vérifiez la connexion et réessayez.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const copyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setNotice({ type: 'err', text: 'Copie impossible sur cet appareil.' });
    }
  };

  // Counts and global metrics
  const counts = useMemo(() => {
    const nonArchived = restaurants.filter((r) => !r.archived);
    const active = nonArchived.filter((r) => r.active);
    const suspended = nonArchived.filter((r) => !r.active);
    const billingDue = nonArchived.filter((r) => {
      const code = getBillingStatus(r).code;
      return code === 'soon' || code === 'overdue';
    });
    const archived = restaurants.filter((r) => r.archived);
    return {
      all: nonArchived.length,
      active: active.length,
      suspended: suspended.length,
      billing: billingDue.length,
      archived: archived.length,
    };
  }, [restaurants]);

  const globalMetrics = useMemo(() => {
    const nonArchived = restaurants.filter((r) => !r.archived);
    const activeNonArchived = nonArchived.filter((r) => r.active);

    let ordersToday = 0;
    const salesByCurrency: Partial<Record<CurrencyCode, number>> = {};
    nonArchived.forEach((r) => {
      const st = statsBySlug[r.slug];
      if (!st || st.error) return;
      ordersToday += st.ordersToday;
      salesByCurrency[st.currency] = (salesByCurrency[st.currency] || 0) + st.salesToday;
    });

    const mrrByCurrency: Partial<Record<CurrencyCode, number>> = {};
    activeNonArchived.forEach((r) => {
      const fee = typeof r.monthlyFee === 'number' && r.monthlyFee > 0 ? r.monthlyFee : 0;
      if (fee > 0) {
        mrrByCurrency[r.currency] = (mrrByCurrency[r.currency] || 0) + fee;
      }
    });

    const pickPrimary = (map: Partial<Record<CurrencyCode, number>>) => {
      const entries = (Object.entries(map) as [CurrencyCode, number][]).filter(([, v]) => v > 0);
      if (entries.length === 0) return { main: formatAmount(0, 'XOF'), extra: '' };
      entries.sort((a, b) => (a[0] === 'XOF' ? -1 : b[0] === 'XOF' ? 1 : b[1] - a[1]));
      const [firstCode, firstVal] = entries[0];
      const extra =
        entries.length > 1
          ? entries
              .slice(1)
              .map(([c, v]) => `+ ${formatAmount(v, c)}`)
              .join(' · ')
          : '';
      return { main: formatAmount(firstVal, firstCode), extra };
    };

    return {
      ordersToday,
      salesDisplay: pickPrimary(salesByCurrency),
      mrrDisplay: pickPrimary(mrrByCurrency),
      billingDueCount: counts.billing,
    };
  }, [restaurants, statsBySlug, counts.billing]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return restaurants.filter((r) => {
      if (filter === 'archived') {
        if (!r.archived) return false;
      } else {
        if (r.archived) return false;
        if (filter === 'active' && !r.active) return false;
        if (filter === 'suspended' && r.active) return false;
        if (filter === 'billing') {
          const code = getBillingStatus(r).code;
          if (code !== 'soon' && code !== 'overdue') return false;
        }
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        (r.ownerPhone || '').toLowerCase().includes(q)
      );
    });
  }, [restaurants, search, filter]);

  if (!configLoaded) {
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex flex-col items-center justify-center gap-3 p-4">
        <Loader2 className="w-7 h-7 animate-spin text-[#059669]" />
        <p className="text-sm font-medium text-[#475569]">Chargement de l’espace Super Admin…</p>
      </div>
    );
  }

  if (!unlocked) {
    const needsSetup = !superHash;
    return (
      <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white border border-[#E2E8F0] rounded-2xl shadow-lg overflow-hidden">
          <div className="px-5 pt-5 pb-3 border-b border-[#F1F5F9] text-center space-y-1.5">
            <div className="w-11 h-11 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h1 className="font-display text-xl font-semibold text-[#1E293B]">
              Super Admin
            </h1>
            <p className="text-xs text-[#64748B]">
              {needsSetup
                ? 'Créez votre code secret à 5 chiffres pour gérer vos restaurants.'
                : 'Entrez votre code Super Admin à 5 chiffres.'}
            </p>
          </div>

          {configError ? (
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-3">
                {configError}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfigRetryTick((t) => t + 1)}
                  className="flex-1 h-10 rounded-full bg-[#059669] hover:bg-[#047857] text-xs font-semibold text-white"
                >
                  Réessayer
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  className="flex-1 h-10 rounded-full border border-[#CBD5E1] text-xs font-semibold text-[#475569]"
                >
                  Retour
                </button>
              </div>
            </div>
          ) : needsSetup ? (
            <form onSubmit={handleFirstSetup} className="p-5 space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Nouveau code (5 chiffres)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={PASSCODE_LENGTH}
                  value={setupPin}
                  onChange={(e) => setSetupPin(e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH))}
                  placeholder="•••••"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5E1] font-mono text-center text-lg tracking-[0.4em]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Confirmer le code
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={PASSCODE_LENGTH}
                  value={setupPinConfirm}
                  onChange={(e) =>
                    setSetupPinConfirm(e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH))
                  }
                  placeholder="•••••"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5E1] font-mono text-center text-lg tracking-[0.4em]"
                />
              </div>
              {loginError && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2">
                  {loginError}
                </p>
              )}
              <button
                type="submit"
                disabled={setupSaving}
                className="w-full h-11 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold disabled:opacity-60"
              >
                {setupSaving ? 'Création…' : 'Activer Super Admin'}
              </button>
              <button
                type="button"
                onClick={onBack}
                className="w-full h-9 rounded-full text-xs font-semibold text-[#64748B]"
              >
                Retour
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="p-5 space-y-3">
              <div>
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  maxLength={PASSCODE_LENGTH}
                  value={loginPin}
                  onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH))}
                  placeholder="•••••"
                  required
                  className="w-full h-12 px-3 rounded-xl border border-[#CBD5E1] font-mono text-center text-xl tracking-[0.45em]"
                />
              </div>
              {loginError && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2 text-center">
                  {loginError}
                </p>
              )}
              <button
                type="submit"
                className="w-full h-11 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Lock className="w-4 h-4" />
                <span>Ouvrir</span>
              </button>
              <button
                type="button"
                onClick={onBack}
                className="w-full h-9 rounded-full text-xs font-semibold text-[#64748B]"
              >
                Retour
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F7F5] flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-6xl mx-auto px-3 h-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="h-8 w-8 rounded-full border border-[#E2E8F0] text-[#475569] flex items-center justify-center shrink-0"
              aria-label="Retour"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 min-w-0">
              <Building2 className="w-4 h-4 text-[#059669] shrink-0" />
              <span className="font-display text-lg font-semibold text-[#065F46] truncate">
                Multi-Restaurants
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={statsLoading}
              onClick={() => void refreshStats(restaurants)}
              className="h-8 px-2.5 rounded-full border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-60"
              title="Actualiser les ventes du jour"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewSuperPin('');
                setPinModalOpen(true);
              }}
              className="h-8 px-2.5 rounded-full border border-[#CBD5E1] bg-white text-[#475569] text-xs font-semibold inline-flex items-center gap-1"
              title="Changer code Super Admin"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Code PIN</span>
            </button>
            <button
              type="button"
              onClick={() => setUnlocked(false)}
              className="h-8 w-8 rounded-full border border-[#E2E8F0] text-[#475569] flex items-center justify-center"
              aria-label="Verrouiller"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 py-4 space-y-4">
        {/* Global KPI Strip + Primary Action */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-semibold text-[#1E293B]">
                Vue d’ensemble
              </h1>
              <p className="text-[11px] text-[#64748B]">
                {statsUpdatedAt
                  ? `Statistiques du jour mises à jour à ${statsUpdatedAt}`
                  : 'Chargement des statistiques du jour…'}
              </p>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="h-10 px-5 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau restaurant</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2.5">
              <p className="text-[11px] font-medium text-[#64748B]">Commandes aujourd’hui</p>
              <p className="font-mono text-xl font-bold text-[#1E293B] tabular-nums mt-0.5">
                {statsLoading && !statsUpdatedAt ? '—' : globalMetrics.ordersToday}
              </p>
              <p className="text-[10px] text-[#64748B] truncate">
                {counts.active} actif{counts.active > 1 ? 's' : ''} · {counts.suspended} suspendu{counts.suspended > 1 ? 's' : ''}
              </p>
            </div>
            <div className="bg-white border border-[#A7F3D0] rounded-2xl px-3 py-2.5">
              <p className="text-[11px] font-medium text-[#065F46]">Ventes aujourd’hui</p>
              <p className="font-mono text-lg sm:text-xl font-bold text-[#059669] tabular-nums mt-0.5 truncate">
                {statsLoading && !statsUpdatedAt ? '—' : globalMetrics.salesDisplay.main}
              </p>
              {globalMetrics.salesDisplay.extra && (
                <p className="text-[10px] text-[#065F46] font-mono truncate">
                  {globalMetrics.salesDisplay.extra}
                </p>
              )}
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2.5">
              <p className="text-[11px] font-medium text-[#64748B]">Revenus mensuels prévus</p>
              <p className="font-mono text-lg sm:text-xl font-bold text-[#1E293B] tabular-nums mt-0.5 truncate">
                {globalMetrics.mrrDisplay.main}
              </p>
              {globalMetrics.mrrDisplay.extra && (
                <p className="text-[10px] text-[#64748B] font-mono truncate">
                  {globalMetrics.mrrDisplay.extra}
                </p>
              )}
            </div>
            <div
              className={`bg-white border rounded-2xl px-3 py-2.5 ${
                globalMetrics.billingDueCount > 0 ? 'border-[#FDE68A] bg-[#FFFBEB]/40' : 'border-[#E2E8F0]'
              }`}
            >
              <p
                className={`text-[11px] font-medium ${
                  globalMetrics.billingDueCount > 0 ? 'text-[#92400E]' : 'text-[#64748B]'
                }`}
              >
                Paiements à suivre
              </p>
              <p
                className={`font-mono text-xl font-bold tabular-nums mt-0.5 ${
                  globalMetrics.billingDueCount > 0 ? 'text-[#B45309]' : 'text-[#1E293B]'
                }`}
              >
                {globalMetrics.billingDueCount}
              </p>
              <p className="text-[10px] text-[#64748B] truncate">
                Échéance ≤ 5 jours ou en retard
              </p>
            </div>
          </div>
        </div>

        {notice && (
          <div
            className={`text-xs font-medium px-3 py-2 rounded-xl flex items-center justify-between gap-2 border ${
              notice.type === 'ok'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="underline font-semibold shrink-0"
            >
              OK
            </button>
          </div>
        )}

        {/* Default/legacy restaurant card (always safe & untouched) */}
        <div className="bg-white border border-[#A7F3D0] rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#065F46]">
                Restaurant principal (existant)
              </p>
              <p className="text-[11px] text-[#64748B] truncate">
                Données séparées et protégées · non modifiées par les nouveaux restaurants
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenRestaurant(null)}
            className="h-9 px-3.5 rounded-full border border-[#059669] bg-[#ECFDF5] text-[#065F46] text-xs font-semibold inline-flex items-center justify-center gap-1 shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Ouvrir</span>
          </button>
        </div>

        {/* Search + Filters */}
        {restaurants.length > 0 && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher par nom, identifiant ou téléphone…"
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: 'Tous', count: counts.all },
                  { id: 'active', label: 'Actifs', count: counts.active },
                  { id: 'suspended', label: 'Suspendus', count: counts.suspended },
                  { id: 'billing', label: 'À renouveler', count: counts.billing },
                  { id: 'archived', label: 'Archivés', count: counts.archived },
                ] as { id: RestaurantFilter; label: string; count: number }[]
              ).map((chip) => {
                const selected = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                      selected
                        ? 'bg-[#059669] text-white border-[#059669]'
                        : 'bg-white text-[#475569] border-[#CBD5E1] hover:border-[#059669]'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${
                        selected ? 'bg-white/20 text-white' : 'bg-[#F1F5F9] text-[#475569]'
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* List */}
        {filtered.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 text-center space-y-2">
            <Building2 className="w-8 h-8 text-[#059669] opacity-70 mx-auto" />
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">
              {restaurants.length === 0
                ? 'Aucun nouveau restaurant créé'
                : filter === 'archived'
                  ? 'Aucun restaurant archivé'
                  : filter === 'billing'
                    ? 'Aucun paiement à suivre'
                    : 'Aucun résultat pour ce filtre'}
            </h2>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              {restaurants.length === 0
                ? 'Cliquez sur « Nouveau restaurant » pour créer un espace 100 % isolé avec ses propres liens, QR codes, menu, caisse et dépenses.'
                : 'Changez de filtre ou essayez une autre recherche.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map((r) => {
              const menuUrl = buildRestaurantUrl(baseOrigin, r.slug, 'menu');
              const caisseUrl = buildRestaurantUrl(baseOrigin, r.slug, 'caisse');
              const billing = getBillingStatus(r);
              const waPhone = normalizePhoneForWhatsApp(r.ownerPhone);
              const stats = statsBySlug[r.slug];
              const isToggling = togglingId === r.id;
              const isArchiving = archivingId === r.id;
              const isDeleting = deletingId === r.id;
              const isConfirmingDelete = confirmDeleteId === r.id;

              const linksMessage = `Bonjour,\nVoici les liens de votre restaurant ${r.name} :\n\nCaisse : ${caisseUrl}\nMenu client : ${menuUrl}\nIdentifiant : ${r.slug}`;
              const feeText =
                typeof r.monthlyFee === 'number' && r.monthlyFee > 0
                  ? formatAmount(r.monthlyFee, r.currency)
                  : '';
              const dueText = r.nextBillingDate ? formatDateFr(r.nextBillingDate) : '';
              const reminderMessage = `Bonjour,\nPetit rappel pour l’abonnement de votre restaurant ${r.name}${feeText ? ` (${feeText})` : ''}${dueText ? `, échéance le ${dueText}` : ''}.\nMerci de nous contacter pour le renouvellement.`;

              return (
                <div
                  key={r.id}
                  className={`bg-white rounded-2xl border p-3.5 flex flex-col justify-between gap-3 ${
                    r.archived
                      ? 'border-[#CBD5E1] bg-[#F8FAFC]'
                      : r.active
                        ? 'border-[#E2E8F0]'
                        : 'border-[#FDE68A] bg-[#FFFBEB]/40'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-semibold text-[#1E293B] truncate">
                          {r.name}
                        </h3>
                        <p className="text-[11px] font-mono text-[#64748B] truncate">
                          ?resto={r.slug} · {r.currency === 'XOF' ? 'CFA' : r.currency}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            r.archived
                              ? 'bg-[#E2E8F0] text-[#475569]'
                              : r.active
                                ? 'bg-[#ECFDF5] text-[#065F46]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {r.archived ? 'Archivé' : r.active ? 'Actif' : 'Suspendu'}
                        </span>
                        {!r.archived && billing.code !== 'none' && (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                              billing.code === 'overdue'
                                ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                                : billing.code === 'soon'
                                  ? 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]'
                                  : 'bg-[#ECFDF5] text-[#065F46]'
                            }`}
                          >
                            {billing.label}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Today stats line */}
                    {!r.archived && (
                      <p className="text-[11px] font-mono tabular-nums text-[#065F46] bg-[#F0FDF4] border border-[#DCFCE7] rounded-lg px-2 py-1">
                        {stats?.error
                          ? 'Statistiques indisponibles'
                          : stats
                            ? `${stats.ordersToday} cmd · ${formatAmount(stats.salesToday, stats.currency)} aujourd’hui`
                            : statsLoading
                              ? 'Chargement des ventes…'
                              : '— aujourd’hui'}
                      </p>
                    )}

                    {/* Subscription & contact meta */}
                    {(feeText || dueText || r.ownerPhone || r.address) && (
                      <div className="space-y-1 text-[11px] text-[#475569]">
                        {(feeText || dueText) && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <CalendarClock className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                            <span className="font-mono font-semibold text-[#1E293B]">
                              {feeText || 'Tarif non défini'}
                            </span>
                            {dueText && <span className="text-[#64748B]">· Éch. {dueText}</span>}
                          </div>
                        )}
                        {r.ownerPhone && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Phone className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                            <span className="font-mono truncate">{r.ownerPhone}</span>
                          </div>
                        )}
                        {r.address && (
                          <p className="text-[#64748B] truncate">{r.address}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#F1F5F9]">
                    {/* Copy Links */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyLink(`${r.id}_caisse`, caisseUrl)}
                        className="h-8 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#1E293B] inline-flex items-center justify-center gap-1 hover:border-[#059669]"
                      >
                        {copiedKey === `${r.id}_caisse` ? (
                          <Check className="w-3.5 h-3.5 text-[#059669]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#059669]" />
                        )}
                        <span>Lien Caisse</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyLink(`${r.id}_menu`, menuUrl)}
                        className="h-8 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#1E293B] inline-flex items-center justify-center gap-1 hover:border-[#059669]"
                      >
                        {copiedKey === `${r.id}_menu` ? (
                          <Check className="w-3.5 h-3.5 text-[#059669]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#059669]" />
                        )}
                        <span>Lien Menu</span>
                      </button>
                    </div>

                    {/* WhatsApp quick actions */}
                    {waPhone && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <a
                          href={buildWhatsAppUrl(waPhone, linksMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] text-[11px] font-semibold text-[#065F46] inline-flex items-center justify-center gap-1 hover:bg-[#D1FAE5]"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[#059669]" />
                          <span>Envoyer liens</span>
                        </a>
                        <a
                          href={buildWhatsAppUrl(waPhone, reminderMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`h-8 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1 ${
                            billing.code === 'overdue'
                              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                              : 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] hover:bg-[#FEF3C7]'
                          }`}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Rappel</span>
                        </a>
                      </div>
                    )}

                    {/* Inline 2-step delete confirmation */}
                    {isConfirmingDelete ? (
                      <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-2.5 space-y-2">
                        <p className="text-[11px] font-medium text-[#991B1B]">
                          Supprimer définitivement <strong>{r.name}</strong> et toutes ses données (menu, tables, commandes, factures, dépenses) ?
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="flex-1 h-8 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569]"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteRestaurant(r)}
                            className="flex-1 h-8 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-60"
                          >
                            {isDeleting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Supprimer</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenRestaurant(r.slug)}
                          className="flex-1 h-8 px-3 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ouvrir</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="h-8 w-8 rounded-full border border-[#CBD5E1] bg-white text-[#475569] flex items-center justify-center hover:border-[#059669]"
                          title="Modifier / Abonnement / PIN"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {!r.archived && (
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => void handleToggleActive(r)}
                            className={`h-8 w-8 rounded-full border flex items-center justify-center disabled:opacity-50 ${
                              r.active
                                ? 'border-[#FDE68A] bg-[#FEF3C7] text-[#B45309]'
                                : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]'
                            }`}
                            title={r.active ? 'Suspendre' : 'Réactiver'}
                          >
                            {isToggling ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Power className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isArchiving}
                          onClick={() => void handleToggleArchive(r)}
                          className="h-8 w-8 rounded-full border border-[#CBD5E1] bg-white text-[#475569] flex items-center justify-center hover:border-[#64748B] disabled:opacity-50"
                          title={r.archived ? 'Restaurer' : 'Archiver'}
                        >
                          {isArchiving ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : r.archived ? (
                            <ArchiveRestore className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(r.id)}
                          className="h-8 w-8 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center hover:bg-[#FEE2E2]"
                          title="Supprimer définitivement"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Create / Edit Restaurant Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-3 overflow-y-auto">
          <form
            onSubmit={handleSaveRestaurant}
            className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-4 py-3 border-b border-[#F1F5F9] flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#1E293B]">
                {editing ? `Modifier · ${editing.name}` : 'Nouveau restaurant'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Nom du restaurant
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={formName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormName(val);
                    if (!editing && !slugTouched) {
                      setFormSlug(slugifyRestaurantName(val));
                    }
                  }}
                  placeholder="Ex : Chez Fatou"
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Identifiant unique du lien
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  maxLength={40}
                  value={formSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                  }}
                  placeholder="ex : chez-fatou"
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] font-mono text-xs text-[#1E293B] disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
                />
                <p className="text-[10px] text-[#64748B] mt-1 font-mono truncate">
                  {baseOrigin}/?resto={formSlug || 'nom-du-resto'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Devise
                  </label>
                  <select
                    value={formCurrency}
                    onChange={(e) => setFormCurrency(e.target.value as CurrencyCode)}
                    className="w-full h-10 px-2.5 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B]"
                  >
                    {(Object.keys(CURRENCY_LABELS) as CurrencyCode[]).map((code) => (
                      <option key={code} value={code}>
                        {CURRENCY_LABELS[code]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    {editing ? 'Nouveau PIN Admin' : 'PIN Admin (5 chiffres)'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={PASSCODE_LENGTH}
                    required={!editing}
                    value={formAdminPin}
                    onChange={(e) =>
                      setFormAdminPin(e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH))
                    }
                    placeholder={editing ? 'Vide = garder' : 'Ex : 24680'}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5E1] font-mono text-xs text-[#1E293B]"
                  />
                </div>
              </div>

              {/* Subscription & Owner contact */}
              <div className="pt-2 border-t border-[#F1F5F9] space-y-2.5">
                <p className="text-[11px] font-bold text-[#065F46]">
                  Abonnement & contact gérant
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Téléphone / WhatsApp
                    </label>
                    <input
                      type="tel"
                      maxLength={30}
                      value={formOwnerPhone}
                      onChange={(e) => setFormOwnerPhone(e.target.value)}
                      placeholder="Ex : 00223 90 07 03 21"
                      className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                      Mensualité ({CURRENCY_SHORT[formCurrency]})
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000000"
                      step="any"
                      value={formMonthlyFee}
                      onChange={(e) => setFormMonthlyFee(e.target.value)}
                      placeholder={formCurrency === 'XOF' ? 'Ex : 15000' : 'Ex : 25'}
                      className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Prochaine échéance (optionnel)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="date"
                      value={formNextBillingDate}
                      onChange={(e) => setFormNextBillingDate(e.target.value)}
                      className="flex-1 h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setFormNextBillingDate(addOneMonthIso(formNextBillingDate || undefined))
                      }
                      className="h-9 px-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] text-[11px] font-semibold shrink-0 hover:bg-[#D1FAE5]"
                    >
                      +1 mois
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#F1F5F9]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Adresse (optionnel)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="Quartier, ville…"
                    className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Wi-Fi (optionnel)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={formWifi}
                    onChange={(e) => setFormWifi(e.target.value)}
                    placeholder="Nom du Wi-Fi"
                    className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs"
                  />
                </div>
              </div>

              {!editing && (
                <>
                  <label className="flex items-start gap-2 text-xs text-[#1E293B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={seedSamples}
                      onChange={(e) => setSeedSamples(e.target.checked)}
                      className="mt-0.5 accent-[#059669]"
                    />
                    <span>
                      <strong>Pré-remplir avec 4 plats et 2 tables d’exemple</strong>
                      <span className="block text-[11px] text-[#64748B]">
                        Poulet Yassa, Thieboudienne, Brochettes, Jus de bissap + Table 1 & 2.
                      </span>
                    </span>
                  </label>

                  <p className="text-[11px] bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-3 py-2">
                    Code caissier par défaut : <strong className="font-mono">{DEFAULT_CASHIER_PIN}</strong>. Le gérant pourra créer ses caissiers dans Paramètres.
                  </p>
                </>
              )}

              {formError && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}
            </div>

            <div className="px-4 py-3 bg-[#F8FAFC] border-t border-[#E2E8F0] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 rounded-full border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={formSaving}
                className="h-9 px-5 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold disabled:opacity-60 inline-flex items-center gap-1"
              >
                {formSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editing ? 'Enregistrer' : 'Créer'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Super Admin PIN Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-3">
          <form
            onSubmit={handleChangeSuperPin}
            className="w-full max-w-xs bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#F1F5F9] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1E293B]">
                Code Super Admin
              </h2>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={PASSCODE_LENGTH}
                required
                value={newSuperPin}
                onChange={(e) =>
                  setNewSuperPin(e.target.value.replace(/\D/g, '').slice(0, PASSCODE_LENGTH))
                }
                placeholder="Nouveau code (5 chiffres)"
                className="w-full h-11 px-3 rounded-xl border border-[#CBD5E1] font-mono text-center text-lg tracking-[0.35em]"
              />
              <button
                type="submit"
                disabled={pinSaving}
                className="w-full h-10 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold disabled:opacity-60"
              >
                {pinSaving ? 'Enregistrement…' : 'Mettre à jour'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
