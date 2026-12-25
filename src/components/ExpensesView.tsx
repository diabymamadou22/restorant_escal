import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Expense, ExpenseCategory, Invoice, RestaurantSettings } from '../types';
import { formatMoney, formatPriceInput } from '../lib/constants';
import { toDateOrNull } from '../lib/firebase';

export interface ExpenseFormPayload {
  id?: string;
  label: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  note: string;
}

interface ExpensesViewProps {
  expenses: Expense[];
  invoices: Invoice[];
  settings: RestaurantSettings;
  onSaveExpense: (payload: ExpenseFormPayload) => Promise<void>;
  onDeleteExpense: (expense: Expense) => Promise<void>;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Achats',
  'Salaires',
  'Loyer',
  'Énergie',
  'Transport',
  'Entretien',
  'Autre',
];

type PeriodFilter = 'today' | '7d' | 'month' | 'all';

const PERIOD_OPTIONS: Array<{ id: PeriodFilter; label: string }> = [
  { id: 'today', label: "Aujourd'hui" },
  { id: '7d', label: '7 jours' },
  { id: 'month', label: 'Ce mois' },
  { id: 'all', label: 'Tout' },
];

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatFrenchDate(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function matchesPeriod(dateKey: string | null, period: PeriodFilter, todayKey: string, sevenDaysAgoKey: string): boolean {
  if (period === 'all') return true;
  if (!dateKey) return false;
  if (period === 'today') return dateKey === todayKey;
  if (period === '7d') return dateKey >= sevenDaysAgoKey && dateKey <= todayKey;
  return dateKey.slice(0, 7) === todayKey.slice(0, 7);
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  expenses,
  invoices,
  settings,
  onSaveExpense,
  onDeleteExpense,
}) => {
  const currency = settings.currency || 'XOF';
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const sevenDaysAgoDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const sevenDaysAgoKey = toLocalDateKey(sevenDaysAgoDate);

  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Achats');
  const [date, setDate] = useState(todayKey);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const periodInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        const d = toDateOrNull(inv.issuedAt);
        return matchesPeriod(d ? toLocalDateKey(d) : null, period, todayKey, sevenDaysAgoKey);
      }),
    [invoices, period, todayKey, sevenDaysAgoKey]
  );

  const periodExpenses = useMemo(
    () =>
      expenses
        .filter((exp) => matchesPeriod(exp.date || null, period, todayKey, sevenDaysAgoKey))
        .sort((a, b) => {
          const cmp = (b.date || '').localeCompare(a.date || '');
          if (cmp !== 0) return cmp;
          return (toDateOrNull(b.createdAt)?.getTime() || 0) - (toDateOrNull(a.createdAt)?.getTime() || 0);
        }),
    [expenses, period, todayKey, sevenDaysAgoKey]
  );

  const effectiveCatFilter = useMemo(() => {
    if (catFilter === 'all') return 'all';
    return periodExpenses.some((e) => e.category === catFilter) ? catFilter : 'all';
  }, [catFilter, periodExpenses]);

  const visibleExpenses = useMemo(
    () =>
      effectiveCatFilter === 'all'
        ? periodExpenses
        : periodExpenses.filter((e) => e.category === effectiveCatFilter),
    [periodExpenses, effectiveCatFilter]
  );

  const stats = useMemo(() => {
    const revenue = periodInvoices.reduce((s, inv) => s + (inv.total || 0), 0);
    const totalExpenses = periodExpenses.reduce((s, e) => s + (e.amount || 0), 0);
    const netProfit = revenue - totalExpenses;
    const marginPct = revenue > 0 ? Math.round((netProfit / revenue) * 100) : null;

    const byCategory = new Map<ExpenseCategory, number>();
    periodExpenses.forEach((e) => {
      byCategory.set(e.category, (byCategory.get(e.category) || 0) + (e.amount || 0));
    });
    const breakdown = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1]);

    return { revenue, totalExpenses, netProfit, marginPct, breakdown };
  }, [periodInvoices, periodExpenses]);

  const resetForm = () => {
    setEditingId(null);
    setLabel('');
    setAmountInput('');
    setCategory('Achats');
    setDate(todayKey);
    setNote('');
  };

  const startEdit = (exp: Expense) => {
    setNotice(null);
    setConfirmDeleteId(null);
    setEditingId(exp.id);
    setLabel(exp.label);
    const editAmount = currency === 'XOF' ? Math.round(exp.amount) : exp.amount;
    setAmountInput(formatPriceInput(String(editAmount), currency !== 'XOF'));
    setCategory(exp.category);
    setDate(exp.date || todayKey);
    setNote(exp.note || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setNotice(null);

    const cleanLabel = label.trim().slice(0, 80);
    const rawAmount = Number(amountInput.replace(/[\s\u00A0\u202F]+/g, '').replace(',', '.'));
    if (!cleanLabel) {
      setNotice({ type: 'err', text: 'Libellé requis.' });
      return;
    }
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setNotice({ type: 'err', text: 'Montant invalide.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setNotice({ type: 'err', text: 'Date invalide.' });
      return;
    }

    const parsedAmount = currency === 'XOF' ? Math.round(rawAmount) : Number(rawAmount.toFixed(2));
    setSaving(true);
    try {
      await onSaveExpense({
        ...(editingId ? { id: editingId } : {}),
        label: cleanLabel,
        category,
        amount: parsedAmount,
        date,
        note: note.trim().slice(0, 240),
      });
      setNotice({
        type: 'ok',
        text: editingId ? 'Dépense modifiée.' : 'Dépense enregistrée.',
      });
      resetForm();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : "Impossible d'enregistrer la dépense.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (exp: Expense) => {
    if (deletingId) return;
    setNotice(null);
    setDeletingId(exp.id);
    try {
      await onDeleteExpense(exp);
      setConfirmDeleteId(null);
      if (editingId === exp.id) resetForm();
      setNotice({ type: 'ok', text: `« ${exp.label} » supprimée.` });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de supprimer.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const isNegative = stats.netProfit < 0;

  return (
    <div className="space-y-2.5">
      {/* Period filter */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#065F46] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#059669]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-medium text-[#64748B]">
          {periodInvoices.length} vente{periodInvoices.length > 1 ? 's' : ''} · {periodExpenses.length}{' '}
          dépense{periodExpenses.length > 1 ? 's' : ''}
        </span>
      </div>

      {/* KPI Cards: Recettes, Dépenses, Bénéfice net */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-[#059669]" />
            <span>Recettes</span>
          </p>
          <p className="font-mono text-base sm:text-lg font-bold text-[#065F46] tabular-nums mt-0.5">
            {formatMoney(stats.revenue, currency)}
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-2xl px-3 py-2.5">
          <p className="text-[11px] font-semibold text-[#64748B] flex items-center gap-1">
            <TrendingDown className="w-3.5 h-3.5 text-[#D97706]" />
            <span>Dépenses</span>
          </p>
          <p className="font-mono text-base sm:text-lg font-bold text-[#B45309] tabular-nums mt-0.5">
            {formatMoney(stats.totalExpenses, currency)}
          </p>
        </div>

        <div
          className={`col-span-2 sm:col-span-1 rounded-2xl px-3 py-2.5 border ${
            isNegative
              ? 'bg-[#FEF2F2] border-[#FECACA]'
              : 'bg-[#ECFDF5] border-[#A7F3D0]'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <p
              className={`text-[11px] font-semibold flex items-center gap-1 ${
                isNegative ? 'text-[#B91C1C]' : 'text-[#065F46]'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Bénéfice net</span>
            </p>
            {stats.marginPct !== null && (
              <span
                className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                  isNegative
                    ? 'bg-white text-[#B91C1C]'
                    : 'bg-white text-[#065F46]'
                }`}
              >
                {stats.marginPct}%
              </span>
            )}
          </div>
          <p
            className={`font-mono text-lg sm:text-xl font-bold tabular-nums mt-0.5 ${
              isNegative ? 'text-[#B91C1C]' : 'text-[#065F46]'
            }`}
          >
            {isNegative ? '− ' : ''}
            {formatMoney(Math.abs(stats.netProfit), currency)}
          </p>
        </div>
      </div>

      {/* Add / Edit Expense Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-[#1E293B]">
            {editingId ? 'Modifier la dépense' : 'Nouvelle dépense'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-[#64748B] hover:text-[#1E293B]"
            >
              Annuler
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5">
          <input
            type="text"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Libellé (ex: Achat poulet, riz)"
            className="col-span-2 sm:col-span-5 h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
            required
          />
          <input
            type="text"
            inputMode={currency === 'XOF' ? 'numeric' : 'decimal'}
            value={amountInput}
            onChange={(e) => setAmountInput(formatPriceInput(e.target.value, currency !== 'XOF'))}
            placeholder={currency === 'XOF' ? 'Montant CFA' : `Montant ${currency}`}
            className="col-span-1 sm:col-span-2 h-10 sm:h-9 px-2.5 rounded-xl border border-[#CBD5E1] font-mono text-xs tabular-nums text-[#1E293B] focus:outline-none focus:border-[#059669]"
            required
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            className="col-span-1 sm:col-span-2 h-10 sm:h-9 px-2 rounded-xl border border-[#CBD5E1] bg-white text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="col-span-2 sm:col-span-3 h-10 sm:h-9 px-2.5 rounded-xl border border-[#CBD5E1] bg-white font-mono text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
            required
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-1.5">
          <input
            type="text"
            maxLength={240}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note / fournisseur (optionnel)"
            className="flex-1 h-10 sm:h-9 px-3 rounded-xl border border-[#CBD5E1] text-xs text-[#1E293B] focus:outline-none focus:border-[#059669]"
          />
          <button
            type="submit"
            disabled={saving || !label.trim() || !amountInput.trim()}
            className="h-10 sm:h-9 px-4 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : editingId ? (
              <Save className="w-4 h-4" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{editingId ? 'Enregistrer' : 'Ajouter'}</span>
          </button>
        </div>

        {notice && (
          <div
            className={`text-xs font-medium px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 border ${
              notice.type === 'ok'
                ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline font-semibold">
              OK
            </button>
          </div>
        )}
      </form>

      {/* Category breakdown strip */}
      {stats.breakdown.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            className={`h-8 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border ${
              effectiveCatFilter === 'all'
                ? 'bg-[#065F46] border-[#065F46] text-white'
                : 'bg-white border-[#E2E8F0] text-[#475569]'
            }`}
          >
            Toutes ({periodExpenses.length})
          </button>
          {stats.breakdown.map(([cat, total]) => {
            const active = effectiveCatFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(active ? 'all' : cat)}
                className={`h-8 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#059669] border-[#059669] text-white'
                    : 'bg-white border-[#E2E8F0] text-[#475569]'
                }`}
              >
                <span>{cat}</span>
                <span className="font-mono tabular-nums opacity-90">
                  {formatMoney(total, currency)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Expenses List */}
      <section className="space-y-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
          Liste des dépenses ({visibleExpenses.length})
        </h2>

        {visibleExpenses.length === 0 ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 text-center text-xs text-[#64748B]">
            Aucune dépense enregistrée sur cette période
          </div>
        ) : (
          <>
            {/* Mobile touch cards */}
            <div className="sm:hidden space-y-2">
              {visibleExpenses.map((exp) => {
                const isConfirming = confirmDeleteId === exp.id;
                const isBusy = deletingId === exp.id;
                return (
                  <div
                    key={exp.id}
                    className="bg-white border border-[#E2E8F0] rounded-2xl p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-sm text-[#1E293B] truncate">{exp.label}</p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold">
                            {exp.category}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {formatFrenchDate(exp.date)}
                          </span>
                        </div>
                        {exp.note && (
                          <p className="text-[11px] text-[#64748B] pt-0.5">{exp.note}</p>
                        )}
                      </div>
                      <span className="font-mono text-base font-bold text-[#B45309] tabular-nums shrink-0">
                        {formatMoney(exp.amount, currency)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-[#F1F5F9]">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleConfirmDelete(exp)}
                            className="flex-1 h-10 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                          >
                            {isBusy ? 'Suppression…' : 'Confirmer'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-10 px-4 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#475569]"
                          >
                            Annuler
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(exp)}
                            className="flex-1 h-10 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] flex items-center justify-center gap-1.5"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[#059669]" />
                            <span>Modifier</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exp.id)}
                            className="h-10 w-10 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0"
                            aria-label={`Supprimer ${exp.label}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden sm:block bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-semibold uppercase text-[#64748B]">
                      <th className="py-1.5 px-2.5">Date</th>
                      <th className="py-1.5 px-2.5">Libellé</th>
                      <th className="py-1.5 px-2.5">Catégorie</th>
                      <th className="py-1.5 px-2.5">Note</th>
                      <th className="py-1.5 px-2.5 text-right">Montant</th>
                      <th className="py-1.5 px-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] text-xs">
                    {visibleExpenses.map((exp) => {
                      const isConfirming = confirmDeleteId === exp.id;
                      const isBusy = deletingId === exp.id;
                      return (
                        <tr key={exp.id} className="hover:bg-[#F8FAFC]">
                          <td className="py-1.5 px-2.5 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                            {formatFrenchDate(exp.date)}
                          </td>
                          <td className="py-1.5 px-2.5 font-medium text-[#1E293B]">{exp.label}</td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold">
                              {exp.category}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-[#64748B] max-w-[200px] truncate">
                            {exp.note || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono font-bold text-[#B45309] tabular-nums text-right whitespace-nowrap">
                            {formatMoney(exp.amount, currency)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleConfirmDelete(exp)}
                                    className="h-7 px-2 rounded-full bg-[#DC2626] text-white text-[11px] font-semibold"
                                  >
                                    {isBusy ? '…' : 'OK'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="h-7 px-2 rounded-full border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#475569]"
                                  >
                                    Non
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEdit(exp)}
                                    className="h-7 w-7 rounded-full border border-[#CBD5E1] bg-white text-[#475569] hover:border-[#059669] hover:text-[#059669] inline-flex items-center justify-center"
                                    aria-label="Modifier"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(exp.id)}
                                    className="h-7 w-7 rounded-full border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] inline-flex items-center justify-center"
                                    aria-label="Supprimer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
