import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Coins, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import { useTopicIdeas } from '@/api/hooks';
import type { BrandKit, StyleDefaults, ContentBrief, ContentGoal, ContentLanguage, ContentPlatform, Tone } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { Field } from '@/components/ui/Field';
import { Textarea } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useLang } from '@/features/analyst/AnalysisView';

export const TOPIC_MAX = 120;

interface BriefFormProps {
  brief: ContentBrief;
  onChange: (b: ContentBrief) => void;
  onSubmit: () => void;
  brand?: BrandKit;
  cost: number;
  creditsLeft?: number;
  busy: boolean;
  error?: string;
  /** Settings learned from the owner's old posts (marked on screen). */
  learned?: StyleDefaults['content'];
}

/** The shared brief: what to promote, where, why, and how it should sound. */
export function BriefForm({ brief, onChange, onSubmit, brand, cost, creditsLeft, busy, error, learned }: BriefFormProps) {
  const { t } = useTranslation();
  const lang = useLang();
  const ideas = useTopicIdeas();
  const set = <K extends keyof ContentBrief>(key: K, value: ContentBrief[K]) => onChange({ ...brief, [key]: value });
  const notEnough = creditsLeft !== undefined && creditsLeft < cost;
  const fromBrand = (v: string, brandValue?: string, learnedValue?: string) =>
    v === learnedValue ? ` (${t('content.brief.fromPosts')})` : v === brandValue ? ` (${t('content.brief.fromBrand')})` : '';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label={t('content.brief.title')}>
      <Field label={t('content.brief.topic')} help={t('content.brief.topicHelp')} error={error} required>
        {(c) => (
          <Textarea {...c} dir="auto" rows={3} maxLength={TOPIC_MAX + 20} placeholder={t('content.brief.topicPlaceholder')} value={brief.topic} onChange={(e) => set('topic', e.target.value)} />
        )}
      </Field>
      {ideas.data && ideas.data.length > 0 && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-sm text-muted-foreground">{t('content.brief.ideas')}:</span>
          {ideas.data.map((idea) => (
            <button
              key={idea}
              type="button"
              dir="auto"
              onClick={() => set('topic', idea)}
              className="transition-ui min-h-9 rounded-full border border-border bg-surface px-3 text-sm text-foreground hover:bg-surface-2 pointer-coarse:min-h-11"
            >
              {idea}
            </button>
          ))}
        </div>
      )}

      <ChoiceGroup
        legend={t('content.brief.platform')}
        value={brief.platform}
        onChange={(v) => set('platform', v as ContentPlatform)}
        options={(['instagram', 'facebook', 'telegram'] as const).map((p) => ({ value: p, label: t(`platforms.${p}`) }))}
      />

      <Field label={t('content.brief.goal')}>
        {(c) => (
          <Select
            {...c}
            value={brief.goal}
            onValueChange={(v) => set('goal', v as ContentGoal)}
            options={(['sales', 'followers', 'messages', 'awareness'] as const).map((g) => ({ value: g, label: t(`onboarding.audience.goals.${g}`) }))}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <Field label={t('content.brief.tone')}>
          {(c) => (
            <Select
              {...c}
              value={brief.tone}
              onValueChange={(v) => set('tone', v as Tone)}
              options={(['friendly', 'youthful', 'formal', 'premium'] as const).map((v) => ({ value: v, label: t(`onboarding.tones.${v}`) + fromBrand(v, brand?.tone, learned?.tone) }))}
            />
          )}
        </Field>
        <Field label={t('content.brief.language')}>
          {(c) => (
            <Select
              {...c}
              value={brief.language}
              onValueChange={(v) => set('language', v as ContentLanguage)}
              options={(['egyptian', 'msa', 'english'] as const).map((v) => ({ value: v, label: t(`onboarding.languages.${v}`) + fromBrand(v, brand?.language, learned?.language) }))}
            />
          )}
        </Field>
      </div>

      <div className="flex flex-col gap-2">
        <Button type="submit" variant="ai" block loading={busy} disabled={notEnough}>
          <Sparkles className="size-4" aria-hidden />
          {t('content.generateCost', { cost: t('common.creditCost', { count: cost }) })}
        </Button>
        {notEnough ? (
          <p className="flex flex-wrap items-center gap-x-2 rounded-md bg-warning-soft p-3 text-sm text-on-warning-soft">
            {t('content.notEnough')}
            <Link to="/app/settings?tab=billing" className="font-semibold underline">
              {t('content.upgrade')}
            </Link>
          </p>
        ) : (
          creditsLeft !== undefined && (
            <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
              <Coins className="size-4" aria-hidden />
              {t('content.creditsLeft', { n: formatNumber(creditsLeft, lang) })}
            </p>
          )
        )}
      </div>
    </form>
  );
}
