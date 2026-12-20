import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import { useSales } from '@/api/hooks';
import { formatCurrency, formatNumber, type Lang } from '@/lib/format';
import { Card, CardHeader } from '@/components/ui/Card';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';

const series = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

/** Chart colors come from --chart-* tokens; in RTL the Y axis moves to the right. */
export function ChartDemo() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const rtl = lang === 'ar';
  const { data, isLoading } = useSales();

  return (
    <Card>
      <CardHeader title={t('styleguide.demo.chartTitle')} />
      {isLoading || !data ? (
        <LoadingRegion>
          <Skeleton className="h-64 w-full" />
        </LoadingRegion>
      ) : (
        <div className="h-64" role="img" aria-label={`${t('styleguide.demo.chartTitle')}: ${data.map((d) => `${d.product} ${formatCurrency(d.revenue, lang)}`).join('، ')}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="product" reversed={rtl} tick={{ fill: 'var(--chart-axis)', fontSize: 13 }} axisLine={{ stroke: 'var(--chart-grid)' }} tickLine={false} />
              <YAxis
                orientation={rtl ? 'right' : 'left'}
                tickFormatter={(v: number) => formatNumber(v, lang, { notation: 'compact' })}
                tick={{ fill: 'var(--chart-axis)', fontSize: 13 }}
                axisLine={false}
                tickLine={false}
                width={64}
              />
              <Tooltip
                cursor={{ fill: 'var(--color-surface-2)' }}
                formatter={(v) => [formatCurrency(Number(v), lang), t('styleguide.demo.chartRevenue')]}
                contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', color: 'var(--color-foreground)' }}
                labelStyle={{ color: 'var(--color-foreground)', fontWeight: 600 }}
              />
              <Bar dataKey="revenue" radius={[6, 6, 0, 0]} isAnimationActive={!window.matchMedia('(prefers-reduced-motion: reduce)').matches}>
                {data.map((d, i) => (
                  <Cell key={d.product} fill={series[i % series.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
