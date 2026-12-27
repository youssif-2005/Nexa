import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { BrandColors, BusinessProfile, BusinessType, ContentLanguage, FontPairing, Tone, UploadedFile } from '@/api/types';

/**
 * Onboarding draft. Saved to local storage on every change, so a refresh never loses answers.
 * When the real backend exists, this is where the draft is loaded from / saved to the API.
 */

export type StepId = 'business' | 'identity' | 'audience' | 'competitors' | 'connect' | 'data' | 'done';
// Only what MINTA needs to write and design well. Competitors, accounts and data files are asked for later, from
// the setup list on the home page, next to the tool that uses them.
export const STEPS: readonly StepId[] = ['business', 'identity', 'audience', 'done'];
/** Steps 1 and 2 are required; the rest can be skipped and finished later from the dashboard. */
export const REQUIRED_STEPS: StepId[] = ['business', 'identity'];

export type IdentityStage = 'choose' | 'upload' | 'analyzing' | 'questionnaire' | 'building' | 'pick' | 'review';
export type LogoStyle = 'monogram' | 'wordmark' | 'badge';

export interface BusinessDraft {
  name: string;
  type: BusinessType | '';
  description: string;
  city: string;
  offering: BusinessProfile['offering'] | '';
  website: string;
}

export interface BrandDraft {
  colors: BrandColors | null;
  fonts: FontPairing | null;
  tone: Tone | null;
  language: ContentLanguage;
  styleTags: string[];
  /** A data URL of the uploaded logo, or "generated:<style>" for an AI placeholder logo. */
  logo: string;
}

export interface IdentityDraft {
  path: 'existing' | 'new' | null;
  stage: IdentityStage;
  /** Names of extra materials (product photos, old posts); files themselves are not kept in the draft. */
  materials: string[];
  /** True if the logo analysis could not read colors, so the review asks for manual colors. */
  lowConfidence: boolean;
  /** Set when the user chose to pick colors by hand instead of the analysis. */
  manual: boolean;
  questionnaire: { description: string; words: [string, string, string]; likes: string };
  proposal: { logos: LogoStyle[]; palettes: BrandColors[]; fonts: FontPairing[] } | null;
}

export interface AudienceDraft {
  ageMin: string;
  ageMax: string;
  interests: string[];
  area: string;
  goal: BusinessProfile['goal'] | '';
  budget: string;
}

interface OnboardingState {
  step: number;
  /** Furthest step reached (the stepper lets the user jump back up to here). */
  reached: number;
  skipped: StepId[];
  business: BusinessDraft;
  identity: IdentityDraft;
  brand: BrandDraft;
  audience: AudienceDraft;
  competitors: string[];
  telegram: { connected: boolean; botName?: string };
  files: UploadedFile[];
  goTo: (step: number) => void;
  next: (opts?: { skipped?: boolean }) => void;
  back: () => void;
  setBusiness: (b: Partial<BusinessDraft>) => void;
  setIdentity: (i: Partial<IdentityDraft>) => void;
  setBrand: (b: Partial<BrandDraft>) => void;
  setAudience: (a: Partial<AudienceDraft>) => void;
  setCompetitors: (c: string[]) => void;
  setTelegram: (t: OnboardingState['telegram']) => void;
  setFiles: (update: (files: UploadedFile[]) => UploadedFile[]) => void;
  reset: () => void;
}

const initial = {
  step: 0,
  reached: 0,
  skipped: [] as StepId[],
  business: { name: '', type: '', description: '', city: '', offering: '', website: '' } as BusinessDraft,
  identity: {
    path: null,
    stage: 'choose',
    materials: [],
    lowConfidence: false,
    manual: false,
    questionnaire: { description: '', words: ['', '', ''], likes: '' },
    proposal: null,
  } as IdentityDraft,
  brand: { colors: null, fonts: null, tone: null, language: 'egyptian', styleTags: [], logo: '' } as BrandDraft,
  audience: { ageMin: '', ageMax: '', interests: [], area: '', goal: '', budget: '' } as AudienceDraft,
  competitors: ['', ''],
  telegram: { connected: false },
  files: [] as UploadedFile[],
};

export const useOnboarding = create<OnboardingState>()(
  persist(
    (set, get) => ({
      ...initial,
      goTo: (step) => set({ step: Math.min(step, get().reached) }),
      next: (opts) => {
        const { step, skipped, reached } = get();
        const id = STEPS[step];
        const last = STEPS.length - 1;
        // After the summary was reached once, finishing an edit returns straight to it.
        const nextStep = reached === last ? last : Math.min(step + 1, last);
        set({
          step: nextStep,
          reached: Math.max(reached, nextStep),
          skipped: opts?.skipped ? [...new Set([...skipped, id])] : skipped.filter((s) => s !== id),
        });
      },
      back: () => set({ step: Math.max(0, get().step - 1) }),
      setBusiness: (b) => set({ business: { ...get().business, ...b } }),
      setIdentity: (i) => set({ identity: { ...get().identity, ...i } }),
      setBrand: (b) => set({ brand: { ...get().brand, ...b } }),
      setAudience: (a) => set({ audience: { ...get().audience, ...a } }),
      setCompetitors: (competitors) => set({ competitors }),
      setTelegram: (telegram) => set({ telegram }),
      setFiles: (update) => set({ files: update(get().files) }),
      reset: () => set(initial),
    }),
    {
      name: 'nexa-onboarding',
      version: 2,
      // Drafts saved when there were seven steps: keep the answers, and land on a step that still exists.
      migrate: (saved) => {
        const old = saved as OnboardingState;
        const last = STEPS.length - 1;
        return { ...old, step: Math.min(old.step ?? 0, last), reached: Math.min(old.reached ?? 0, last) };
      },
    },
  ),
);
