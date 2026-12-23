import { useState } from 'react';
import { CheckCircle2, LayoutTemplate, Lock, LockOpen, Pencil, Star, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatPercent } from '@/lib/format';
import { api } from '@/api/client';
import { ApiError } from '@/api/http';
import type { AdTemplate, AdTemplateValue, StyleState, TemplateBackgroundType, TemplateFrame, TemplateShadow } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { toast } from '@/stores/toast';
import { useLang } from '@/features/analyst/AnalysisView';
import { HexField, Row, Swatch } from './StyleReview';
import { errorText, useSetStyle } from './shared';

const BG_TYPES: Exclude<TemplateBackgroundType, 'not_analyzed'>[] = ['solid', 'gradient', 'pattern', 'photographic'];
const SHADOWS: TemplateShadow[] = ['none', 'soft', 'contact', 'hard'];
const FRAMES: TemplateFrame[] = ['none', 'border', 'rounded_border', 'corner_shapes', 'circle_behind_product', 'brush_stroke'];
const MARGINS = ['tight', 'normal', 'wide'] as const;

/** One Ad Template per old ad: how it is built, so new ads keep the same layout with the real product. */
export function TemplatesView({ state, onUploadMore }: { state: StyleState; onUploadMore: () => void }) {
  const { t } = useTranslation();
  const templates = state.profile?.templates ?? [];
  if (!templates.length)
    return (
      <Card>
        <EmptyState
          icon={<LayoutTemplate className="size-6" />}
          title={t('stylePage.templates.emptyTitle')}
          description={state.profile ? t('stylePage.templates.rerunBody') : t('stylePage.templates.emptyBody')}
          action={
            <Button onClick={onUploadMore}>
              <Upload className="size-4" aria-hidden />
              {t('stylePage.review.goUpload')}
            </Button>
          }
        />
      </Card>
    );
  const shots = new Map(state.screenshots.map((s) => [s.id, s]));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('stylePage.templates.help')}</p>
      <div className="grid gap-4 xl:grid-cols-2">
        {templates.map((tpl, i) => (
          <TemplateCard key={tpl.id} tpl={tpl} index={i + 1} artworkUrl={shots.get(tpl.screenshotId)?.artworkUrl ?? null} />
        ))}
      </div>
    </div>
  );
}

function SlotOverlay({ tpl, src }: { tpl: AdTemplate; src: string | null }) {
  const { t } = useTranslation();
  const v = tpl.value;
  const box = (b: { x: number; y: number; w: number; h: number }) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  return (
    <div dir="ltr" className="relative w-full overflow-hidden rounded-md border border-border bg-surface-2" style={{ aspectRatio: String(tpl.aspect || 1) }}>
      {src ? <img src={src} alt={t('stylePage.templates.artworkAlt')} className="absolute inset-0 size-full object-cover" /> : null}
      {v.productSlot && (
        <div className="absolute rounded-sm border-2 border-success bg-success-soft/40" style={box(v.productSlot)}>
          <span className="absolute start-0 top-0 rounded-ee-sm bg-success-soft px-1.5 text-xs font-semibold text-on-success-soft">{t('stylePage.templates.slot.product')}</span>
        </div>
      )}
      {v.textSlots.map((s, i) => (
        <div key={i} className="absolute rounded-sm border-2 border-dashed border-accent" style={box(s)}>
          <span className="absolute start-0 top-0 rounded-ee-sm bg-accent px-1.5 text-xs font-semibold text-on-accent">{t(`stylePage.templates.slot.${s.role}`)}</span>
        </div>
      ))}
      {v.logoSlot && (
        <div className="absolute rounded-sm border-2 border-dashed border-primary" style={box(v.logoSlot)}>
          <span className="absolute start-0 top-0 rounded-ee-sm bg-primary px-1.5 text-xs font-semibold text-on-primary">{t('stylePage.templates.slot.logo')}</span>
        </div>
      )}
    </div>
  );
}

function TemplateCard({ tpl, index, artworkUrl }: { tpl: AdTemplate; index: number; artworkUrl: string | null }) {
  const { t } = useTranslation();
  const lang = useLang();
  const setStyle = useSetStyle();
  const [draft, setDraft] = useState<AdTemplateValue | null>(null);
  const [busy, setBusy] = useState(false);
  const v = tpl.value;

  const run = async (change: Parameters<typeof api.style.template>[1], done: string) => {
    setBusy(true);
    try {
      setStyle(await api.style.template(tpl.id, change));
      setDraft(null);
      toast({ tone: 'success', title: done });
    } catch (e) {
      toast({ tone: 'error', title: e instanceof ApiError && e.code === 'validation' ? t('stylePage.errors.invalidValue') : errorText(e, t('stylePage.errors.generic')) });
    } finally {
      setBusy(false);
    }
  };

  const bg = v.background;
  const conf = tpl.overallConfidence;
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold text-foreground">{t('stylePage.templates.title', { n: index })}</h3>
        <div className="flex flex-wrap items-center gap-2">
          {tpl.pinned && (
            <Badge tone="accent" icon={<Star className="size-3.5" aria-hidden />}>
              {t('stylePage.templates.pinned')}
            </Badge>
          )}
          {tpl.locked && (
            <Badge tone="primary" icon={<Lock className="size-3.5" aria-hidden />}>
              {t('stylePage.review.locked')}
            </Badge>
          )}
          {conf != null && (
            <Badge tone={conf >= 0.75 ? 'success' : conf >= 0.5 ? 'info' : 'warning'}>
              {t('stylePage.templates.confidence')} <bdi className="tabular">{formatPercent(conf, lang)}</bdi>
            </Badge>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
        <SlotOverlay tpl={tpl} src={artworkUrl} />
        {draft ? (
          <TemplateEditor value={draft} onChange={setDraft} />
        ) : (
          <dl>
            <Row label={t('stylePage.templates.format')}>
              <bdi>{v.format === 'other' ? t('stylePage.values.format.other') : v.format}</bdi>
            </Row>
            <Row label={t('stylePage.templates.background')}>
              <span className="flex flex-wrap items-center justify-end gap-2">
                {t(`stylePage.templates.bg.${bg.type}`)}
                {bg.colors.map((c) => (
                  <Swatch key={c} hex={c} className="size-5" />
                ))}
              </span>
            </Row>
            <Row label={t('stylePage.templates.product')}>{v.productSlot ? t(`stylePage.templates.shadow.${v.productSlot.shadow}`) : t('stylePage.templates.noProduct')}</Row>
            <Row label={t('stylePage.templates.texts')}>{v.textSlots.length ? v.textSlots.map((s) => t(`stylePage.templates.slot.${s.role}`)).join('، ') : t('stylePage.templates.none')}</Row>
            <Row label={t('stylePage.templates.frame')}>{t(`stylePage.templates.frames.${v.frame}`)}</Row>
            <Row label={t('stylePage.templates.margins')}>{t(`stylePage.values.margins.${v.margins}`)}</Row>
          </dl>
        )}
      </div>

      {tpl.warnings.length > 0 && !draft && (
        <ul className="flex flex-col gap-1 text-sm">
          {tpl.warnings.map((w) => (
            <li key={w} className={cn('rounded-md px-3 py-2', w === 'approximate_background' ? 'bg-info-soft text-on-info-soft' : 'bg-warning-soft text-on-warning-soft')}>
              {t(`stylePage.templates.warn.${w}`)}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {draft ? (
          <>
            <Button size="sm" loading={busy} onClick={() => void run({ edits: { background: draft.background, productSlot: draft.productSlot, frame: draft.frame, margins: draft.margins } }, t('stylePage.review.savedLocked'))}>
              {t('stylePage.review.saveLock')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </Button>
          </>
        ) : (
          <>
            {!tpl.locked && (
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void run({ confirm: true }, t('stylePage.review.confirmedLocked'))}>
                <CheckCircle2 className="size-4" aria-hidden />
                {t('stylePage.review.confirm')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDraft(structuredClone(v))}>
              <Pencil className="size-4" aria-hidden />
              {t('stylePage.review.edit')}
            </Button>
            <Button size="sm" variant="ghost" aria-pressed={tpl.pinned} loading={busy} onClick={() => void run({ pinned: !tpl.pinned }, tpl.pinned ? t('stylePage.templates.unpinned') : t('stylePage.templates.pinnedDone'))}>
              <Star className="size-4" aria-hidden />
              {tpl.pinned ? t('stylePage.templates.unpin') : t('stylePage.templates.pin')}
            </Button>
            {tpl.locked && (
              <Button size="sm" variant="ghost" loading={busy} onClick={() => void run({ unlock: true }, t('stylePage.review.unlocked'))}>
                <LockOpen className="size-4" aria-hidden />
                {t('stylePage.review.unlock')}
              </Button>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function TemplateEditor({ value, onChange }: { value: AdTemplateValue; onChange: (v: AdTemplateValue) => void }) {
  const { t } = useTranslation();
  const bg = value.background;
  const type = bg.type === 'not_analyzed' ? 'solid' : bg.type;
  const colors = bg.colors.length ? bg.colors : [];
  const need = type === 'gradient' ? 2 : 1;
  const setBg = (patch: Partial<AdTemplateValue['background']>) => {
    const next = { ...bg, type, ...patch };
    next.approximate = next.type === 'photographic' || next.type === 'pattern';
    onChange({ ...value, background: next });
  };
  const setColor = (i: number, c: string) => {
    const list = [...colors];
    list[i] = c;
    setBg({ colors: list.filter(Boolean) });
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label={t('stylePage.templates.background')}>
        {(a) => (
          <Select
            {...a}
            value={type}
            onValueChange={(v) => {
              const nt = v as AdTemplateValue['background']['type'];
              const base = colors.length ? colors : [];
              setBg({ type: nt, colors: nt === 'gradient' ? [base[0] ?? '', base[1] ?? base[0] ?? ''].filter(Boolean) : base.slice(0, 1), angle: nt === 'gradient' ? (bg.angle ?? 90) : null });
            }}
            options={BG_TYPES.map((b) => ({ value: b, label: t(`stylePage.templates.bg.${b}`) }))}
          />
        )}
      </Field>
      {Array.from({ length: need }, (_, i) => (
        <HexField key={i} label={t(need > 1 ? 'stylePage.templates.colorN' : 'stylePage.templates.color', { n: i + 1 })} value={colors[i] ?? ''} onChange={(c) => setColor(i, c)} />
      ))}
      {value.productSlot && (
        <Field label={t('stylePage.templates.shadowLabel')} help={t('stylePage.templates.moveHint')}>
          {(a) => (
            <Select
              {...a}
              value={value.productSlot!.shadow}
              onValueChange={(s) => onChange({ ...value, productSlot: { ...value.productSlot!, shadow: s as TemplateShadow } })}
              options={SHADOWS.map((s) => ({ value: s, label: t(`stylePage.templates.shadow.${s}`) }))}
            />
          )}
        </Field>
      )}
      <Field label={t('stylePage.templates.frame')}>
        {(a) => <Select {...a} value={value.frame} onValueChange={(f) => onChange({ ...value, frame: f as TemplateFrame })} options={FRAMES.map((f) => ({ value: f, label: t(`stylePage.templates.frames.${f}`) }))} />}
      </Field>
      <Field label={t('stylePage.templates.margins')}>
        {(a) => <Select {...a} value={value.margins} onValueChange={(m) => onChange({ ...value, margins: m as AdTemplateValue['margins'] })} options={MARGINS.map((m) => ({ value: m, label: t(`stylePage.values.margins.${m}`) }))} />}
      </Field>
    </div>
  );
}
