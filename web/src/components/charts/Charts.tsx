import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import { formatCurrency, formatNumber, type Lang } from '@/lib/format';

/**
 * Shared chart building blocks (MASTER chart rules): one series = one color
 * (--chart-1), recessive grid and axes, text in text tokens, hover tooltips,
 * and RTL-aware axes. Every chart can be shown as a table by its card.
 */

export interface Datum {
  label: string;
  value: number;
}

export type ValueFormat = 'currency' | 'count';

function useFormat(format: ValueFormat) {
  const { i18n } = useTranslation();
  const lang = i18n.language as Lang;
  return {
    lang,
    rtl: lang === 'ar',
    full: (v: number) => (format === 'currency' ? formatCurrency(v, lang) : formatNumber(v, lang)),
    compact: (v: number) => formatNumber(v, lang, { notation: 'compact', maximumFractionDigits: 1 }),
  };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const tooltipStyle = {
  contentStyle: { background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', color: 'var(--color-foreground)' },
  labelStyle: { color: 'var(--color-foreground)', fontWeight: 600 },
  itemStyle: { color: 'var(--color-foreground)' },
};

const axisTick = { fill: 'var(--chart-axis)', fontSize: 12 };

/** Horizontal bars: best for comparing named items (product names read well in Arabic). */
export function HBarChart({ data, format, seriesName, height = 224 }: { data: Datum[]; format: ValueFormat; seriesName: string; height?: number }) {
  const f = useFormat(format);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, left: 24, bottom: 0 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
          <XAxis type="number" reversed={f.rtl} tickFormatter={f.compact} tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis
            type="category"
            dataKey="label"
            orientation={f.rtl ? 'right' : 'left'}
            width={84}
            // "end" keeps labels beside the axis in both directions (the SVG inherits the page direction).
            tick={{ fill: 'var(--color-foreground)', fontSize: 13, textAnchor: 'end' }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} formatter={(v) => [f.full(Number(v)), seriesName]} {...tooltipStyle} />
          <Bar dataKey="value" fill="var(--chart-1)" radius={f.rtl ? [4, 0, 0, 4] : [0, 4, 4, 0]} maxBarSize={22} isAnimationActive={!reducedMotion()} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Vertical columns: for an ordered category such as weekdays. */
export function ColumnChart({ data, format, seriesName, height = 224 }: { data: Datum[]; format: ValueFormat; seriesName: string; height?: number }) {
  const f = useFormat(format);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" reversed={f.rtl} tick={axisTick} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} minTickGap={4} />
          <YAxis orientation={f.rtl ? 'right' : 'left'} tickFormatter={f.compact} tick={axisTick} axisLine={false} tickLine={false} width={48} allowDecimals={format !== 'count'} />
          <Tooltip cursor={{ fill: 'var(--color-surface-2)' }} formatter={(v) => [f.full(Number(v)), seriesName]} {...tooltipStyle} />
          <Bar dataKey="value" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={!reducedMotion()} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Line over time, with a crosshair tooltip. Time keeps reading in the page direction. */
export function TrendChart({ data, format, seriesName, height = 224 }: { data: Datum[]; format: ValueFormat; seriesName: string; height?: number }) {
  const f = useFormat(format);
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, left: 16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" reversed={f.rtl} tick={axisTick} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
          <YAxis orientation={f.rtl ? 'right' : 'left'} tickFormatter={f.compact} tick={axisTick} axisLine={false} tickLine={false} width={48} />
          <Tooltip cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '4 4' }} formatter={(v) => [f.full(Number(v)), seriesName]} {...tooltipStyle} />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--chart-1)"
            strokeWidth={2}
            dot={{ r: 4, fill: 'var(--chart-1)', stroke: 'var(--color-surface)', strokeWidth: 2 }}
            activeDot={{ r: 6, stroke: 'var(--color-surface)', strokeWidth: 2 }}
            isAnimationActive={!reducedMotion()}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Table view of a chart (also the accessible alternative). */
export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            {columns.map((c, i) => (
              <th key={c} scope="col" className={i === 0 ? 'py-2 text-start font-medium' : 'py-2 text-end font-medium'}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-b border-border last:border-b-0">
              {r.map((cell, ci) =>
                ci === 0 ? (
                  <th key={ci} scope="row" dir="auto" className="py-2 text-start font-medium text-foreground">
                    {cell}
                  </th>
                ) : (
                  <td key={ci} className="tabular py-2 text-end text-foreground">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
