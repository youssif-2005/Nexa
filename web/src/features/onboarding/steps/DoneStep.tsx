import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleDashed, PartyPopper, Pencil } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { formatNumber, type Lang } from '@/lib/format';
import { api } from '@/api/client';
import { queryKeys } from '@/api/hooks';
import type { BrandKit, BusinessProfile, BusinessType } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { BrandSurface } from '@/components/ui/BrandSurface';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';
import { StepShell } from '../parts';
import { STEPS, useOnboarding } from '../store';
import { BrandLogo } from '../BrandLogo';

/** Builds the Brand Kit and Business Profile models from the draft. */
function useFinalModels(): { brand: BrandKit; business: BusinessProfile } | null {
  const { t } = useTranslation();
  const { business: b, brand, identity, audience, competitors } = useOnboarding();
  if (!brand.colors || !brand.tone || !b.type || !b.offering) return null;
  const words = identity.path === 'new' ? identity.questionnaire.words.filter((w) => w.trim()) : [];
  const ageMin = Number(audience.ageMin) || 18;
  const ageMax = Number(audience.ageMax) || 45;
  return {
    brand: {
      brand_name: b.name,
      business_type: b.type as BusinessType,
      colors: brand.colors,
      fonts: { heading: brand.fonts?.heading ?? 'Readex Pro', body: brand.fonts?.body ?? 'IBM Plex Sans Arabic' },
      tone: brand.tone,
      language: brand.language,
      style: [...brand.styleTags.map((s) => t(`onboarding.styleTags.${s}`)), ...words].join(', '),
      logo_url: brand.logo,
    },
    business: {
      name: b.name,
      type: b.type as BusinessType,
      description: b.description,
      city: b.city,
      offering: b.offering as BusinessProfile['offering'],
      website: b.website || undefined,
      audience: { ageRange: [ageMin, ageMax], interests: audience.interests, area: audience.area },
      goal: audience.goal || 'sales',
      monthlyBudget: audience.budget ? Number(audience.budget) : undefined,
      competitors: competitors.filter((c) => c.trim()),
    },
  };
}

export function DoneStep() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { brand, business, audience, telegram, files, competitors, goTo, setIdentity } = useOnboarding();
  const setOnboardingComplete = useSessionStore((s) => s.setOnboardingComplete);
  const models = useFinalModels();
  const [saving, setSaving] = useState(false);
  const competitorCount = competitors.filter((c) => c.trim()).length;
  const readyFiles = files.filter((f) => f.status === 'ready').length;

  const finish = async () => {
    if (!models) return goTo(0);
    setSaving(true);
    await api.onboarding.complete(models.brand, models.business, { telegram: telegram.connected, files: files.filter((f) => f.status === 'ready') });
    // A new account starts with fresh server data (credits, posts, dashboard).
    queryClient.removeQueries();
    await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.brand }), queryClient.invalidateQueries({ queryKey: queryKeys.business })]);
    setOnboardingComplete(true);
    navigate('/app', { replace: true });
  };

  const editStep = (id: (typeof STEPS)[number]) => {
    if (id === 'identity') setIdentity({ stage: 'review' });
    goTo(STEPS.indexOf(id));
  };

  // "Finish later" is based on what is still empty, not on which buttons were pressed.
  const audienceEmpty = !audience.goal && !audience.area && !audience.ageMin && !audience.ageMax && audience.interests.length === 0;
  const pendingSkipped = STEPS.filter(
    (s) =>
      (s === 'audience' && audienceEmpty) ||
      (s === 'competitors' && competitorCount === 0) ||
      (s === 'connect' && !telegram.connected) ||
      (s === 'data' && readyFiles === 0),
  );

  return (
    <StepShell title={<Trans i18nKey="onboarding.done.title" values={{ name: business.name }} components={{ name: <bdi /> }} />} subtitle={t('onboarding.done.subtitle')}>
      <div className="flex flex-col gap-6">
        <span className="grid size-14 place-items-center rounded-full bg-success-soft text-on-success-soft" aria-hidden>
          <PartyPopper className="size-7" />
        </span>

        {brand.colors && (
          <Card className="p-0">
            <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3">
              <h2 className="font-semibold text-foreground">{t('onboarding.done.brandKit')}</h2>
              <Button variant="ghost" size="sm" onClick={() => editStep('identity')}>
                <Pencil className="size-4" aria-hidden />
                {t('onboarding.done.edit')}
              </Button>
            </div>
            <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
              <BrandSurface colors={brand.colors} className="grid size-28 shrink-0 place-items-center overflow-hidden rounded-xl border border-border" style={{ background: 'var(--brand-secondary)' }}>
                <BrandLogo logo={brand.logo} name={business.name} alt={t('onboarding.identity.upload.logoAlt', { name: business.name })} className="size-full p-3" />
              </BrandSurface>
              <dl className="grid flex-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{t('onboarding.identity.review.colors')}</dt>
                  <dd className="mt-1 flex gap-1.5">
                    <BrandSurface colors={brand.colors} className="flex gap-1.5">
                      {(['primary', 'secondary', 'accent'] as const).map((k) => (
                        <span key={k} className="size-7 rounded-full border border-border" style={{ background: `var(--brand-${k})` }} title={brand.colors![k]} aria-label={`${t(`onboarding.identity.review.colorRoles.${k}`)} ${brand.colors![k]}`} role="img" />
                      ))}
                    </BrandSurface>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('onboarding.identity.review.tone')}</dt>
                  <dd className="mt-1 font-medium text-foreground">{brand.tone && t(`onboarding.tones.${brand.tone}`)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('onboarding.identity.review.language')}</dt>
                  <dd className="mt-1 font-medium text-foreground">{t(`onboarding.languages.${brand.language}`)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('onboarding.identity.review.fonts')}</dt>
                  <dd className="ltr-run mt-1 font-medium text-foreground">{brand.fonts ? `${brand.fonts.heading} / ${brand.fonts.body}` : ''}</dd>
                </div>
                {brand.styleTags.length > 0 && (
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">{t('onboarding.identity.review.style')}</dt>
                    <dd className="mt-1 font-medium text-foreground">{new Intl.ListFormat(lang, { type: 'unit' }).format(brand.styleTags.map((s) => t(`onboarding.styleTags.${s}`)))}</dd>
                  </div>
                )}
              </dl>
            </div>
          </Card>
        )}

        <ul className="flex flex-col gap-2 text-foreground">
          {telegram.connected && (
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" aria-hidden />
              {t('onboarding.done.connectedTelegram')}
            </li>
          )}
          {competitorCount > 0 && (
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" aria-hidden />
              {t('onboarding.done.competitorsCount', { n: formatNumber(competitorCount, lang) })}
            </li>
          )}
          {readyFiles > 0 && (
            <li className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" aria-hidden />
              {t('onboarding.done.filesCount', { n: formatNumber(readyFiles, lang) })}
            </li>
          )}
        </ul>

        {pendingSkipped.length > 0 && (
          <Card className="bg-surface-2 p-5 shadow-none">
            <h2 className="font-semibold text-foreground">{t('onboarding.done.skippedTitle')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('onboarding.done.skippedBody')}</p>
            <ul className="mt-3 flex flex-col gap-1">
              {pendingSkipped.map((id) => (
                <li key={id}>
                  <Button variant="ghost" size="sm" className="-ms-3" onClick={() => editStep(id)}>
                    <CircleDashed className="size-4 text-muted-foreground" aria-hidden />
                    {t(`onboarding.steps.${id}`)}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Button
          size="lg"
          className="self-start"
          loading={saving}
          onClick={() =>
            void finish().catch(() => {
              setSaving(false);
              toast({ tone: 'error', title: t('states.errorTitle') });
            })
          }
        >
          {t(saving ? 'onboarding.done.saving' : 'onboarding.done.cta')}
        </Button>
      </div>
    </StepShell>
  );
}
