import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { queryClient } from '@/app/queryClient';
import { errorText } from '@/app/apiErrors';
import { api, ApiError } from '@/api/client';
import { queryKeys } from '@/api/hooks';
import { useSessionStore } from '@/stores/session';
import type { BrandKit, BusinessProfile, ContentPlatform, ContentVariant, GeneratedImage, Product, StyleDefaults } from '@/api/types';

/**
 * One post, from the idea to the schedule. Every version of the "new post" screen draws this same state, so the
 * owner never loses the text when choosing a picture, or the picture when changing the text.
 */
export type WhenMode = 'best' | 'now' | 'custom';
type Work = 'idle' | 'busy' | 'failed';

export interface PostResult {
  kind: 'scheduled' | 'now' | 'draft';
  at: string;
}

interface Draft {
  topic: string;
  productId?: string;
  variants: ContentVariant[];
  variantId?: string;
  /** Exactly what will be published. */
  text: string;
  /** The pictures offered in this session, newest first. */
  offers: GeneratedImage[];
  imageId?: string;
  /** The owner said "no picture", so the picture step counts as done. */
  noImage: boolean;
  when: WhenMode;
  /** Local date and time for "custom". */
  date: string;
  time: string;
  result?: PostResult;
}

interface ComposerState extends Draft {
  /** Changes with every new draft, so the page opens on the step that draft needs. */
  draftId: number;
  writing: Work;
  drawing: Work;
  saving: boolean;
  textError?: string;
  imageError?: string;
  set: (patch: Partial<Draft>) => void;
  start: (patch?: Partial<Draft>) => void;
  pickVariant: (v: ContentVariant) => void;
  pickProduct: (p?: Product) => void;
  write: () => Promise<boolean>;
  design: () => Promise<boolean>;
  drawWithAi: () => Promise<boolean>;
  addHashtags: () => Promise<void>;
  finish: (mode: 'publish' | 'draft', platforms: ContentPlatform[]) => Promise<boolean>;
}

const empty: Draft = { topic: '', productId: undefined, variants: [], variantId: undefined, text: '', offers: [], imageId: undefined, noImage: false, when: 'best', date: '', time: '19:00', result: undefined };

export const TOPIC_LIMIT = 120;
export const variantText = (v: ContentVariant) => [v.text, v.hashtags.map((h) => `#${h}`).join(' ')].filter(Boolean).join('\n\n');

const pad = (n: number) => String(n).padStart(2, '0');
export const toDateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toTimeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Next Thursday 7 PM: the same general suggestion the scheduler gives (not measured from this audience yet). */
export function bestSlot() {
  const d = new Date();
  d.setDate(d.getDate() + ((4 - d.getDay() + 7) % 7 || 7));
  d.setHours(19, 0, 0, 0);
  return d;
}

export function whenDate(s: Pick<Draft, 'when' | 'date' | 'time'>): Date {
  if (s.when === 'now') return new Date(Date.now() + 60_000);
  if (s.when === 'best') return bestSlot();
  return new Date(`${s.date}T${s.time}`);
}

/** Which steps are done. `idea` counts once there is text too (the owner may write it alone). */
export function progress(s: Draft) {
  const text = !!s.text.trim();
  return { idea: !!s.topic.trim() || text, text, image: !!s.imageId || s.noImage, when: s.when !== 'custom' || whenDate(s).getTime() > Date.now() };
}

let run = 0;

export const useComposer = create<ComposerState>()(
  persist(
    (set, get) => ({
      ...empty,
      draftId: 0,
      writing: 'idle',
      drawing: 'idle',
      saving: false,
      set: (patch) => set({ ...patch, ...('text' in patch ? { textError: undefined } : {}) }),
      start: (patch) => {
        run += 1;
        set({ ...empty, draftId: run, writing: 'idle', drawing: 'idle', textError: undefined, imageError: undefined, ...patch });
      },
      pickVariant: (v) => set({ variantId: v.id, text: variantText(v), textError: undefined }),
      pickProduct: (p) => {
        const old = queryClient.getQueryData<Product[]>(['products'])?.find((x) => x.id === get().productId);
        const untouched = !get().topic.trim() || get().topic === old?.name;
        set({ productId: p?.id, ...(untouched ? { topic: p?.name ?? '' } : {}) });
      },
      write: async () => {
        const topic = get().topic.trim().slice(0, TOPIC_LIMIT);
        if (!topic || get().writing === 'busy') return false;
        const mine = run;
        set({ writing: 'busy', textError: undefined });
        const learned = queryClient.getQueryData<StyleDefaults>(['style-defaults'])?.content;
        const brand = queryClient.getQueryData<BrandKit>(queryKeys.brand);
        const business = queryClient.getQueryData<BusinessProfile>(queryKeys.business);
        try {
          const variants = await api.content.generate({
            kind: 'post',
            topic,
            platform: 'facebook',
            goal: business?.goal ?? 'sales',
            tone: learned?.tone ?? brand?.tone ?? 'friendly',
            language: learned?.language ?? brand?.language ?? 'egyptian',
          });
          if (mine !== run) return false;
          set({ writing: 'idle', variants, variantId: variants[0]?.id, text: variants[0] ? variantText(variants[0]) : get().text });
          return true;
        } catch (e) {
          if (mine === run) set({ writing: 'failed', textError: errorText(e) });
          return false;
        } finally {
          void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
        }
      },
      design: async () => {
        const id = get().productId;
        if (!id || get().drawing === 'busy') return false;
        return draw(async () =>
          (
            await api.products.ads(id, {
              format: '4:5',
              text: { headline: true, price: false, tagline: false, cta: false },
              mode: 'real_photo',
              style: 'quick',
              logo: false,
              count: 1,
              closeness: 'balanced',
              look: 'studio',
              redrawProduct: false,
            })
          ).variants,
        );
      },
      drawWithAi: async () => {
        const prompt = get().topic.trim().slice(0, 200);
        if (!prompt || get().drawing === 'busy') return false;
        return draw(() => api.images.generate({ prompt, ratio: 'post', style: 'photo', useBrand: true }));
      },
      addHashtags: async () => {
        const text = get().text;
        const mine = run;
        const tags = (await api.content.suggestHashtags(text)).map((x) => `#${x}`).filter((x) => !text.includes(x));
        if (mine === run && tags.length) set({ text: `${get().text.trimEnd()}\n\n${tags.join(' ')}` });
      },
      finish: async (mode, platforms) => {
        const s = get();
        if (s.saving || !s.text.trim()) return false;
        const at = whenDate(s);
        if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return false;
        set({ saving: true });
        const post = { caption: s.text.trim(), imageUrl: s.imageId ? `image:${s.imageId}` : undefined, scheduledAt: at.toISOString() };
        try {
          const targets = mode === 'draft' ? platforms.slice(0, 1) : platforms;
          for (const platform of targets.length ? targets : (['telegram'] as ContentPlatform[])) await api.posts.create({ ...post, platform, draft: mode === 'draft' });
          set({ result: { kind: mode === 'draft' ? 'draft' : s.when === 'now' ? 'now' : 'scheduled', at: post.scheduledAt } });
          return true;
        } finally {
          set({ saving: false });
          void queryClient.invalidateQueries({ queryKey: queryKeys.posts });
          void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
        }
      },
    }),
    {
      name: 'nexa-composer',
      storage: createJSONStorage(() => sessionStorage),
      partialize: ({ topic, productId, variants, variantId, text, offers, imageId, noImage, when, date, time }) => ({ topic, productId, variants, variantId, text, offers, imageId, noImage, when, date, time }),
    },
  ),
);

// A draft belongs to one account: signing out or switching clears it.
useSessionStore.subscribe((s, before) => {
  if (s.userId !== before.userId) useComposer.getState().start();
});

async function draw(make: () => Promise<GeneratedImage[]>) {
  const { setState: set, getState: get } = useComposer;
  const mine = run;
  set({ drawing: 'busy', imageError: undefined });
  try {
    const made = await make();
    queryClient.setQueryData<GeneratedImage[]>(queryKeys.images, (old) => [...made, ...(old ?? [])]);
    void queryClient.invalidateQueries({ queryKey: queryKeys.images });
    if (mine !== run) return false;
    set({ drawing: 'idle', offers: [...made, ...get().offers], imageId: made[0]?.id, noImage: false });
    return true;
  } catch (e) {
    if (mine === run) set({ drawing: 'failed', imageError: e instanceof ApiError || e instanceof Error ? errorText(e) : undefined });
    return false;
  } finally {
    void queryClient.invalidateQueries({ queryKey: queryKeys.credits });
  }
}
