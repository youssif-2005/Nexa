import type { TFunction } from 'i18next';
import type { BrandKit, BusinessProfile, BusinessType } from '@/api/types';
import type { useOnboarding } from './store';

type Draft = Pick<ReturnType<typeof useOnboarding.getState>, 'business' | 'brand' | 'identity' | 'audience' | 'competitors'>;

/** Builds the Brand Kit and Business Profile models from the draft. */
export function finalModels({ business: b, brand, identity, audience, competitors }: Draft, t: TFunction): { brand: BrandKit; business: BusinessProfile } | null {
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
