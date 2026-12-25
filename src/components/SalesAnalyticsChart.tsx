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
import { toDateOrNull } from '../lib/firebase';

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

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeekMonday(date: Date): Date {
  const day = startOfDay(date);
  const diff = (day.getDay() + 6) % 7;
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

const SalesTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  currency: CurrencyCode;
}> = ({ active, payload, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-xl p-2 shadow-lg text-[11px] space-y-1 min-w-[150px]">
      <p className="font-semibold text-[#1E293B] border-b border-[#F1F5F9] pb-0.5">{point.fullLabel}</p>
      <div className="flex justify-between gap-3">
        <span className="text-[#065F46]">Tables</span>
        <span className="font-mono font-semibold tabular-nums">{formatMoney(point.table, currency)}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-[#B45309]">Comptoir</span>
        <span className="font-mono font-semibold tabular-nums">{formatMoney(point.counter, currency)}</span>
      </div>
      <div className="flex justify-between gap-3 pt-0.5 border-t border-[#F1F5F9] font-bold">
        <span>Total ({point.count})</span>
        <span className="font-mono tabular-nums">{formatMoney(point.total, currency)}</span>
      </div>
    </div>
  );
};

export const SalesAnalyticsChart: React.FC<SalesAnalyticsChartProps> = ({ invoices, currency }) => {
  const [granularity, setGranularity] = useState<Granularity>('daily');

  const chartData = useMemo<ChartPoint[]>(() => {
    const now = startOfDay(new Date());
    const buckets = new Map<string, ChartPoint>();

    if (granularity === 'daily') {
      const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
      const fullFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const key = formatDayKey(d);
        buckets.set(key, {
          key,
          label: `${weekdayFmt.format(d).replace('.', '')} ${d.getDate()}`,
          fullLabel: fullFmt.format(d),
          table: 0,
          counter: 0,
          total: 0,
          count: 0,
        });
      }

      invoices.forEach((inv) => {
        const d = toDateOrNull(inv.issuedAt);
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
      const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });

      for (let i = 7; i >= 0; i--) {
        const weekStart = new Date(thisMonday);
        weekStart.setDate(thisMonday.getDate() - i * 7);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const key = formatDayKey(weekStart);
        buckets.set(key, {
          key,
          label: shortFmt.format(weekStart),
          fullLabel: `${shortFmt.format(weekStart)} – ${shortFmt.format(weekEnd)}`,
          table: 0,
          counter: 0,
          total: 0,
          count: 0,
        });
      }

      invoices.forEach((inv) => {
        const d = toDateOrNull(inv.issuedAt);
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

  const hasSales = useMemo(() => chartData.some((p) => p.count > 0), [chartData]);

  return (
    <section className="bg-white border border-[#E2E8F0] rounded-2xl p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="w-3.5 h-3.5 text-[#059669]" />
          <h2 className="font-display text-sm sm:text-base font-semibold text-[#1E293B]">Ventes</h2>
        </div>

        <div className="flex items-center gap-0.5 p-0.5 bg-[#F4F7F5] border border-[#E2E8F0] rounded-full">
          <button
            type="button"
            onClick={() => setGranularity('daily')}
            className={`h-6 px-2.5 rounded-full text-[11px] font-semibold ${
              granularity === 'daily' ? 'bg-[#065F46] text-white' : 'text-[#475569]'
            }`}
          >
            7j
          </button>
          <button
            type="button"
            onClick={() => setGranularity('weekly')}
            className={`h-6 px-2.5 rounded-full text-[11px] font-semibold ${
              granularity === 'weekly' ? 'bg-[#065F46] text-white' : 'text-[#475569]'
            }`}
          >
            8 sem.
          </button>
        </div>
      </div>

      <div className="relative h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}
              tickFormatter={(v) => formatShortAxisValue(Number(v) || 0)}
              width={48}
            />
            <Tooltip cursor={{ fill: '#F1F5F9', opacity: 0.7 }} content={<SalesTooltip currency={currency} />} />
            <Bar dataKey="table" stackId="sales" fill="#059669" maxBarSize={36} />
            <Bar dataKey="counter" stackId="sales" fill="#D97706" radius={[4, 4, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>

        {!hasSales && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="bg-white/95 border border-[#E2E8F0] px-3 py-1 rounded-full text-[11px] text-[#64748B]">
              Aucune vente sur la période
            </span>
          </div>
        )}
      </div>
    </section>
  );
};
