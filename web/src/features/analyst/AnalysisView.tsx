import { useState, type ReactNode } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, FileText, MessageSquareText, Sparkles, Table2, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatNumber, formatPercent, type Lang } from '@/lib/format';
import type { FileAnalysis, InsightKind, UploadedFile } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ColumnChart, DataTable, HBarChart, TrendChart } from '@/components/charts/Charts';

export function useLang() {
  const { i18n } = useTranslation();
  return i18n.language as Lang;
}

/** Weekday name for 0 = Sunday ... 6 = Saturday. */
export function weekdayName(day: number, lang: Lang, width: 'long' | 'short' = 'long') {
  // 2026-11-01 is a Sunday.
  return formatDate(new Date(2026, 10, 1 + day), lang, { weekday: width });
}

export const monthName = (month: string, lang: Lang, width: 'long' | 'short' = 'short') => formatDate(`${month}-01T00:00:00`, lang, { month: width });

/** Translation params with numbers already formatted for the current language. */
export function useInsightParams() {
  const lang = useLang();
  return (kind: InsightKind | string, params: Record<string, string | number>) => {
    const out: Record<string, string | number> = { ...params };
    if (typeof params.share === 'number') out.share = formatPercent(params.share, lang);
    if (typeof params.growth === 'number') out.growth = formatPercent(params.growth, lang);
    if (typeof params.revenue === 'number') out.revenue = formatCurrency(params.revenue, lang);
    if (typeof params.units === 'number') out.units = formatNumber(params.units, lang);
    if (typeof params.orders === 'number') out.orders = formatNumber(params.orders, lang);
    if (typeof params.responses === 'number') out.responses = formatNumber(params.responses, lang);
    if (typeof params.day === 'number') out.day = weekdayName(params.day, lang);
    // Customer words (product names, topics) are isolated so they never flip the sentence direction.
    for (const k of ['product', 'topic', 'request']) if (typeof out[k] === 'string') out[k] = `\u2068${out[k]}\u2069`;
    void kind;
    return out;
  };
}

function Metric({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon: ReactNode }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <span className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        {label}
        <span aria-hidden>{icon}</span>
      </span>
      <span className="tabular truncate font-heading text-2xl font-bold text-foreground">
        <bdi>{value}</bdi>
      </span>
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
    </Card>
  );
}

/** A chart with its one-line summary, a table view and "explain this chart". */
function ChartCard({ id, title, summary, chart, table, onExplain }: { id: string; title: string; summary: string; chart: ReactNode; table: ReactNode; onExplain: () => void }) {
  const { t } = useTranslation();
  const [asTable, setAsTable] = useState(false);
  return (
    <section aria-labelledby={id} className="flex flex-col rounded-lg border border-border bg-surface p-5 shadow-sm">
      <h3 id={id} className="font-semibold text-foreground">
        {title}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
      <div className="mt-4 flex-1">{asTable ? table : <figure aria-label={title}>{chart}</figure>}</div>
      <div className="mt-3 flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" onClick={onExplain}>
          <Sparkles className="size-4 text-accent-text" aria-hidden />
          {t('analyst.charts.explain')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
          {asTable ? <BarChart3 className="size-4" aria-hidden /> : <Table2 className="size-4" aria-hidden />}
          {t(asTable ? 'analyst.charts.showChart' : 'analyst.charts.showTable')}
        </Button>
      </div>
    </section>
  );
}

function Insights({ analysis }: { analysis: FileAnalysis }) {
  const { t } = useTranslation();
  const params = useInsightParams();
  return (
    <section aria-labelledby="insights-title">
      <h2 id="insights-title" className="mb-3 text-lg font-semibold text-foreground">
        {t('analyst.insights.title')}
      </h2>
      <ul className="grid gap-3 @2xl:grid-cols-2">
        {analysis.insights.map((ins) => (
          <li key={ins.kind} className={cn('flex items-start gap-3 rounded-lg border p-4', ins.tone === 'positive' ? 'border-border bg-surface' : 'border-warning bg-warning-soft')}>
            {ins.tone === 'positive' ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />}
            <div className="min-w-0">
              <p className={cn('text-sm font-medium', ins.tone === 'positive' ? 'text-success' : 'text-on-warning-soft')}>{t(`analyst.insights.${ins.tone}`)}</p>
              <p className="text-foreground">{t(`analyst.insights.${ins.kind}`, params(ins.kind, ins.params))}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AnalysisView({ file, analysis, onExplain }: { file: UploadedFile; analysis: FileAnalysis; onExplain: (title: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const params = useInsightParams();

  if (analysis.kind === 'document') {
    const d = analysis.document!;
    const praise = analysis.insights.find((i) => i.kind === 'doc_praise')?.params.topic ?? '';
    const request = analysis.insights.find((i) => i.kind === 'doc_request')?.params.request ?? '';
    const iso = (v: string | number) => `\u2068${v}\u2069`;
    return (
      <div className="@container flex flex-col gap-6">
        <SummaryCard rows={analysis.rows} text={t('analyst.summary.document', { responses: formatNumber(d.responses, lang), pages: formatNumber(d.pages, lang), topic: iso(praise), request: iso(request) })} />
        <div className="grid grid-cols-2 gap-3">
          <Metric label={t('analyst.metrics.responses')} value={formatNumber(d.responses, lang)} icon={<MessageSquareText className="size-5" />} />
          <Metric label={t('analyst.metrics.pages')} value={formatNumber(d.pages, lang)} icon={<FileText className="size-5" />} />
        </div>
        <Insights analysis={analysis} />
      </div>
    );
  }

  const m = analysis.metrics!;
  const products = analysis.byProduct!;
  const months = analysis.byMonth!;
  const days = analysis.byWeekday!;
  const bestMonth = [...months].sort((a, b) => b.revenue - a.revenue)[0];
  const bestDay = [...days].sort((a, b) => b.orders - a.orders)[0];
  const lastMonth = months[months.length - 1].month;
  const titles = {
    products: t('analyst.charts.products.title'),
    months: t('analyst.charts.months.title'),
    weekdays: t('analyst.charts.weekdays.title'),
  };

  return (
    <div className="@container flex flex-col gap-6">
      <SummaryCard
        rows={analysis.rows}
        text={t('analyst.summary.sales', {
          month: monthName(lastMonth, lang, 'long'),
          revenue: formatCurrency(m.revenue, lang),
          orders: formatNumber(m.orders, lang),
          product: `\u2068${m.topProduct}\u2069`,
          growth: formatPercent(m.growth, lang),
        })}
        fileName={file.name}
      />

      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <Metric label={t('analyst.metrics.revenue')} value={formatCurrency(m.revenue, lang)} icon={<BarChart3 className="size-5" />} />
        <Metric label={t('analyst.metrics.orders')} value={formatNumber(m.orders, lang)} icon={<Table2 className="size-5" />} />
        <Metric label={t('analyst.metrics.avgOrder')} value={formatCurrency(m.avgOrder, lang)} icon={<TrendingUp className="size-5" />} />
        <Metric
          label={t('analyst.metrics.topProduct')}
          value={m.topProduct}
          icon={<Sparkles className="size-5" />}
          hint={
            <span className="text-success">
              {t('analyst.metrics.growthVs', { growth: `${m.growth >= 0 ? '+' : ''}${formatPercent(m.growth, lang)}` })}
            </span>
          }
        />
      </div>

      <div className="grid gap-4 @4xl:grid-cols-2">
        <ChartCard
          id="chart-products"
          title={titles.products}
          summary={t('analyst.charts.products.summary', params('top_product', { product: products[0].product, share: products[0].revenue / m.revenue }))}
          onExplain={() => onExplain(titles.products)}
          chart={<HBarChart data={products.map((p) => ({ label: p.product, value: p.revenue }))} format="currency" seriesName={t('analyst.charts.revenue')} />}
          table={
            <DataTable
              caption={titles.products}
              columns={[t('analyst.charts.product'), t('analyst.charts.units'), t('analyst.charts.revenue'), t('analyst.charts.share')]}
              rows={products.map((p) => [p.product, formatNumber(p.units, lang), formatCurrency(p.revenue, lang), formatPercent(p.revenue / m.revenue, lang)])}
            />
          }
        />
        <ChartCard
          id="chart-months"
          title={titles.months}
          summary={t('analyst.charts.months.summary', { month: monthName(bestMonth.month, lang, 'long') })}
          onExplain={() => onExplain(titles.months)}
          chart={<TrendChart data={months.map((p) => ({ label: monthName(p.month, lang), value: p.revenue }))} format="currency" seriesName={t('analyst.charts.revenue')} />}
          table={
            <DataTable
              caption={titles.months}
              columns={[t('analyst.charts.month'), t('analyst.charts.revenue')]}
              rows={months.map((p) => [monthName(p.month, lang, 'long'), formatCurrency(p.revenue, lang)])}
            />
          }
        />
        <ChartCard
          id="chart-weekdays"
          title={titles.weekdays}
          summary={t('analyst.charts.weekdays.summary', { day: weekdayName(bestDay.day, lang) })}
          onExplain={() => onExplain(titles.weekdays)}
          chart={<ColumnChart data={days.map((d) => ({ label: weekdayName(d.day, lang, 'short'), value: d.orders }))} format="count" seriesName={t('analyst.charts.orders')} />}
          table={
            <DataTable
              caption={titles.weekdays}
              columns={[t('analyst.charts.day'), t('analyst.charts.orders')]}
              rows={days.map((d) => [weekdayName(d.day, lang), formatNumber(d.orders, lang)])}
            />
          }
        />
        <div className="@4xl:self-start">
          <Insights analysis={analysis} />
        </div>
      </div>
    </div>
  );
}

function SummaryCard({ text, rows, fileName }: { text: string; rows: number; fileName?: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <section aria-labelledby="summary-title" className="rounded-lg border border-border bg-surface p-5 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="summary-title" className="text-lg font-semibold text-foreground">
          {t('analyst.summary.title')}
        </h2>
        <Badge tone="accent" icon={<Sparkles className="size-3.5" />}>
          {t('common.aiLabel')}
        </Badge>
      </div>
      <p className="text-lg leading-relaxed text-foreground">{text}</p>
      <p className="mt-2 text-sm text-muted-foreground">
        {t('analyst.summary.rows', { n: formatNumber(rows, lang) })}
        {fileName && (
          <>
            <span aria-hidden> · </span>
            <span className="ltr-run">{fileName}</span>
          </>
        )}
      </p>
    </section>
  );
}
