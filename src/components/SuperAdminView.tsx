import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Power,
  Search,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { CurrencyCode, RestaurantRecord } from '../types';
import { commitOfflineSafe, db } from '../lib/firebase';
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

function getPlatformBaseOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_PUBLIC_APP_URL;
  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-') ||
    host.endsWith('.run.app')
  ) {
    return window.location.origin;
  }
  return window.location.origin;
}

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  XOF: 'CFA (XOF)',
  EUR: 'Euro (EUR)',
  USD: 'Dollar (USD)',
  CHF: 'CHF',
};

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
  const [search, setSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RestaurantRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [formCurrency, setFormCurrency] = useState<CurrencyCode>('XOF');
  const [formAddress, setFormAddress] = useState('');
  const [formWifi, setFormWifi] = useState('');
  const [formAdminPin, setFormAdminPin] = useState('');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Change Super Admin PIN
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newSuperPin, setNewSuperPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);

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
      },
      (err) => {
        console.warn('SuperAdmin restaurants listener error:', err.message);
        setNotice({ type: 'err', text: 'Synchronisation des restaurants interrompue.' });
      }
    );
    return () => unsub();
  }, [unlocked]);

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
    setFormAdminPin('');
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
    setFormAdminPin('');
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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanAddr) restPayload.address = cleanAddr;
        if (cleanWifi) restPayload.wifiName = cleanWifi;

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
        setModalOpen(false);
        setNotice({
          type: 'ok',
          text: `Restaurant « ${cleanName} » créé. Copiez ses liens ci-dessous.`,
        });
      } else {
        const batch = writeBatch(db);
        batch.update(doc(db, 'restaurants', editing.id), {
          name: cleanName,
          currency: formCurrency,
          address: cleanAddr,
          wifiName: cleanWifi,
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

  const copyLink = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setNotice({ type: 'err', text: 'Copie impossible sur cet appareil.' });
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return restaurants;
    return restaurants.filter(
      (r) => r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)
    );
  }, [restaurants, search]);

  const activeCount = useMemo(() => restaurants.filter((r) => r.active).length, [restaurants]);
  const suspendedCount = restaurants.length - activeCount;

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
        {/* Stats + Primary Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-3 gap-2 sm:w-auto">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2 text-center min-w-[92px]">
              <p className="text-[11px] font-medium text-[#64748B]">Total</p>
              <p className="font-mono text-xl font-bold text-[#1E293B] tabular-nums">
                {restaurants.length}
              </p>
            </div>
            <div className="bg-white border border-[#A7F3D0] rounded-2xl px-3 py-2 text-center min-w-[92px]">
              <p className="text-[11px] font-medium text-[#065F46]">Actifs</p>
              <p className="font-mono text-xl font-bold text-[#059669] tabular-nums">
                {activeCount}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2 text-center min-w-[92px]">
              <p className="text-[11px] font-medium text-[#64748B]">Suspendus</p>
              <p className="font-mono text-xl font-bold text-[#B45309] tabular-nums">
                {suspendedCount}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="h-11 px-5 rounded-full bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau restaurant</span>
          </button>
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

        {/* Search */}
        {restaurants.length > 0 && (
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un restaurant ou un identifiant…"
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
            />
          </div>
        )}

        {/* List */}
        {filtered.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-8 text-center space-y-2">
            <Building2 className="w-8 h-8 text-[#059669] opacity-70 mx-auto" />
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">
              {restaurants.length === 0
                ? 'Aucun nouveau restaurant créé'
                : 'Aucun résultat pour cette recherche'}
            </h2>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              {restaurants.length === 0
                ? 'Cliquez sur « Nouveau restaurant » pour créer un espace 100 % isolé avec ses propres liens, QR codes, menu, caisse et dépenses.'
                : 'Essayez un autre nom ou identifiant.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map((r) => {
              const menuUrl = buildRestaurantUrl(baseOrigin, r.slug, 'menu');
              const caisseUrl = buildRestaurantUrl(baseOrigin, r.slug, 'caisse');
              const isToggling = togglingId === r.id;

              return (
                <div
                  key={r.id}
                  className={`bg-white rounded-2xl border p-3.5 flex flex-col justify-between gap-3 ${
                    r.active ? 'border-[#E2E8F0]' : 'border-[#FDE68A] bg-[#FFFBEB]/40'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-lg font-semibold text-[#1E293B] truncate">
                          {r.name}
                        </h3>
                        <p className="text-[11px] font-mono text-[#64748B] truncate">
                          ?resto={r.slug} · {r.currency === 'XOF' ? 'CFA' : r.currency}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                          r.active
                            ? 'bg-[#ECFDF5] text-[#065F46]'
                            : 'bg-[#FEF3C7] text-[#92400E]'
                        }`}
                      >
                        {r.active ? 'Actif' : 'Suspendu'}
                      </span>
                    </div>
                    {r.address && (
                      <p className="text-[11px] text-[#64748B] truncate">{r.address}</p>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#F1F5F9]">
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
                        title="Modifier / Réinitialiser PIN"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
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
                    </div>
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

            <div className="p-4 space-y-3">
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                <p className="text-[11px] bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-3 py-2">
                  Code caissier par défaut : <strong className="font-mono">{DEFAULT_CASHIER_PIN}</strong>. Le gérant pourra créer ses caissiers dans Paramètres.
                </p>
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
