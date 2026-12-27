import * as mock from './mock/data';
import i18n from '@/i18n';
import { ApiError, atLeast, dataUrlToFile, http } from './http';
import type { BrandColors, FontPairing, Plan, PlanFeatureRow, AppNotification, BrandKit, BusinessProfile, ChatMessage, Credits, SalesRecord, ScheduledPost, SignUpInput, UploadedFile, User, BusinessType, Tone, LogoAnalysis, BrandProposal, DashboardSummary, Overview, Suggestion, FileAnalysis, AnalystAnswer, ContentBrief, ContentVariant, SavedContent, ReelVideo, VideoOptions, GeneratedImage, ImageOverlay, ImageRequest, AutopilotSettings, BestTime, OccasionView, OccasionSettings, OccasionCampaign, Competitor, CompetitorAnalysis, DataInsight, Conversation, ConversationSummary, TelegramConnection, FacebookConnection, ContentPlatform, TelegramLinkCode, TelegramTestResult, ChatbotSettings, BotAnswer, InboxConversation, InboxChannel, StyleState, StyleScreenshot, StyleRect, StyleGroup, StyleVersion, StyleSample, AdTemplateValue, Product, ProductInput, ProductPhoto, ProductAngle, ProductAdRequest, ProductAdResult, StyleDefaults, CutoutStroke, UsageTool, CreditUsage, NotificationPrefs, TeamMember, TeamRole, Invoice, PlanId } from './types';

/**
 * API client. Every screen calls these functions (through the hooks in
 * api/hooks.ts), never the mock data directly.
 *
 * REAL (backend /api/v1, Phase 1): auth, account profile, plans, brand kit, business profile,
 * onboarding (logo analysis, brand builder, data upload, complete), brand options and palettes.
 * REAL (Phase 3b): Image Studio (runs of 4, regenerate one, edit the text on an image, library, ideas).
 * The picture itself still comes from the placeholder image provider (IMAGE_PROVIDER=fake).
 * REAL (Phase 3a): Content Studio (generate, regenerate, saved library, hashtag suggestions, topic
 * ideas) and the credits balance and usage. Credits spent by tools that are still mocked are added on
 * top locally for this page load, so their counters keep moving until those tools are real.
 * STILL MOCKED (marked "MOCK" below, replaced in later phases): everything else. Mocked tools read
 * the real Brand Kit and Business Profile through the local mirror (`mirror()`), so they follow the
 * owner's own brand.
 */

const LATENCY_MS = 450;

function respond<T>(data: T, latency = LATENCY_MS): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(structuredClone(data)), latency));
}

function fail(error: Error, latency = LATENCY_MS): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(error), latency));
}

export { ApiError };

/* ---------- Real backend helpers ---------- */

/** Logos uploaded during this page load (data URL -> server URL), so one logo is uploaded once. */
const uploadedLogos = new Map<string, string>();

async function uploadLogo(dataUrl: string): Promise<{ id: string; url: string }> {
  const form = new FormData();
  form.append('file', await dataUrlToFile(dataUrl, 'logo.png'));
  form.append('purpose', 'logo');
  const f = await http<{ id: string; url: string }>('POST', '/files', { form });
  uploadedLogos.set(dataUrl, f.url);
  return f;
}

/** Brand Kits keep logos as server URLs: a data URL from the editor is uploaded first. */
async function withServerLogo(kit: BrandKit): Promise<BrandKit> {
  if (!kit.logo_url.startsWith('data:')) return kit;
  const url = uploadedLogos.get(kit.logo_url) ?? (await uploadLogo(kit.logo_url)).url;
  return { ...kit, logo_url: url };
}

/** The demo account (seeded on the backend) keeps the demo data in tools that are still mocked. */
const isDemoUser = (u: User) => u.email.toLowerCase() === mock.demoUser.email;

/**
 * Local mirror of real account data for the tools that are still mocked, so they use the owner's
 * own name, plan, Brand Kit and Business Profile. Removed tool by tool as the backend takes over.
 */
function mirror(patch: Partial<MockDb>) {
  writeDbField(patch);
}

async function mirrorAccount(user: User) {
  const demo = isDemoUser(user);
  writeDb({ user, ...(demo ? {} : { isNewAccount: true }) });
  if (!user.onboardingComplete) return;
  const [brand, business] = await Promise.all([
    http<BrandKit>('GET', '/brand-kit').catch(() => undefined),
    http<BusinessProfile>('GET', '/business-profile').catch(() => undefined),
  ]);
  mirror({ brand, business });
}

/** Mock "database" for what onboarding saves, so later screens read the user's own brand. */
const DB_KEY = 'nexa-mock-db';
interface MockDb {
  brand?: BrandKit;
  business?: BusinessProfile;
  /** Set by sign-up: the account is brand new (empty dashboard, free credits). */
  user?: User;
  isNewAccount?: boolean;
  /** What the owner finished in onboarding. */
  setup?: { telegram: boolean; files: UploadedFile[] };
  autopilot?: AutopilotSettings;
  occasions?: {
    settings: OccasionSettings;
    /** Per occasion: suggestions off this year, hidden for good, campaign ignored this year. */
    prefs: Record<string, { off?: boolean; hidden?: boolean; ignored?: boolean }>;
    campaigns: Record<string, OccasionCampaign>;
  };
  competitors?: Competitor[];
  competitorAnalysis?: CompetitorAnalysis | null;
  assistant?: Conversation[];
  telegram?: TelegramConnection;
  /** Set when the plan changes: a new billing cycle starts. */
  credits?: { used: number; renewsAt: string };
  notificationPrefs?: NotificationPrefs;
  team?: TeamMember[];
  invoices?: Invoice[];
}
const readDb = (): MockDb => {
  try {
    return JSON.parse(localStorage.getItem(DB_KEY) ?? '{}') as MockDb;
  } catch {
    return {};
  }
};

const writeDb = (db: MockDb) => {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  creditsSpent = 0;
  spentBy = {};
};





/** One Telegram bot for the account: it publishes posts and answers customers. */
/** Real since Phase 4b: posts can go out (a working bot and a channel where it may post). */
const telegramReady = () =>
  http<TelegramConnection>('GET', '/integrations/telegram')
    .then((c) => !!c.ready)
    .catch(() => false);
const facebookReady = () =>
  http<FacebookConnection>('GET', '/integrations/facebook')
    .then((c) => !!c.ready)
    .catch(() => false);
/** Posts can go out somewhere (Telegram channel or Facebook Page). */
const anyChannelReady = async () => (await Promise.all([telegramReady(), facebookReady()])).some(Boolean);


const planCredits: Record<User['plan'], number> = { free: 30, pro: 400, business: 1500 };
const teamLimit: Record<User['plan'], number> = { free: 1, pro: 2, business: 5 };

/** Credits spent on generations during this page load. */
let creditsSpent = 0;
/** The same spending, per tool (for the usage breakdown in Settings). */
let spentBy: Partial<Record<UsageTool, number>> = {};
const currentUser = (): User => readDb().user ?? mock.demoUser;
/** Last balance the server reported; mocked tools add their local spending on top. */
let serverCredits: Credits | null = null;
const creditsNow = (): Credits => {
  if (serverCredits) return { ...serverCredits, used: serverCredits.used + creditsSpent };
  const db = readDb();
  const total = planCredits[currentUser().plan];
  const base = db.credits ? { ...db.credits, total } : db.isNewAccount ? { used: 0, total, renewsAt: mock.demoCredits.renewsAt } : mock.demoCredits;
  return { ...base, used: base.used + creditsSpent };
};

/* ---------- Competitors ---------- */

const writeDbField = (patch: Partial<MockDb>) => localStorage.setItem(DB_KEY, JSON.stringify({ ...readDb(), ...patch }));


/** "https://facebook.com/cafe.elrokn" or "elrokn.com" become a readable name; plain names stay as typed. */
const nameFromInput = (input: string) => {
  const raw = input.trim();
  if (!/^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(raw)) return { name: raw };
  try {
    const url = new URL(/^https?:/i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^www\./, '');
    const social = /(facebook|instagram|fb|tiktok|t)\.(com|me)$/.test(host);
    const part = social ? url.pathname.split('/').filter(Boolean)[0] ?? host : host.split('.')[0];
    const name = decodeURIComponent(part).replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return { name, link: url.toString() };
  } catch {
    return { name: raw };
  }
};

/* ---------- MINTA Assistant ---------- */

/** Chart cards name their source; the title is written here in the UI language. */
const chartTitle = (m: ChatMessage): ChatMessage =>
  m.card?.kind === 'chart' && m.card.source ? { ...m, card: { ...m.card, title: i18n.t(`assistantPage.cards.charts.${m.card.source}`) } } : m;

const uiLang = (): 'ar' | 'en' => (i18n.language === 'en' ? 'en' : 'ar');


const fileKind = (name: string): UploadedFile['kind'] => (name.toLowerCase().endsWith('.csv') ? 'csv' : name.toLowerCase().endsWith('.docx') ? 'docx' : 'xlsx');

export const api = {
  auth: {
    signIn: async (email: string, password: string) => {
      const user = await http<User>('POST', '/auth/login', { body: { email, password }, noRefresh: true });
      await mirrorAccount(user);
      return user;
    },
    signUp: async (input: SignUpInput) => {
      const user = await http<User>('POST', '/auth/signup', { body: input, noRefresh: true });
      await mirrorAccount(user);
      return user;
    },
    /** The reset link is written to backend/outbox/ in development (decision C8). */
    requestPasswordReset: (email: string) => http<{ sent: true }>('POST', '/auth/password/forgot', { body: { email }, noRefresh: true }),
    resetPassword: (token: string, password: string) => http<{ ok: true }>('POST', '/auth/password/reset', { body: { token, password }, noRefresh: true }),
    me: async () => {
      const user = await http<User>('GET', '/auth/me');
      mirror({ user });
      return user;
    },
  },
  brand: {
    get: async () => {
      const kit = await http<BrandKit>('GET', '/brand-kit');
      mirror({ brand: kit });
      return kit;
    },
    business: async () => {
      const business = await http<BusinessProfile>('GET', '/business-profile');
      mirror({ business });
      return business;
    },
    /** Saves the edited Brand Kit; every tool reads it on its next request. */
    save: async (kit: BrandKit) => {
      const saved = await http<BrandKit>('PUT', '/brand-kit', { body: await withServerLogo(kit) });
      mirror({ brand: saved });
      return saved;
    },
  },
  /** Real: learning the owner's style from screenshots of previous posts (saved with the Brand Kit). */
  products: {
    list: () => http<Product[]>('GET', '/products'),
    get: (id: string) => http<Product>('GET', `/products/${id}`),
    create: (input: ProductInput) => http<Product>('POST', '/products', { body: input }),
    update: (id: string, input: ProductInput) => http<Product>('PUT', `/products/${id}`, { body: input }),
    remove: (id: string) => http<{ ok: boolean }>('DELETE', `/products/${id}`),
    restore: (id: string) => http<Product>('POST', `/products/${id}/restore`),
    /** Uploads one photo; the cutout runs in the background (cutoutStatus "pending"). */
    addPhoto: (id: string, file: File, angle: ProductAngle) => {
      const form = new FormData();
      form.append('file', file);
      form.append('angle', angle);
      return http<ProductPhoto>('POST', `/products/${id}/photos`, { form });
    },
    updatePhoto: (photoId: string, patch: { angle?: ProductAngle; useOriginal?: boolean }) => http<ProductPhoto>('PATCH', `/products/photos/${photoId}`, { body: patch }),
    removePhoto: (photoId: string) => http<{ ok: boolean }>('DELETE', `/products/photos/${photoId}`),
    restorePhoto: (photoId: string) => http<ProductPhoto>('POST', `/products/photos/${photoId}/restore`),
    /** Cuts again; with a box (0..1 on the photo) the model looks only inside it. */
    recut: (photoId: string, box?: { x: number; y: number; w: number; h: number }) => http<ProductPhoto>('POST', `/products/photos/${photoId}/cutout`, box ? { body: { box } } : undefined),
    /** Re-runs the edge clean-up on the stored mask (no model call). Strokes are the full list for this edit. */
    refine: (photoId: string, body: { feather: number; shrink: number; strokes: CutoutStroke[] }) => http<ProductPhoto>('POST', `/products/photos/${photoId}/refine`, { body }),
    /** Ads with the real product: code designs (free, 4) or AI pictures (count, 1 credit each). */
    ads: (id: string, body: ProductAdRequest) => http<ProductAdResult>('POST', `/products/${id}/ads`, { body }),
  },
  style: {
    get: () => http<StyleState>('GET', '/brand/style'),
    /** Content and Image Studio settings learned from the owner's posts. */
    defaults: () => http<StyleDefaults>('GET', '/brand/style/defaults'),
    upload: (file: File, keepOriginal = false) => {
      const form = new FormData();
      form.append('file', file);
      form.append('keep_original', keepOriginal ? 'true' : 'false');
      return http<StyleScreenshot>('POST', '/brand/style/screenshots', { form });
    },
    remove: (id: string) => http<{ ok: true }>('DELETE', `/brand/style/screenshots/${id}`),
    crop: (id: string, artwork: StyleRect, caption: StyleRect, product?: StyleRect) =>
      http<StyleScreenshot>('POST', `/brand/style/screenshots/${id}/crops`, { body: product ? { artwork, caption, product } : { artwork, caption } }),
    /** Reads the caption crop (free). The owner corrects the text before confirming. */
    ocr: (id: string) => http<{ text: string; readable: boolean; confidence?: number; aiUnavailable: boolean }>('POST', `/brand/style/screenshots/${id}/ocr`),
    /** Confirms the crops and the corrected caption; the original screenshot is deleted unless kept. */
    confirm: (id: string, caption: string, keepOriginal?: boolean) => http<StyleScreenshot>('PUT', `/brand/style/screenshots/${id}/caption`, { body: { caption, keepOriginal } }),
    analyze: () => http<StyleState>('POST', '/brand/style/analyze'),
    /** Edits and confirmations lock a group, so later analyses keep it. */
    update: (change: { edits?: Partial<Record<StyleGroup, unknown>>; confirm?: StyleGroup[]; unlock?: StyleGroup[] }) => http<StyleState>('PATCH', '/brand/style', { body: { edits: {}, confirm: [], unlock: [], ...change } }),
    /** Edit (locks it), confirm, unlock or pin one Ad Template. */
    template: (id: string, change: { edits?: Partial<AdTemplateValue>; confirm?: boolean; unlock?: boolean; pinned?: boolean }) =>
      http<StyleState>('PATCH', `/brand/style/templates/${id}`, { body: change }),
    versions: () => http<StyleVersion[]>('GET', '/brand/style/versions'),
    restore: (version: number) => http<StyleState>('POST', `/brand/style/versions/${version}/restore`),
    /** A new sample post from the profile, to compare with the old ones (2 credits). */
    sample: () => http<StyleSample>('POST', '/brand/style/sample'),
  },
  plans: {
    list: () => http<Plan[]>('GET', '/plans'),
    features: () => http<PlanFeatureRow[]>('GET', '/plans/features'),
  },
  credits: {
    get: async (): Promise<Credits> => {
      const c = await http<Credits>('GET', '/credits');
      serverCredits = { used: c.used, total: c.total, renewsAt: c.renewsAt };
      return creditsNow();
    },
    /** Real usage this cycle, plus what still-mocked tools spent during this page load. */
    usage: async (): Promise<CreditUsage[]> => {
      const real = await http<CreditUsage[]>('GET', '/credits/usage');
      return real.map((u) => ({ tool: u.tool, credits: u.credits + (spentBy[u.tool] ?? 0) })).sort((a, b) => b.credits - a.credits);
    },
  },
  account: {
    updateProfile: async (patch: Pick<User, 'name' | 'phone'>) => {
      const user = await http<User>('PATCH', '/account', { body: { name: patch.name, phone: patch.phone ?? '' } });
      mirror({ user });
      return user;
    },
    /** Fails with code 'wrong_password' when the current password is not right. */
    changePassword: (current: string, next: string) => http<{ ok: true }>('POST', '/account/password', { body: { current, next } }),
    notificationPrefs: () => respond<NotificationPrefs>(readDb().notificationPrefs ?? mock.defaultNotificationPrefs, 200),
    saveNotificationPrefs: (prefs: NotificationPrefs) => {
      writeDbField({ notificationPrefs: prefs });
      return respond<NotificationPrefs>(prefs, 300);
    },
  },
  team: {
    list: () => {
      const db = readDb();
      const me = currentUser();
      const owner: TeamMember = { id: 'owner', name: me.name, email: me.email, role: 'owner', status: 'active' };
      const others = db.team ?? (db.isNewAccount ? [] : mock.demoTeam);
      return respond<TeamMember[]>([owner, ...others], 300);
    },
    invite: (email: string, role: Exclude<TeamRole, 'owner'>) => {
      const db = readDb();
      const others = db.team ?? (db.isNewAccount ? [] : mock.demoTeam);
      const clean = email.trim().toLowerCase();
      if (clean === currentUser().email.toLowerCase() || others.some((m) => m.email.toLowerCase() === clean)) return fail(new ApiError('duplicate'), 500);
      if (others.length + 1 >= teamLimit[currentUser().plan]) return fail(new ApiError('limit'), 500);
      const member: TeamMember = { id: `m_${Date.now()}`, name: clean.split('@')[0], email: clean, role, status: 'invited' };
      writeDbField({ team: [...others, member] });
      return respond<TeamMember>(member, 700);
    },
    setRole: (id: string, role: Exclude<TeamRole, 'owner'>) => {
      const db = readDb();
      const others = (db.team ?? (db.isNewAccount ? [] : mock.demoTeam)).map((m) => (m.id === id ? { ...m, role } : m));
      writeDbField({ team: others });
      return respond({ ok: true as const }, 300);
    },
    remove: (id: string) => {
      const db = readDb();
      const others = db.team ?? (db.isNewAccount ? [] : mock.demoTeam);
      writeDbField({ team: others.filter((m) => m.id !== id) });
      return respond({ ok: true as const }, 300);
    },
    restore: (member: TeamMember) => {
      const db = readDb();
      const others = db.team ?? (db.isNewAccount ? [] : mock.demoTeam);
      writeDbField({ team: [...others, member] });
      return respond({ ok: true as const }, 200);
    },
    limit: () => respond<number>(teamLimit[currentUser().plan], 100),
  },
  billing: {
    invoices: () => {
      const db = readDb();
      return respond<Invoice[]>(db.invoices ?? (db.isNewAccount ? [] : mock.demoInvoices), 300);
    },
    /**
     * Demo checkout: no payment is processed. REAL: the server changes the plan and starts a fresh credit
     * cycle with the new allowance. The invoice list is still a local demo (Phase 5).
     */
    changePlan: async (plan: PlanId, billing: 'monthly' | 'yearly') => {
      const user = await http<User>('POST', '/billing/plan', { body: { plan, billing } });
      mirror({ user });
      serverCredits = null;
      const db = readDb();
      const p = mock.plans.find((x) => x.id === plan)!;
      const amount = billing === 'yearly' ? p.yearlyMonthlyPrice * 12 : p.monthlyPrice;
      const invoices = db.invoices ?? (db.isNewAccount ? [] : mock.demoInvoices);
      const renewsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
      writeDbField({ user, credits: { used: 0, renewsAt }, invoices: amount > 0 ? [{ id: `inv_${Date.now()}`, date: new Date().toISOString(), plan, amount, status: 'paid' }, ...invoices] : invoices });
      creditsSpent = 0;
      spentBy = {};
      return user;
    },
  },
  notifications: {
    /** Real since Phase 4d: occasion campaigns, posts waiting for approval, stopped Autopilot plans. */
    list: () => http<AppNotification[]>('GET', '/notifications'),
    markRead: (ids?: string[]) => http<{ ok: true }>('POST', '/notifications/read', { body: { ids } }),
  },
  posts: {
    list: () => http<ScheduledPost[]>('GET', '/posts'),
    /** Approve a post waiting for approval: it becomes scheduled. */
    approve: (id: string) => http<ScheduledPost>('POST', `/posts/${id}/approve`).then(() => ({ ok: true as const })),
    /** Reject a waiting post, or remove any other queue post (restore() undoes both). */
    reject: (id: string) => http<{ ok: true }>('POST', `/posts/${id}/reject`),
    restore: (post: ScheduledPost) => http<ScheduledPost>('POST', `/posts/${post.id}/restore`).then(() => ({ ok: true as const })),
    /** Create or save a post from the post editor. */
    create: (input: Pick<ScheduledPost, 'caption' | 'scheduledAt' | 'imageUrl' | 'platform'> & { draft?: boolean }) =>
      http<ScheduledPost>('POST', '/posts', { body: { caption: input.caption, imageUrl: input.imageUrl, platform: input.platform, scheduledAt: input.scheduledAt, draft: !!input.draft } }),
    update: (id: string, patch: Partial<Pick<ScheduledPost, 'caption' | 'scheduledAt' | 'imageUrl' | 'platform' | 'status'>>) =>
      http<ScheduledPost>('PATCH', `/posts/${id}`, { body: patch }).then(() => ({ ok: true as const })),
    approveMany: (ids: string[]) => http<ScheduledPost[]>('POST', '/posts/approve', { body: { ids } }).then(() => ({ ok: true as const })),
    /** One-click fix for a missed post: the next preferred day and time, approved by this click. */
    reschedule: (id: string) => http<{ scheduledAt: string }>('POST', `/posts/${id}/reschedule`),
    /** Try a failed post again now (it goes back to the queue; the worker publishes it). */
    retry: (id: string) => http<ScheduledPost>('POST', `/posts/${id}/retry`).then(() => ({ ok: true as const })),
    /** Move a post earlier or later in the queue: it swaps times with its neighbour. */
    move: (id: string, dir: -1 | 1) => http<{ ok: true }>('POST', `/posts/${id}/move`, { body: { direction: dir } }),
    /** Schedule owner-written content (already reviewed, so not pending) on one platform: Telegram or the Facebook Page. */
    schedule: (input: { caption: string; scheduledAt: string; imageUrl?: string; platform?: ContentPlatform }) =>
      http<ScheduledPost>('POST', '/posts', { body: { caption: input.caption, scheduledAt: input.scheduledAt, imageUrl: input.imageUrl, platform: input.platform ?? 'telegram' } }),
    updateCaption: (id: string, caption: string) => http<ScheduledPost>('PATCH', `/posts/${id}`, { body: { caption } }).then(() => ({ ok: true as const })),
  },
  dashboard: {
    /** Real: every number on the home page. */
    overview: () => http<Overview>('GET', '/dashboard/overview'),
    /**
     * Real (server): the data insight, post and approval counts, the "post your best seller" suggestion, and the
     * data file and competitors setup steps. MOCK until Phase 4: messages and the other suggestions.
     */
    summary: async (): Promise<DashboardSummary> => {
      const real = await http<{
        insight: DataInsight | null;
        topProduct: string | null;
        setup: { dataFile: boolean; competitors: boolean };
        posts: { scheduledPosts: number; pendingApprovals: number };
        newMessages: number;
      }>('GET', '/dashboard/data');
      const db = readDb();
      const stats = { ...real.posts, newMessages: real.newMessages };
      const telegram = await telegramReady();
      const top: Suggestion[] = real.topProduct ? [{ id: 's0', kind: 'post_top_product', params: { product: real.topProduct }, href: '/app/content' }] : [];
      if (!db.isNewAccount) {
        return {
          isNewAccount: false,
          stats,
          trends: {}, // no week-over-week history yet
          insight: real.insight,
          suggestions: [...top, { id: 's2', kind: 'best_time', params: { day: 4, hour: 17 }, href: '/app/scheduler' }, { id: 's3', kind: 'occasion', params: { occasion: 'occasions.newYear' }, href: '/app/occasions' }],
          setup: { ...mock.demoDashboard.setup, ...real.setup },
        };
      }
      return {
        isNewAccount: true,
        stats,
        trends: {},
        insight: real.insight,
        suggestions: [
          ...top,
          telegram ? { id: 's1', kind: 'first_post', params: {}, href: '/app/content' } : { id: 's1', kind: 'connect_telegram', params: {}, href: '/app/integrations' },
          { id: 's2', kind: 'occasion', params: { occasion: 'occasions.newYear' }, href: '/app/occasions' },
        ],
        setup: { brandKit: !!db.brand, telegram, dataFile: real.setup.dataFile, firstPost: false, autopilot: false, competitors: real.setup.competitors },
      };
    },
  },
  occasions: {
    /** Real since Phase 4d: dates from the server's occasions catalog (Hijri via Umm al-Qura, approximate until confirmed). */
    list: () => http<OccasionView[]>('GET', '/occasions'),
    settings: () => http<OccasionSettings>('GET', '/occasions/settings'),
    updateSettings: (settings: OccasionSettings) => http<OccasionSettings>('PUT', '/occasions/settings', { body: settings }),
    /** Turn suggestions on or off this year, hide for good, or ignore this year's campaign. */
    setPref: (id: string, patch: { off?: boolean; hidden?: boolean; ignored?: boolean }) =>
      http<{ ok: true }>('PUT', `/occasions/${encodeURIComponent(id)}/pref`, { body: patch }),
    /** The campaign for an occasion, if one was prepared (the daily job prepares it inside the reminder window). */
    campaign: (id: string) => http<OccasionCampaign | null>('GET', `/occasions/${encodeURIComponent(id)}/campaign`),
    /** Prepare a campaign before the daily job would (costs campaignCost credits, refunded if it fails). */
    prepare: (id: string) => http<OccasionCampaign>('POST', `/occasions/${encodeURIComponent(id)}/prepare`),
    /** Another take on one piece (free, a few times per campaign). */
    regenerate: (id: string, piece: 'offer' | 'greeting' | 'image') =>
      http<Partial<OccasionCampaign> & { image?: GeneratedImage }>('POST', `/occasions/${encodeURIComponent(id)}/regenerate`, { body: { piece } }),
    /**
     * Approve and schedule the whole campaign: the greeting (with its image) and, with an offer, the
     * announcement. The owner reviewed every piece here, so that is the approval (sensitive occasions included).
     */
    approve: (campaign: OccasionCampaign) =>
      http<ScheduledPost[]>('POST', `/occasions/${encodeURIComponent(campaign.occasionId)}/approve`, { body: campaign }),
  },
  onboarding: {
    /**
     * Path A: the logo is uploaded, then the server reads its colors (style and tone come from the
     * business type until the vision model is added in Phase 2).
     */
    analyzeLogo: async (logo: string, type: BusinessType): Promise<LogoAnalysis> => {
      const work = (async () => {
        const fileId = (await uploadLogo(logo)).id;
        return http<LogoAnalysis>('POST', '/onboarding/analyze-logo', { body: { logoFileId: fileId, businessType: type } });
      })();
      return atLeast(3000, work);
    },
    /** Path B: brand proposal from the server (the text model joins in Phase 2). */
    buildBrand: (input: { type: BusinessType; tone?: Tone }) => atLeast(3000, http<BrandProposal>('POST', '/onboarding/build-brand', { body: input })),
    /** MOCK until Phase 4 (Telegram): checks the token format only. */
    /** Real since Phase 4b: the dialog asks for consent before this is called. */
    connectTelegram: (token: string) => http<TelegramConnection>('POST', '/integrations/telegram', { body: { token: token.trim(), consent: true } }).then((c) => ({ botName: c.botName ?? '' })),
    /** Stored on the server (analysis comes in Phase 3). */
    uploadFile: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      form.append('purpose', 'data');
      return http<UploadedFile>('POST', '/files', { form });
    },
    /** Saves the Brand Kit and Business Profile built in onboarding. */
    complete: async (brand: BrandKit, business: BusinessProfile, setup: { telegram: boolean; files: UploadedFile[] }) => {
      const kit = await withServerLogo(brand);
      await http<{ ok: true }>('POST', '/onboarding/complete', { body: { brand: kit, business } });
      // Mocked tools (Telegram, analyst) still read the onboarding setup from the local mirror.
      mirror({ brand: kit, business, setup, user: readDb().user ? { ...readDb().user!, onboardingComplete: true } : undefined });
      return { ok: true as const };
    },
    /** Choices offered on the Brand Kit review screen. */
    options: () => http<{ styleTags: string[]; fonts: FontPairing[] }>('GET', '/config/brand-options'),
    /** Suggested palettes for a business type (manual color picking starts from the first one). */
    palettes: (type: BusinessType) => http<BrandColors[]>('GET', `/config/palettes?type=${encodeURIComponent(type)}`),
  },
  /** Real since Phase 3c: files are parsed and analyzed on the server; numbers are computed in code. */
  analyst: {
    files: () => http<UploadedFile[]>('GET', '/analyst/files'),
    /**
     * Uploads the file (status "analyzing"); the screen then calls process() to analyze it.
     * A file the server refuses (corrupted, empty, macros, too big) comes back as a local "failed" item
     * with the reason, so the screen can explain it; it is not stored.
     */
    add: async (file: File): Promise<UploadedFile> => {
      const form = new FormData();
      form.append('file', file);
      try {
        return await http<UploadedFile>('POST', '/analyst/files', { form });
      } catch (e) {
        if (!(e instanceof ApiError) || !['data_file', 'file_type', 'file_too_large'].includes(e.code)) throw e;
        const reason = (e.details.reason as UploadedFile['failReason']) ?? (e.code === 'file_too_large' ? 'too_big' : 'corrupted');
        return { id: `local_${Date.now()}_${file.name}`, name: file.name, sizeBytes: file.size, kind: fileKind(file.name), status: 'failed', failReason: reason, uploadedAt: new Date().toISOString() };
      }
    },
    /** Runs the analysis on the server; the result says ready or failed (with the reason). */
    process: async (id: string, onStatus: (status: UploadedFile['status'], failReason?: UploadedFile['failReason']) => void) => {
      if (id.startsWith('local_')) return onStatus('failed', 'corrupted');
      onStatus('analyzing');
      const [f] = await Promise.all([http<UploadedFile>('POST', `/analyst/files/${id}/analyze`), atLeast(1500, Promise.resolve())]);
      onStatus(f.status, f.failReason);
    },
    remove: (id: string) => (id.startsWith('local_') ? Promise.resolve({ ok: true as const }) : http<{ ok: true }>('DELETE', `/files/${id}`)),
    /** Sample sheet (fictional cafe sales) for a new account that wants to try the analyst first. */
    addSample: () => http<UploadedFile>('POST', '/analyst/sample'),
    analysis: (fileId: string) => http<FileAnalysis>('GET', `/analyst/files/${fileId}/analysis`),
    /** The answer is computed on the server; `text` is the model's sentence (missing when the model is down). */
    ask: (fileId: string, question: string) => http<AnalystAnswer>('POST', `/analyst/files/${fileId}/ask`, { body: { question } }),
  },
  /** Real since Phase 3d-1: profiles are read only from pasted text (C7); links are stored, never fetched. */
  competitors: {
    list: () => http<Competitor[]>('GET', '/competitors'),
    analysis: () => http<CompetitorAnalysis | null>('GET', '/competitors/analysis'),
    /** Add by name or page link, with optional pasted text (posts, menu, prices, reviews). */
    add: (input: string, pastedText?: string) => {
      const { name, link } = nameFromInput(input);
      return http<Competitor>('POST', '/competitors', { body: { name, link, pastedText: pastedText?.trim() || undefined } });
    },
    /** Replace the pasted text; the profile is read again from it. */
    updateText: (id: string, pastedText: string) => http<Competitor>('PATCH', `/competitors/${id}`, { body: { pastedText } }),
    remove: (id: string) => http<{ ok: true }>('DELETE', `/competitors/${id}`),
    restore: (c: Competitor) => http<Competitor>('POST', `/competitors/${c.id}/restore`),
    /** Rebuild the SWOT and recommendations from what was pasted (charges analysisCost). */
    refresh: () => http<CompetitorAnalysis>('POST', '/competitors/analysis'),
  },
  assistant: {
    conversations: () => http<ConversationSummary[]>('GET', '/assistant/conversations'),
    conversation: (id: string) => http<Conversation>('GET', `/assistant/conversations/${id}`).then((c) => ({ ...c, messages: c.messages.map(chartTitle) })),
    /** Sends a question; starts a conversation when there is none. The server answers from the Brand Kit, business profile and computed stats. */
    send: (conversationId: string | null, text: string) =>
      http<{ conversationId: string; user: ChatMessage; reply: ChatMessage }>('POST', '/assistant/messages', { body: { conversationId, text } }).then((r) => ({ ...r, reply: chartTitle(r.reply) })),
    /** Another answer to the same question. */
    regenerate: (conversationId: string, messageId: string) => http<ChatMessage>('POST', `/assistant/conversations/${conversationId}/messages/${messageId}/regenerate`).then(chartTitle),
    remove: (id: string) => http<Conversation>('DELETE', `/assistant/conversations/${id}`).then((removed) => ({ removed })),
    restore: (conv: Conversation) => http<ConversationSummary>('POST', `/assistant/conversations/${conv.id}/restore`).then(() => ({ ok: true as const })),
  },
  /** Real since Phase 4b. The token goes in once; only its mask ever comes back. */
  /** Facebook Page publishing (real): login on Facebook, pick a page, publish through the same queue. */
  facebook: {
    get: () => http<FacebookConnection>('GET', '/integrations/facebook'),
    /** The Facebook login address; the browser goes there and comes back to /app/integrations?facebook=... */
    connect: () => http<{ url: string }>('POST', '/integrations/facebook/connect', { body: { consent: true } }),
    choosePage: (pageId: string) => http<FacebookConnection>('POST', '/integrations/facebook/page', { body: { pageId } }),
    disconnect: () => http<{ ok: true }>('DELETE', '/integrations/facebook'),
  },
  telegram: {
    get: () => http<TelegramConnection>('GET', '/integrations/telegram'),
    connect: (token: string, consent: boolean) => http<TelegramConnection>('POST', '/integrations/telegram', { body: { token: token.trim(), consent } }),
    disconnect: () => http<{ ok: true }>('DELETE', '/integrations/telegram'),
    setChannel: (channel: string) => http<TelegramConnection>('POST', '/integrations/telegram/channel', { body: { channel } }),
    linkCode: () => http<TelegramLinkCode>('POST', '/integrations/telegram/link-code'),
    /** Checks the bot and the channel, then sends a test message to the owner's Telegram. */
    test: () => http<TelegramTestResult>('POST', '/integrations/telegram/test'),
  },
  /** Real (Phase 4e): the customer bot answers on Telegram from these settings (hard limits on the server). */
  chatbot: {
    get: () => http<ChatbotSettings>('GET', '/chatbot'),
    save: (settings: ChatbotSettings) => http<ChatbotSettings>('PUT', '/chatbot', { body: settings }),
    /** What the business profile and sales sheet already know (to fill the form in one click). */
    importInfo: () => http<Partial<ChatbotSettings>>('POST', `/chatbot/import?lang=${uiLang()}`),
    /** The test chat answers from the settings on screen, saved or not (free, rate-limited). */
    test: (question: string, settings: ChatbotSettings) => http<BotAnswer>('POST', '/chatbot/test', { body: { question, settings } }),
  },
  /** Real (Phase 4e): Telegram conversations with customers. */
  inbox: {
    list: () => http<InboxConversation[]>('GET', '/inbox'),
    /** Opens a chat (marks it read). */
    open: (id: string) => http<InboxConversation>('GET', `/inbox/${id}`),
    reply: (id: string, text: string) => http<InboxConversation>('POST', `/inbox/${id}/reply`, { body: { text } }),
    setStatus: (id: string, status: InboxConversation['status']) => http<InboxConversation>('POST', `/inbox/${id}/status`, { body: { status } }),
    notifyList: () => http<string[]>('GET', '/integrations/notify-me'),
    notifyMe: (channel: InboxChannel | string) => http<{ ok: true }>('POST', '/integrations/notify-me', { body: { channel } }),
  },
  autopilot: {
    /** Real: mode, preferences and the pause switch (the kill switch for all publishing). */
    get: () => http<AutopilotSettings>('GET', '/automation'),
    // autoConfirmedAt is written by the server only; sending it back makes the server refuse the whole save.
    update: ({ autoConfirmedAt: _serverOnly, ...settings }: AutopilotSettings) => http<AutopilotSettings>('PUT', '/automation', { body: settings }),
    /** MOCK until Phase 4d: the best time comes from demo data. */
    bestTime: () => respond<BestTime>(mock.bestTime, 150),
    /** Real: whether posts can go out on Telegram. */
    telegram: telegramReady,
    /**
     * Next week's plan from the settings (real since Phase 4d). Status follows the mode: drafts (manual),
     * waiting for approval (with approval) or scheduled (fully automatic); sensitive occasion days always
     * wait for approval. Costs 1 credit per post, all or nothing. Never plans the same week twice.
     */
    generatePlan: () => http<ScheduledPost[]>('POST', '/automation/plan'),
  },
  content: {
    suggestHashtags: (text: string) => http<string[]>('POST', '/content/hashtags/suggest', { body: { text } }),
    saved: () => http<SavedContent[]>('GET', '/content/saved'),
    /** Three variations for the brief. Costs contentCost[kind] credits (refunded if generation fails). */
    generate: (brief: ContentBrief) => http<ContentVariant[]>('POST', '/content/generate', { body: brief }),
    /** A fresh take on one card, different from the ones on screen. Included in the generation's cost. */
    regenerate: (_brief: ContentBrief, replaceId: string, _onScreen: string[]) =>
      http<ContentVariant>('POST', '/content/regenerate', { body: { variantId: replaceId } }),
    save: (variant: ContentVariant, brief: ContentBrief) => http<SavedContent>('POST', '/content/saved', { body: { variant, brief } }),
    update: async (id: string, patch: Partial<ContentVariant>) => {
      const { id: _id, kind: _kind, ...rest } = patch;
      await http<SavedContent>('PATCH', `/content/saved/${encodeURIComponent(id)}`, { body: rest });
      return { ok: true as const };
    },
    remove: async (id: string) => {
      await http('DELETE', `/content/saved/${encodeURIComponent(id)}`);
      return { ok: true as const };
    },
    restore: async (item: SavedContent) => {
      await http('POST', `/content/saved/${encodeURIComponent(item.id)}/restore`);
      return { ok: true as const };
    },
    ideas: () => http<string[]>('GET', '/content/ideas'),
    /** Real: whether scheduling can publish (Telegram bot and channel ready). */
    canSchedule: anyChannelReady,
  },
  videos: {
    list: () => http<ReelVideo[]>('GET', '/videos'),
    options: () => http<VideoOptions>('GET', '/videos/options'),
    /** Starts a clip in the background. Credits are held now and returned if it fails. */
    start: (req: { contentId: string; seconds: number; productId?: string }) => http<ReelVideo>('POST', '/videos', { body: req }),
  },
  images: {
    list: () => http<GeneratedImage[]>('GET', '/images'),
    ideas: () => http<string[]>('GET', '/images/ideas'),
    /** Generates imagesPerRun images for the request (they also land in the library). Costs imageCost credits. */
    generate: (req: ImageRequest) => http<GeneratedImage[]>('POST', '/images/generate', { body: req }),
    /** Another take on one image, with the same settings and text. Included in the run's cost. */
    regenerate: (id: string) => http<GeneratedImage>('POST', `/images/${encodeURIComponent(id)}/regenerate`),
    /** Redraws the text on the same picture. Free, no new generation. */
    editOverlay: (id: string, overlay: ImageOverlay) => http<GeneratedImage>('PATCH', `/images/${encodeURIComponent(id)}/overlay`, { body: overlay }),
    remove: async (id: string) => {
      await http('DELETE', `/images/${encodeURIComponent(id)}`);
      return { ok: true as const };
    },
    restore: async (img: GeneratedImage) => {
      await http('POST', `/images/${encodeURIComponent(img.id)}/restore`);
      return { ok: true as const };
    },
  },
  data: {
    files: () => respond<UploadedFile[]>(mock.demoFiles),
    sales: () => respond<SalesRecord[]>(mock.demoSales),
    chat: () => respond<ChatMessage[]>(mock.demoChat),
  },
};
