import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { CurrencyCode, Invoice } from '../types';
import { formatMoney } from '../lib/constants';

type Granularity = 'daily' | 'weekly';

interface SalesAnalyticsChartProps {
  invoices: Invoice[];
  currency: CurrencyCode;
}

interface ChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  table: number;
  counter: number;
  total: number;
  count: number;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const maybe = value as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') {
    const d = maybe.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeekMonday(date: Date): Date {
  const day = startOfDay(date);
  const diff = (day.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  day.setDate(day.getDate() - diff);
  return day;
}

function formatDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortAxisValue(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(Math.round(value));
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  currency: CurrencyCode;
}

const SalesTooltip: React.FC<CustomTooltipProps> = ({ active, payload, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 shadow-lg text-xs space-y-1.5 min-w-[180px]">
      <p className="font-semibold text-[#1E293B] border-b border-[#F1F5F9] pb-1">
        {point.fullLabel}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5 text-[#475569]">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
          Tables (QR)
        </span>
        <span className="font-mono font-semibold text-[#065F46] tabular-nums">
          {formatMoney(point.table, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-1.5 text-[#475569]">
          <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" />
          Comptoir
        </span>
        <span className="font-mono font-semibold text-[#B45309] tabular-nums">
          {formatMoney(point.counter, currency)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#F1F5F9]">
        <span className="font-semibold text-[#1E293B]">Total</span>
        <span className="font-mono font-bold text-[#1E293B] tabular-nums">
          {formatMoney(point.total, currency)}
        </span>
      </div>
      <p className="text-[11px] text-[#64748B]">
        {point.count} ticket{point.count > 1 ? 's' : ''}
      </p>
    </div>
  );
};

export const SalesAnalyticsChart: React.FC<SalesAnalyticsChartProps> = ({
  invoices,
  currency,
}) => {
  const [granularity, setGranularity] = useState<Granularity>('daily');

  const chartData = useMemo<ChartPoint[]>(() => {
    const now = startOfDay(new Date());
    const buckets = new Map<string, ChartPoint>();

    if (granularity === 'daily') {
      const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
      const fullFmt = new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
      });

      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const key = formatDayKey(d);
        const shortDay = weekdayFmt.format(d).replace('.', '');
        buckets.set(key, {
          key,
          label: `${shortDay} ${d.getDate()}`,
          fullLabel: fullFmt.format(d),
          table: 0,
          counter: 0,
          total: 0,
          count: 0,
        });
      }

      invoices.forEach((inv) => {
        const d = toDate(inv.issuedAt);
        if (!d) return;
        const bucket = buckets.get(formatDayKey(startOfDay(d)));
        if (!bucket) return;
        const amount = Number(inv.total) || 0;
        if (inv.source === 'table') bucket.table += amount;
        else bucket.counter += amount;
        bucket.total += amount;
        bucket.count += 1;
      });
    } else {
      const thisMonday = startOfWeekMonday(now);
      const shortFmt = new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
      });

      for (let i = 7; i >= 0; i--) {
        const weekStart = new Date(thisMonday);
        weekStart.setDate(thisMonday.getDate() - i * 7);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const key = formatDayKey(weekStart);
        buckets.set(key, {
          key,
          label: shortFmt.format(weekStart),
          fullLabel: `Sem. du ${shortFmt.format(weekStart)} au ${shortFmt.format(weekEnd)}`,
          table: 0,
          counter: 0,
          total: 0,
          count: 0,
        });
      }

      invoices.forEach((inv) => {
        const d = toDate(inv.issuedAt);
        if (!d) return;
        const bucket = buckets.get(formatDayKey(startOfWeekMonday(d)));
        if (!bucket) return;
        const amount = Number(inv.total) || 0;
        if (inv.source === 'table') bucket.table += amount;
        else bucket.counter += amount;
        bucket.total += amount;
        bucket.count += 1;
      });
    }

    return Array.from(buckets.values());
  }, [invoices, granularity]);

  const periodTotals = useMemo(() => {
    return chartData.reduce(
      (acc, point) => ({
        table: acc.table + point.table,
        counter: acc.counter + point.counter,
        total: acc.total + point.total,
        count: acc.count + point.count,
      }),
      { table: 0, counter: 0, total: 0, count: 0 }
    );
  }, [chartData]);

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-3xl p-5 sm:p-6 space-y-5 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1E293B]">
              Analyse des ventes
            </h2>
            <p className="text-xs text-[#64748B]">
              {granularity === 'daily'
                ? '7 derniers jours · Tables (QR) vs Comptoir'
                : '8 dernières semaines · Tables (QR) vs Comptoir'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F4F7F5] border border-[#E2E8F0] rounded-full self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setGranularity('daily')}
            className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
              granularity === 'daily'
                ? 'bg-[#065F46] text-white shadow-xs'
                : 'text-[#475569] hover:text-[#1E293B]'
            }`}
          >
            Journalier (7j)
          </button>
          <button
            type="button"
            onClick={() => setGranularity('weekly')}
            className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
              granularity === 'weekly'
                ? 'bg-[#065F46] text-white shadow-xs'
                : 'text-[#475569] hover:text-[#1E293B]'
            }`}
          >
            Hebdomadaire (8 sem.)
          </button>
        </div>
      </div>

      {/* Period summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#64748B]">Total période</p>
          <p className="font-mono text-sm sm:text-base font-bold text-[#1E293B] tabular-nums mt-0.5">
            {formatMoney(periodTotals.total, currency)}
          </p>
        </div>
        <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0]/70 rounded-2xl px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#065F46] flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#059669]" />
            Tables (QR)
          </p>
          <p className="font-mono text-sm sm:text-base font-bold text-[#065F46] tabular-nums mt-0.5">
            {formatMoney(periodTotals.table, currency)}
          </p>
        </div>
        <div className="bg-[#FFFBEB]/70 border border-[#FDE68A]/80 rounded-2xl px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#92400E] flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#D97706]" />
            Comptoir
          </p>
          <p className="font-mono text-sm sm:text-base font-bold text-[#B45309] tabular-nums mt-0.5">
            {formatMoney(periodTotals.counter, currency)}
          </p>
        </div>
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-[#64748B]">Tickets encaissés</p>
          <p className="font-mono text-sm sm:text-base font-bold text-[#1E293B] tabular-nums mt-0.5">
            {periodTotals.count}
          </p>
        </div>
      </div>

      {/* Bar chart */}
      <div className="relative h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
            barCategoryGap="24%"
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
              tickFormatter={(v) => formatShortAxisValue(Number(v) || 0)}
              width={56}
            />
            <Tooltip
              cursor={{ fill: '#F1F5F9', opacity: 0.7 }}
              content={<SalesTooltip currency={currency} />}
            />
            <Bar
              dataKey="table"
              name="Tables (QR)"
              stackId="sales"
              fill="#059669"
              radius={[0, 0, 0, 0]}
              maxBarSize={44}
            />
            <Bar
              dataKey="counter"
              name="Comptoir"
              stackId="sales"
              fill="#D97706"
              radius={[6, 6, 0, 0]}
              maxBarSize={44}
            />
          </BarChart>
        </ResponsiveContainer>

        {periodTotals.count === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="bg-white/95 border border-[#E2E8F0] px-4 py-2 rounded-full text-xs text-[#64748B] shadow-xs">
              Aucune vente encaissée sur cette période
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
