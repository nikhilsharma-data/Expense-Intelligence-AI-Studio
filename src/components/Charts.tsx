import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { categoryEmoji, currencyLabel, formatAmount } from '../api';
import type { CategoryTotal, CurrencyCode, ForecastData, TrendPoint } from '../types';

const DISTRIBUTION_PALETTE = [
  '#0f766e', // deep emerald teal
  '#4f46e5', // indigo
  '#d97706', // warm amber
  '#0891b2', // ocean cyan
  '#7c3aed', // violet
  '#e11d48', // rose
  '#059669', // emerald
  '#ea580c', // warm terracotta
  '#2563eb', // cobalt
  '#65a30d', // olive green
  '#64748b', // cool slate
  '#9333ea', // purple
];

function formatCompactTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(value);
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
}

function LedgerTooltip({
  active,
  payload,
  label,
  currency,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  label?: string;
  currency: CurrencyCode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-lg backdrop-blur-sm">
      {label && <div className="mb-1.5 text-xs font-semibold text-slate-600">{label}</div>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-5 text-xs">
            <span className="flex items-center gap-2 text-slate-600">
              <span
                className="inline-block h-2 w-2 rounded-xs"
                style={{ backgroundColor: entry.color || '#0f766e' }}
              />
              {entry.name}
            </span>
            <span className="font-numeric font-semibold text-slate-900">
              {formatAmount(Number(entry.value ?? 0), currency)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CashflowChart({
  rows,
  currency,
}: {
  rows: TrendPoint[];
  currency: CurrencyCode;
}) {
  if (!rows.length) {
    return (
      <div className="rounded-xl border border-[#e4e7e4] bg-white px-5 py-4 text-sm text-slate-500">
        Monthly cash-flow history is not available for this period yet.
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-slate-900">
            📊 Monthly income and expenses
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Historical actuals in {currencyLabel(currency)}
          </p>
        </div>
      </div>
      <div className="h-[320px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 4 }} barGap={6}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="month"
              axisLine={{ stroke: '#e2e8f0' }}
              tickLine={false}
              tick={{ fill: '#64748b', fontSize: 12 }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tickFormatter={formatCompactTick}
              tick={{ fill: '#64748b', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
              width={56}
            />
            <Tooltip
              content={<LedgerTooltip currency={currency} />}
              cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
            />
            <Legend
              verticalAlign="top"
              align="right"
              iconType="square"
              iconSize={8}
              wrapperStyle={{ paddingBottom: '12px', fontSize: '12px', color: '#475569' }}
            />
            <Bar dataKey="income" name="Income" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={36} />
            <Bar
              dataKey="expenses"
              name="Expenses"
              fill="#4f46e5"
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

export function CategoryCharts({
  rows,
  currency,
}: {
  rows: CategoryTotal[];
  currency: CurrencyCode;
}) {
  if (!rows.length) {
    return (
      <div className="rounded-xl border border-[#e4e7e4] bg-white px-5 py-4 text-sm text-slate-500">
        No categorized expenses are available for this period.
      </div>
    );
  }

  const normalized = rows.map((r) => ({
    category: r.category,
    total: Math.abs(Number(r.total) || 0),
  }));
  const grandTotal = normalized.reduce((sum, item) => sum + item.total, 0);
  const sortedAsc = [...normalized].sort((a, b) => a.total - b.total);
  const topCategories = [...normalized].sort((a, b) => b.total - a.total);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="rounded-xl border border-[#e4e7e4] bg-white p-6 lg:col-span-7">
        <div className="mb-5">
          <h3 className="text-base font-semibold tracking-tight text-slate-900">
            🗂️ Spending by category
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Outflows ranked by total {currencyLabel(currency)}
          </p>
        </div>
        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={sortedAsc}
              layout="vertical"
              margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis
                type="number"
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
                tickFormatter={formatCompactTick}
                tick={{ fill: '#64748b', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
              />
              <YAxis
                type="category"
                dataKey="category"
                axisLine={false}
                tickLine={false}
                width={126}
                tick={{ fill: '#334155', fontSize: 12 }}
              />
              <Tooltip
                content={<LedgerTooltip currency={currency} />}
                cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
              />
              <Bar
                dataKey="total"
                name="Category spend"
                fill="#0f766e"
                radius={[0, 4, 4, 0]}
                maxBarSize={22}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="flex flex-col rounded-xl border border-[#e4e7e4] bg-white p-6 lg:col-span-5">
        <div className="mb-4">
          <h3 className="text-base font-semibold tracking-tight text-slate-900">
            🍩 Expense distribution
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">Share of total period expenses</p>
        </div>
        <div className="h-[220px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={topCategories}
                dataKey="total"
                nameKey="category"
                cx="50%"
                cy="50%"
                innerRadius="60%"
                outerRadius="86%"
                paddingAngle={2}
                stroke="#ffffff"
                strokeWidth={2}
              >
                {topCategories.map((entry, idx) => (
                  <Cell
                    key={entry.category}
                    fill={DISTRIBUTION_PALETTE[idx % DISTRIBUTION_PALETTE.length]}
                  />
                ))}
              </Pie>
              <Tooltip content={<LedgerTooltip currency={currency} />} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-4 max-h-[126px] space-y-2 overflow-y-auto border-t border-slate-100 pt-3 pr-1">
          {topCategories.map((item, idx) => {
            const share = grandTotal > 0 ? (item.total / grandTotal) * 100 : 0;
            return (
              <div
                key={item.category}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="flex min-w-0 items-center gap-2 text-slate-700">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-xs"
                    style={{
                      backgroundColor: DISTRIBUTION_PALETTE[idx % DISTRIBUTION_PALETTE.length],
                    }}
                  />
                  <span className="truncate">
                    {categoryEmoji(item.category)} {item.category}
                  </span>
                </span>
                <span className="font-numeric shrink-0 font-medium text-slate-600">
                  {share.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface ForecastChartDatum {
  month: string;
  actual?: number;
  forecast?: number;
}

function ForecastDiamondDot(props: { cx?: number; cy?: number; value?: number }) {
  const { cx, cy, value } = props;
  if (cx === undefined || cy === undefined || value === undefined || value === null) return null;
  const r = 7;
  const points = `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
  return <polygon points={points} fill="#7c3aed" stroke="#ffffff" strokeWidth={2} />;
}

export function ForecastChart({
  forecast,
  currency,
}: {
  forecast: ForecastData;
  currency: CurrencyCode;
}) {
  const actuals = forecast.historical_actuals ?? [];
  if (!actuals.length) return null;

  const data: ForecastChartDatum[] = actuals.map((point) => ({
    month: point.month,
    actual: point.total,
  }));

  if (forecast.available && forecast.forecast_month && forecast.forecast_amount !== null) {
    data.push({
      month: forecast.forecast_month,
      forecast: forecast.forecast_amount,
    });
  }

  return (
    <section className="rounded-xl border border-[#e4e7e4] bg-white p-6">
      <div className="mb-5">
        <h3 className="text-base font-semibold tracking-tight text-slate-900">
          📈 Historical actuals and future estimate
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Monthly expense totals ({currencyLabel(currency)}) with one-month rolling mean projection
        </p>
      </div>
      <div className="h-[320px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 20, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="month"
              axisLine={{ stroke: '#e2e8f0' }}
              tickLine={false}
              tick={{ fill: '#64748b', fontSize: 12 }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tickFormatter={formatCompactTick}
              tick={{ fill: '#64748b', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
              width={56}
            />
            <Tooltip content={<LedgerTooltip currency={currency} />} />
            <Legend
              verticalAlign="top"
              align="right"
              wrapperStyle={{ paddingBottom: '12px', fontSize: '12px', color: '#475569' }}
            />
            <Line
              type="monotone"
              dataKey="actual"
              name="Historical actuals"
              stroke="#0f766e"
              strokeWidth={2.5}
              dot={{ r: 4, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: '#0d9488' }}
              connectNulls={false}
            />
            {forecast.available && (
              <Line
                type="monotone"
                dataKey="forecast"
                name="Future forecast"
                stroke="#7c3aed"
                strokeWidth={0}
                dot={<ForecastDiamondDot />}
                activeDot={{ r: 7, fill: '#7c3aed' }}
                isAnimationActive={false}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
