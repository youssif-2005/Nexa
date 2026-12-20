import * as mock from './mock/data';
import * as contentMock from './mock/content';
import * as imagesMock from './mock/images';
import { campaignTexts } from './mock/occasions';
import * as competitorsMock from './mock/competitors';
import * as assistantMock from './mock/assistant';
import * as chatbotMock from './mock/chatbot';
import { formatCurrency, formatDate, formatPercent, formatTime } from '@/lib/format';
import i18n from '@/i18n';
import { ApiError, atLeast, dataUrlToFile, http } from './http';
import type { BrandColors, FontPairing, Plan, PlanFeatureRow, AppNotification, BrandKit, BusinessProfile, ChatMessage, Credits, Occasion, SalesRecord, ScheduledPost, SignUpInput, UploadedFile, User, BusinessType, Tone, LogoAnalysis, BrandProposal, DashboardSummary, Suggestion, FileAnalysis, AnalystAnswer, AnswerIntent, ContentBrief, ContentVariant, SavedContent, GeneratedImage, ImageRequest, AutopilotSettings, BestTime, OccasionView, OccasionSettings, OccasionCampaign, Competitor, CompetitorAnalysis, AssistantCard, Conversation, ConversationSummary, TelegramConnection, ChatbotSettings, InboxConversation, InboxChannel, UsageTool, CreditUsage, NotificationPrefs, TeamMember, TeamRole, Invoice, PlanId } from './types';
import { analysisCost, campaignCost, contentCost, imageCost, imagesPerRun, maxCompetitors } from './types';

/**
 * API client. Every screen calls these functions (through the hooks in
 * api/hooks.ts), never the mock data directly.
 *
 * REAL (backend /api/v1, Phase 1): auth, account profile, plans, brand kit, business profile,
 * onboarding (logo analysis, brand builder, data upload, complete), brand options and palettes.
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
  chatbot?: ChatbotSettings;
  notifyMe?: string[];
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
  postsMem = null;
  filesMem = null;
  savedMem = null;
  imagesMem = null;
  creditsSpent = 0;
  spentBy = {};
};

/** In-memory file library for this page load. */
let filesMem: UploadedFile[] | null = null;
const files = () => {
  if (!filesMem) {
    const db = readDb();
    filesMem = db.isNewAccount ? structuredClone(db.setup?.files ?? []) : structuredClone(mock.demoFiles);
  }
  return filesMem;
};
const setFile = (id: string, patch: Partial<UploadedFile>) => {
  filesMem = files().map((f) => (f.id === id ? { ...f, ...patch } : f));
};

/** Mock intent detection for "chat with your data" (Arabic and English keywords). */
const intentRules: [AnswerIntent, RegExp][] = [
  ['low_product', /أقل|اقل|ضعيف|مش بيتباع|least|worst|lowest|weak/i],
  ['best_day', /يوم|إمتى|امتى|وقت|أيام|when|day|time|busiest/i],
  ['growth', /شهور|شهر|نمو|زيادة|زاد|اتغير|month|growth|grow|trend|compare/i],
  ['top_product', /منتج|بيتباع|أكتر|اكتر|مبيع|product|sell|best|top|most/i],
];
const detectIntent = (q: string): AnswerIntent => intentRules.find(([, re]) => re.test(q))?.[0] ?? 'unknown';

function salesAnalysis(fileId: string): FileAnalysis {
  const byProduct = [...mock.demoSales].sort((a, b) => b.revenue - a.revenue);
  const revenue = byProduct.reduce((sum, r) => sum + r.revenue, 0);
  const orders = mock.demoWeekdays.reduce((sum, d) => sum + d.orders, 0);
  const months = mock.demoMonthly;
  const growth = (months[months.length - 1].revenue - months[months.length - 2].revenue) / months[months.length - 2].revenue;
  const best = [...mock.demoWeekdays].sort((a, b) => b.orders - a.orders)[0];
  const low = byProduct[byProduct.length - 1];
  const top = byProduct[0];
  return {
    fileId,
    kind: 'sales',
    rows: orders,
    period: { from: '2026-11-01', to: '2026-11-30' },
    metrics: { revenue, orders, avgOrder: Math.round(revenue / orders), topProduct: top.product, growth },
    byProduct,
    byMonth: months,
    byWeekday: mock.demoWeekdays,
    insights: [
      { kind: 'top_product', tone: 'positive', params: { product: top.product, share: top.revenue / revenue } },
      { kind: 'growth', tone: 'positive', params: { growth } },
      { kind: 'best_day', tone: 'positive', params: { day: best.day } },
      { kind: 'low_product', tone: 'attention', params: { product: low.product, share: low.revenue / revenue } },
    ],
  };
}

function documentAnalysis(fileId: string): FileAnalysis {
  const d = mock.demoDocument;
  return {
    fileId,
    kind: 'document',
    rows: d.responses,
    document: { pages: d.pages, responses: d.responses },
    insights: [
      { kind: 'doc_praise', tone: 'positive', params: { topic: d.praise } },
      { kind: 'doc_request', tone: 'attention', params: { request: d.request } },
    ],
  };
}

/** In-memory post queue for this page load (approve / reject / edit change it). */
let postsMem: ScheduledPost[] | null = null;
const rawPosts = () => (postsMem ??= readDb().isNewAccount ? [] : structuredClone(mock.demoPosts));
/**
 * Posts as of now. Time passing changes status: a scheduled post whose time came is
 * published (unless Autopilot is paused), and a post still waiting for approval is
 * Missed: it is NOT published, and the owner can reschedule it.
 */
const posts = () => {
  const now = Date.now();
  const paused = autopilot().paused;
  postsMem = rawPosts().map((p) => {
    if (new Date(p.scheduledAt).getTime() > now) return p;
    if (p.status === 'pending') return { ...p, status: 'missed' as const };
    if (p.status === 'scheduled') return { ...p, status: paused ? ('missed' as const) : ('published' as const) };
    return p;
  });
  return postsMem;
};

const autopilot = (): AutopilotSettings => {
  const db = readDb();
  return db.autopilot ?? (db.isNewAccount ? mock.newAutopilot : mock.demoAutopilot);
};

/** One Telegram bot for the account: it publishes posts and answers customers. */
const telegramConnection = (): TelegramConnection => {
  const db = readDb();
  if (db.telegram) return db.telegram;
  if (db.isNewAccount) return db.setup?.telegram ? { connected: true, botName: 'nexa_demo_bot', tokenMasked: '••••••••', connectedAt: new Date().toISOString() } : { connected: false };
  return { connected: true, botName: 'benwhekaya_bot', tokenMasked: '7381294056:••••••••kQ9x', connectedAt: new Date(Date.now() - 30 * 86400000).toISOString() };
};
const telegramConnected = () => telegramConnection().connected;

/** Next slot on the audience's best day and time (used to reschedule with one click). */
const nextBestSlot = () => {
  const d = new Date();
  const [hh, mm] = mock.bestTime.time.split(':').map(Number);
  d.setDate(d.getDate() + ((mock.bestTime.day - d.getDay() + 7) % 7 || 7));
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
};

const planCredits: Record<User['plan'], number> = { free: 30, pro: 400, business: 1500 };
const teamLimit: Record<User['plan'], number> = { free: 1, pro: 2, business: 5 };

/** Credits spent on generations during this page load. */
let creditsSpent = 0;
/** The same spending, per tool (for the usage breakdown in Settings). */
let spentBy: Partial<Record<UsageTool, number>> = {};
const spend = (tool: UsageTool, n: number) => {
  creditsSpent += n;
  spentBy[tool] = (spentBy[tool] ?? 0) + n;
};
const currentUser = (): User => readDb().user ?? mock.demoUser;
const creditsNow = (): Credits => {
  const db = readDb();
  const total = planCredits[currentUser().plan];
  const base = db.credits ? { ...db.credits, total } : db.isNewAccount ? { used: 0, total, renewsAt: mock.demoCredits.renewsAt } : mock.demoCredits;
  return { ...base, used: base.used + creditsSpent };
};
/** What was spent before this page load, per tool (the demo account has a month of history). */
const baseUsage = (): Partial<Record<UsageTool, number>> => {
  const db = readDb();
  return db.credits || db.isNewAccount ? {} : mock.demoUsage;
};

/** Image library for this page load. */
let imagesMem: GeneratedImage[] | null = null;
const images = () => (imagesMem ??= readDb().isNewAccount ? [] : structuredClone(imagesMock.demoImages));

/** Saved content library for this page load. */
let savedMem: SavedContent[] | null = null;
const saved = () => (savedMem ??= readDb().isNewAccount ? [] : structuredClone(contentMock.demoSaved));

const generateContext = (): contentMock.GenerateContext => {
  const db = readDb();
  const brand = db.brand ?? mock.demoBrandKit;
  const business = db.business ?? mock.demoBusiness;
  return { brand: brand.brand_name, city: business.city || mock.demoBusiness.city, type: brand.business_type };
};

/* ---------- Occasions ---------- */

const DAY = 86400000;
const occasionState = () => readDb().occasions ?? { settings: { leadDays: 14 as const }, prefs: {}, campaigns: {} };
const saveOccasionState = (next: NonNullable<MockDb['occasions']>) => localStorage.setItem(DB_KEY, JSON.stringify({ ...readDb(), occasions: next }));

/** Whole days from today to the occasion (local dates). */
const daysUntil = (date: string) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / DAY);
};

/** A local time on the occasion day, `offset` days earlier, never in the past. */
const slot = (date: string, offset: number, hour: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const at = new Date(y, m - 1, d - offset, hour, 0, 0, 0);
  const soon = new Date(Date.now() + 2 * 3600000);
  soon.setMinutes(0, 0, 0);
  return (at.getTime() < soon.getTime() ? soon : at).toISOString();
};

const buildCampaign = (o: Occasion, preparedBy: OccasionCampaign['preparedBy'], variant = 0): OccasionCampaign => {
  const db = readDb();
  const brand = db.brand ?? mock.demoBrandKit;
  const g = generateContext();
  const lang = brand.language === 'english' ? 'en' : 'ar';
  const texts = campaignTexts(o, { lang, brand: g.brand, city: g.city, type: g.type, occasionName: i18n.t(o.nameKey, { lng: lang }) }, variant);
  const image: GeneratedImage = {
    id: `img_occ_${o.id}_${Date.now()}`,
    prompt: texts.headline,
    ratio: 'post',
    style: 'festive',
    useBrand: true,
    seed: variant * 3 + Math.floor(Math.random() * 300) * 3,
    colors: { ...brand.colors },
    brandName: brand.brand_name,
    logoUrl: brand.logo_url,
    createdAt: new Date().toISOString(),
  };
  return {
    occasionId: o.id,
    preparedBy,
    includeOffer: texts.includeOffer,
    offer: { title: texts.offerTitle, details: texts.offerDetails },
    greeting: { text: texts.greeting, image, scheduledAt: slot(o.date, 0, 10) },
    announcement: { text: texts.announcement, scheduledAt: slot(o.date, 3, 19) },
  };
};

const occasionViews = (): OccasionView[] => {
  const st = occasionState();
  const type = generateContext().type;
  const list = posts();
  return mock.demoOccasions
    .map((o) => ({ o, daysLeft: daysUntil(o.date) }))
    .filter(({ daysLeft }) => daysLeft >= 0 && daysLeft <= 366)
    .map(({ o, daysLeft }): OccasionView => {
      const pref = st.prefs[o.id] ?? {};
      const postCount = list.filter((p) => p.occasionId === o.id && p.status !== 'missed').length;
      const status = pref.off ? 'off' : postCount ? 'scheduled' : pref.ignored ? 'ignored' : st.campaigns[o.id] || daysLeft <= st.settings.leadDays ? 'ready' : 'upcoming';
      return { ...o, daysLeft, relevant: o.businessTypes === 'all' || o.businessTypes.includes(type), enabled: !pref.off, hidden: !!pref.hidden, status, postCount };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);
};

/* ---------- Competitors ---------- */

const writeDbField = (patch: Partial<MockDb>) => localStorage.setItem(DB_KEY, JSON.stringify({ ...readDb(), ...patch }));
const brandLang = (): 'ar' | 'en' => ((readDb().brand ?? mock.demoBrandKit).language === 'english' ? 'en' : 'ar');

const competitorList = (): Competitor[] => {
  const db = readDb();
  if (db.competitors) return db.competitors;
  // First visit: start from the competitors named in onboarding.
  const names = (db.business ?? (db.isNewAccount ? undefined : mock.demoBusiness))?.competitors ?? [];
  const type = generateContext().type;
  return names.map((name, i) => ({ id: `c_${i + 1}`, name, profile: competitorsMock.profileFor(name, type, brandLang()), addedAt: new Date(Date.now() - (20 - i) * DAY).toISOString() }));
};

const makeAnalysis = (list: Competitor[]): CompetitorAnalysis => {
  const you = competitorsMock.youProfile(generateContext().type, brandLang(), autopilot().postsPerWeek);
  return { ...competitorsMock.buildAnalysis(you, list, brandLang()), updatedAt: new Date().toISOString() };
};

const competitorAnalysis = (): CompetitorAnalysis | null => {
  const db = readDb();
  if (db.competitorAnalysis !== undefined) return db.competitorAnalysis;
  if (db.isNewAccount) return null;
  // The demo account was analysed two days ago.
  return { ...makeAnalysis(competitorList()), updatedAt: new Date(Date.now() - 2 * DAY - 3 * 3600000).toISOString() };
};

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

/* ---------- NEXA Assistant ---------- */

const uiLang = (): 'ar' | 'en' => (i18n.language === 'en' ? 'en' : 'ar');
const hasSales = () => files().some((f) => f.status === 'ready' && f.kind !== 'docx');

interface Reply {
  text: string;
  card?: AssistantCard;
  followUps: string[];
}

/** One answer: what the owner asked, read against the Brand Kit and their data. */
function assistantReply(question: string, variant: number): Reply {
  const lang = uiLang();
  const db = readDb();
  const brand = db.brand ?? mock.demoBrandKit;
  const user = db.user ?? mock.demoUser;
  const g = generateContext();
  const day = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long' }).format(new Date(2026, 10, 1 + mock.bestTime.day));
  const [hh, mm] = mock.bestTime.time.split(':').map(Number);
  const facts: assistantMock.AssistantFacts = {
    owner: user.name.split(' ')[0],
    brand: brand.brand_name,
    bestTime: { day, time: formatTime(new Date(2026, 0, 1, hh, mm), lang) },
    brandKit: { tone: assistantMock.toneName(brand.tone, lang), language: assistantMock.languageName(brand.language, lang) },
  };
  let key: assistantMock.ReplyKey = assistantMock.detectAssistantIntent(question);
  let card: AssistantCard | undefined;

  if (key === 'campaign') {
    const views = occasionViews().filter((o) => o.enabled);
    const wanted = assistantMock.occasionFromText(question);
    const view = views.find((o) => o.id === wanted) ?? views.find((o) => o.relevant && o.status !== 'scheduled') ?? views[0];
    if (!view) key = 'unknown';
    else {
      const c = buildCampaign(view, 'owner', variant);
      const name = i18n.t(view.nameKey, { lng: lang });
      facts.occasion = { name, date: formatDate(view.date, lang, { day: 'numeric', month: 'long' }), days: view.daysLeft, offer: c.includeOffer ? c.offer.title : undefined, sensitive: view.sensitive };
      card = {
        kind: 'campaign',
        occasionId: view.id,
        occasionName: name,
        date: view.date,
        sensitive: view.sensitive,
        offer: facts.occasion.offer,
        steps: [...(c.includeOffer ? [{ piece: 'announcement' as const, at: c.announcement.scheduledAt }] : []), { piece: 'greeting' as const, at: c.greeting.scheduledAt }],
      };
    }
  } else if (key === 'sales') {
    if (!hasSales()) {
      key = 'noSales';
      card = { kind: 'tool', tool: 'analyst' };
    } else {
      const a = salesAnalysis('assistant');
      const products = a.byProduct!;
      const total = a.metrics!.revenue;
      const growth = a.metrics!.growth;
      facts.sales = {
        revenue: formatCurrency(total, lang),
        top: products[0].product,
        topShare: formatPercent(products[0].revenue / total, lang),
        growth: formatPercent(Math.abs(growth), lang),
        growthUp: growth >= 0,
        low: products[products.length - 1].product,
      };
      card = { kind: 'chart', title: i18n.t('assistantPage.cards.salesTitle', { lng: lang }), data: products.map((p) => ({ label: p.product, value: p.revenue })) };
    }
  } else if (key === 'post' || key === 'image') {
    const fallback = hasSales() ? salesAnalysis('assistant').byProduct![0].product : brand.brand_name;
    facts.topic = assistantMock.topicFromText(question, fallback);
    // "my best seller" / "my weakest product" become the real product from the sales data.
    if (hasSales()) {
      const ranked = salesAnalysis('assistant').byProduct!;
      const offer = /عرض|offer|promo/i.test(question);
      if (/الأضعف|الاضعف|أقل|weakest|lowest/i.test(question)) facts.topic = offer ? `${lang === 'ar' ? 'عرض على' : 'An offer on'} ${ranked[ranked.length - 1].product}` : ranked[ranked.length - 1].product;
      else if (/الأكتر مبيع|الاكتر مبيع|best.?sell|top product/i.test(question)) facts.topic = ranked[0].product;
    }
    if (key === 'post') {
      const v = contentMock.buildVariant({ kind: 'post', topic: facts.topic, platform: 'telegram', goal: (db.business ?? mock.demoBusiness).goal, tone: brand.tone, language: brand.language }, variant, g);
      card = { kind: 'post', caption: v.text, topic: facts.topic };
    } else card = { kind: 'image', prompt: facts.topic };
  } else if (key === 'bestTime') {
    card = { kind: 'tool', tool: 'scheduler' };
  } else if (key === 'competitors') {
    const list = competitorList();
    const analysis = competitorAnalysis();
    facts.competitors = { count: list.length, strength: analysis?.swot.strengths[0], weakness: analysis?.swot.weaknesses[0] };
    card = { kind: 'tool', tool: 'competitors' };
  } else if (key === 'brand') {
    card = { kind: 'tool', tool: 'brand' };
  }

  return { text: assistantMock.replyText(key, facts, lang, variant), card, followUps: assistantMock.followUpsFor(key, lang) };
}

const assistantMessage = (r: Reply, at = new Date()): ChatMessage => ({ id: `a_${at.getTime()}_${Math.random().toString(36).slice(2, 6)}`, role: 'assistant', text: r.text, card: r.card, followUps: r.followUps, createdAt: at.toISOString() });

const conversations = (): Conversation[] => {
  const db = readDb();
  if (db.assistant) return db.assistant;
  if (db.isNewAccount) return [];
  // The demo account has a few earlier chats.
  return assistantMock.demoQuestions[uiLang()].map((q, i) => {
    const at = new Date(Date.now() - q.daysAgo * DAY - 2 * 3600000);
    const user: ChatMessage = { id: `u_demo_${i}`, role: 'user', text: q.text, createdAt: at.toISOString() };
    const reply = assistantMessage(assistantReply(q.text, 0), new Date(at.getTime() + 8000));
    return { id: `conv_demo_${i}`, title: assistantMock.titleFrom(q.text, uiLang()), updatedAt: reply.createdAt, messages: [user, reply] };
  });
};
const saveConversations = (list: Conversation[]) => writeDbField({ assistant: list });
const summary = ({ messages: _m, ...rest }: Conversation): ConversationSummary => rest;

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
  plans: {
    list: () => http<Plan[]>('GET', '/plans'),
    features: () => http<PlanFeatureRow[]>('GET', '/plans/features'),
  },
  credits: {
    get: () => respond<Credits>(creditsNow()),
    usage: () => {
      const base = baseUsage();
      const tools: UsageTool[] = ['content', 'images', 'occasions', 'autopilot', 'competitors'];
      return respond<CreditUsage[]>(tools.map((tool) => ({ tool, credits: (base[tool] ?? 0) + (spentBy[tool] ?? 0) })).sort((a, b) => b.credits - a.credits));
    },
  },
  account: {
    updateProfile: async (patch: Pick<User, 'name' | 'phone'>) => {
      const user = await http<User>('PATCH', '/account', { body: { name: patch.name, phone: patch.phone ?? '' } });
      mirror({ user });
      return user;
    },
    /** MOCK until the Settings phase: the screen does not send the passwords yet (POST /account/password exists). */
    changePassword: () => respond<{ ok: true }>({ ok: true }, 800),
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
    /** Demo checkout: no payment is processed. A new plan starts a fresh credit cycle. */
    changePlan: (plan: PlanId, billing: 'monthly' | 'yearly') => {
      const db = readDb();
      const user = { ...currentUser(), plan };
      const p = mock.plans.find((x) => x.id === plan)!;
      const amount = billing === 'yearly' ? p.yearlyMonthlyPrice * 12 : p.monthlyPrice;
      const invoices = db.invoices ?? (db.isNewAccount ? [] : mock.demoInvoices);
      const renewsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
      writeDbField({ user, credits: { used: 0, renewsAt }, invoices: amount > 0 ? [{ id: `inv_${Date.now()}`, date: new Date().toISOString(), plan, amount, status: 'paid' }, ...invoices] : invoices });
      creditsSpent = 0;
      spentBy = {};
      return respond<User>(user, 1200);
    },
  },
  notifications: {
    // A brand-new account has nothing to be notified about yet.
    list: () => respond<AppNotification[]>(readDb().isNewAccount ? [] : mock.demoNotifications),
  },
  posts: {
    list: () => respond<ScheduledPost[]>(posts()),
    /** Approve a post waiting for approval: it becomes scheduled. */
    approve: (id: string) => {
      postsMem = posts().map((p) => (p.id === id ? { ...p, status: 'scheduled' as const } : p));
      return respond({ ok: true as const }, 350);
    },
    /** Reject a post: it leaves the queue (restore() undoes it). */
    reject: (id: string) => {
      postsMem = posts().filter((p) => p.id !== id);
      return respond({ ok: true as const }, 350);
    },
    restore: (post: ScheduledPost) => {
      postsMem = [...posts(), post];
      return respond({ ok: true as const }, 200);
    },
    /** Create or save a post from the post editor. */
    create: (input: Pick<ScheduledPost, 'caption' | 'scheduledAt' | 'imageUrl' | 'platform'> & { draft?: boolean }) => {
      const post: ScheduledPost = { id: `p_${Date.now()}`, caption: input.caption, imageUrl: input.imageUrl, platform: input.platform, scheduledAt: input.scheduledAt, status: input.draft ? 'draft' : 'scheduled', source: 'manual' };
      postsMem = [...posts(), post];
      return respond(post, 450);
    },
    update: (id: string, patch: Partial<Pick<ScheduledPost, 'caption' | 'scheduledAt' | 'imageUrl' | 'platform' | 'status'>>) => {
      postsMem = posts().map((p) => (p.id === id ? { ...p, ...patch } : p));
      return respond({ ok: true as const }, 400);
    },
    approveMany: (ids: string[]) => {
      postsMem = posts().map((p) => (ids.includes(p.id) && p.status === 'pending' ? { ...p, status: 'scheduled' as const } : p));
      return respond({ ok: true as const }, 500);
    },
    /** One-click fix for a missed post: the next best time, approved. */
    reschedule: (id: string) => {
      const at = nextBestSlot();
      postsMem = posts().map((p) => (p.id === id ? { ...p, scheduledAt: at, status: 'scheduled' as const } : p));
      return respond({ scheduledAt: at }, 400);
    },
    /** Try a failed post again now (the mock always succeeds). */
    retry: (id: string) => {
      postsMem = posts().map((p) => (p.id === id ? { ...p, scheduledAt: new Date().toISOString(), status: 'published' as const } : p));
      return respond({ ok: true as const }, 900);
    },
    /** Move a post earlier or later in the queue: it swaps times with its neighbour. */
    move: (id: string, dir: -1 | 1) => {
      const queue = posts()
        .filter((p) => ['pending', 'scheduled', 'draft'].includes(p.status))
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
      const i = queue.findIndex((p) => p.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= queue.length) return respond({ ok: true as const }, 100);
      const [a, b] = [queue[i], queue[j]];
      postsMem = posts().map((p) => (p.id === a.id ? { ...p, scheduledAt: b.scheduledAt } : p.id === b.id ? { ...p, scheduledAt: a.scheduledAt } : p));
      return respond({ ok: true as const }, 250);
    },
    /** Schedule owner-written content on Telegram (the owner already reviewed it, so it is not pending). */
    schedule: (input: { caption: string; scheduledAt: string; imageUrl?: string }) => {
      const post: ScheduledPost = { id: `p_${Date.now()}`, caption: input.caption, imageUrl: input.imageUrl, platform: 'telegram', scheduledAt: input.scheduledAt, status: 'scheduled' };
      postsMem = [...posts(), post];
      return respond(post, 500);
    },
    updateCaption: (id: string, caption: string) => {
      postsMem = posts().map((p) => (p.id === id ? { ...p, caption } : p));
      return respond({ ok: true as const }, 350);
    },
  },
  dashboard: {
    summary: (): Promise<DashboardSummary> => {
      const db = readDb();
      const list = posts();
      const stats = {
        scheduledPosts: list.filter((p) => p.status === 'scheduled').length,
        pendingApprovals: list.filter((p) => p.status === 'pending').length,
        newMessages: db.isNewAccount ? 0 : mock.demoDashboard.newMessages,
      };
      if (!db.isNewAccount) {
        const top = [...mock.demoSales].sort((a, b) => b.revenue - a.revenue)[0];
        const suggestions: Suggestion[] = [
          { id: 's1', kind: 'post_top_product', params: { product: top.product }, href: '/app/content' },
          { id: 's2', kind: 'best_time', params: { day: 4, hour: 17 }, href: '/app/scheduler' },
          { id: 's3', kind: 'occasion', params: { occasion: 'occasions.newYear' }, href: '/app/occasions' },
        ];
        return respond({
          isNewAccount: false,
          stats,
          trends: mock.demoDashboard.trends,
          insight: (() => {
            const f = files().find((x) => x.status === 'ready' && x.kind !== 'docx');
            return f ? { fileName: f.name, analyzedAt: f.uploadedAt, records: mock.demoSales } : null;
          })(),
          suggestions,
          setup: mock.demoDashboard.setup,
        });
      }
      const file = files().find((f) => f.status === 'ready' && f.kind !== 'docx');
      const telegram = telegramConnected();
      const suggestions: Suggestion[] = [
        telegram
          ? { id: 's1', kind: 'first_post', params: {}, href: '/app/content' }
          : { id: 's1', kind: 'connect_telegram', params: {}, href: '/app/integrations' },
        { id: 's2', kind: 'occasion', params: { occasion: 'occasions.newYear' }, href: '/app/occasions' },
      ];
      return respond({
        isNewAccount: true,
        stats,
        trends: {},
        // Mock: an uploaded file is "analyzed" with the demo sales data.
        insight: file ? { fileName: file.name, analyzedAt: file.uploadedAt, records: mock.demoSales } : null,
        suggestions,
        setup: { brandKit: !!db.brand, telegram, dataFile: !!file, firstPost: false, autopilot: false, competitors: competitorList().length > 0 },
      });
    },
  },
  occasions: {
    list: () => respond<OccasionView[]>(occasionViews(), 300),
    settings: () => respond<OccasionSettings>(occasionState().settings, 150),
    updateSettings: (settings: OccasionSettings) => {
      saveOccasionState({ ...occasionState(), settings });
      return respond(settings, 350);
    },
    /** Turn suggestions on or off this year, hide for good, or ignore this year's campaign. */
    setPref: (id: string, patch: { off?: boolean; hidden?: boolean; ignored?: boolean }) => {
      const st = occasionState();
      saveOccasionState({ ...st, prefs: { ...st.prefs, [id]: { ...st.prefs[id], ...patch } } });
      return respond({ ok: true as const }, 300);
    },
    /** The campaign for an occasion, if one was prepared. Inside the reminder window the daily job already prepared it. */
    campaign: (id: string) => {
      const st = occasionState();
      const view = occasionViews().find((v) => v.id === id);
      if (!view) return fail(new ApiError('unknown'), 300);
      if (st.campaigns[id]) return respond<OccasionCampaign | null>(st.campaigns[id], 400);
      if (view.status === 'ready') {
        const made = buildCampaign(view, 'auto');
        saveOccasionState({ ...st, campaigns: { ...st.campaigns, [id]: made } });
        return respond<OccasionCampaign | null>(made, 1800);
      }
      return respond<OccasionCampaign | null>(null, 300);
    },
    /** Prepare a campaign before the daily job would (costs credits). */
    prepare: (id: string) => {
      const o = mock.demoOccasions.find((x) => x.id === id);
      if (!o) return fail(new ApiError('unknown'), 300);
      const c = creditsNow();
      if (c.total - c.used < campaignCost) return fail(new ApiError('no_credits'), 600);
      spend('occasions', campaignCost);
      const st = occasionState();
      const made = buildCampaign(o, 'owner');
      saveOccasionState({ ...st, campaigns: { ...st.campaigns, [id]: made }, prefs: { ...st.prefs, [id]: { ...st.prefs[id], ignored: false } } });
      return respond(made, 2600);
    },
    /** Another take on one piece (free). */
    regenerate: (id: string, piece: 'offer' | 'greeting' | 'image') => {
      const o = mock.demoOccasions.find((x) => x.id === id)!;
      const fresh = buildCampaign(o, 'owner', 1 + Math.floor(Math.random() * 3));
      return respond(piece === 'offer' ? { offer: fresh.offer, announcement: fresh.announcement } : piece === 'greeting' ? { greeting: fresh.greeting } : { image: fresh.greeting.image }, 1400);
    },
    /**
     * Approve and schedule the whole campaign: the greeting (with its image, also saved to the
     * library) and, with an offer, the announcement. The owner reviewed every piece here, so the
     * posts are scheduled, sensitive occasions included.
     */
    approve: (campaign: OccasionCampaign) => {
      const o = mock.demoOccasions.find((x) => x.id === campaign.occasionId)!;
      const base = { platform: 'telegram' as const, source: 'occasion' as const, sensitive: o.sensitive, occasionId: o.id, status: 'scheduled' as const };
      const made: ScheduledPost[] = [{ ...base, id: `p_occ_${Date.now()}_g`, caption: campaign.greeting.text, scheduledAt: campaign.greeting.scheduledAt, imageUrl: `image:${campaign.greeting.image.id}` }];
      if (campaign.includeOffer) made.push({ ...base, id: `p_occ_${Date.now()}_a`, caption: campaign.announcement.text, scheduledAt: campaign.announcement.scheduledAt });
      postsMem = [...posts(), ...made];
      imagesMem = [campaign.greeting.image, ...images().filter((i) => i.id !== campaign.greeting.image.id)];
      const st = occasionState();
      const { [o.id]: _done, ...rest } = st.campaigns;
      saveOccasionState({ ...st, campaigns: rest, prefs: { ...st.prefs, [o.id]: { ...st.prefs[o.id], ignored: false } } });
      return respond(made, 700);
    },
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
    connectTelegram: (token: string) =>
      /^\d{6,12}:[\w-]{30,}$/.test(token.trim())
        ? respond<{ botName: string }>({ botName: 'nexa_demo_bot' }, 1200)
        : fail(new ApiError('invalid_token'), 1200),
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
  analyst: {
    files: () => respond<UploadedFile[]>(files(), 300),
    /** Adds the file as "uploading"; the screen then calls process() to finish it. */
    add: (file: File) => {
      const item: UploadedFile = { id: `f_${Date.now()}`, name: file.name, sizeBytes: file.size, kind: fileKind(file.name), status: 'uploading', uploadedAt: new Date().toISOString() };
      filesMem = [item, ...files()];
      return respond(item, 50);
    },
    /** Mock upload + analysis: uploading for ~1.2 s, analyzing for ~3 s, then ready (empty files fail). */
    process: async (id: string, onStatus: (status: UploadedFile['status']) => void, sizeBytes?: number) => {
      setFile(id, { status: 'uploading', failReason: undefined });
      onStatus('uploading');
      await respond(null, 1200);
      if (sizeBytes === 0) {
        setFile(id, { status: 'failed', failReason: 'empty' });
        onStatus('failed');
        return;
      }
      setFile(id, { status: 'analyzing' });
      onStatus('analyzing');
      await respond(null, 3000);
      setFile(id, { status: 'ready' });
      onStatus('ready');
    },
    remove: (id: string) => {
      filesMem = files().filter((f) => f.id !== id);
      return respond({ ok: true as const }, 200);
    },
    /** Sample sheet for a new account that wants to try the analyst first. */
    addSample: () => {
      const item: UploadedFile = { ...mock.demoFiles[0], id: `f_sample_${Date.now()}`, uploadedAt: new Date().toISOString() };
      filesMem = [item, ...files()];
      return respond(item, 300);
    },
    analysis: (fileId: string) => {
      const file = files().find((f) => f.id === fileId);
      if (!file || file.status !== 'ready') return fail(new ApiError('unknown'), 400);
      return respond<FileAnalysis>(file.kind === 'docx' ? documentAnalysis(fileId) : salesAnalysis(fileId), 700);
    },
    ask: (fileId: string, question: string): Promise<AnalystAnswer> => {
      const file = files().find((f) => f.id === fileId);
      if (file?.kind === 'docx') {
        const d = mock.demoDocument;
        return respond({ intent: 'document', params: { responses: d.responses, topic: d.praise, request: d.request } }, 900);
      }
      const a = salesAnalysis(fileId);
      const intent = detectIntent(question);
      const top = a.byProduct![0];
      const low = a.byProduct![a.byProduct!.length - 1];
      const best = [...a.byWeekday!].sort((x, y) => y.orders - x.orders)[0];
      const answers: Record<AnswerIntent, AnalystAnswer> = {
        top_product: { intent, params: { product: top.product, units: top.units, revenue: top.revenue, share: top.revenue / a.metrics!.revenue }, attachment: 'products' },
        best_day: { intent, params: { day: best.day, orders: best.orders }, attachment: 'weekdays' },
        growth: { intent, params: { growth: a.metrics!.growth, revenue: a.metrics!.revenue }, attachment: 'months' },
        low_product: { intent, params: { product: low.product, share: low.revenue / a.metrics!.revenue }, attachment: 'table' },
        document: { intent: 'unknown', params: {} },
        unknown: { intent: 'unknown', params: {} },
      };
      return respond(answers[intent], 900);
    },
  },
  competitors: {
    list: () => respond<Competitor[]>(competitorList(), 300),
    analysis: () => respond<CompetitorAnalysis | null>(competitorAnalysis(), 300),
    /** Add by name or page link. Reading the public page takes a moment. */
    add: (input: string) => {
      const list = competitorList();
      const { name, link } = nameFromInput(input);
      if (list.length >= maxCompetitors) return fail(new ApiError('limit'), 300);
      if (list.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) return fail(new ApiError('duplicate'), 300);
      const c: Competitor = { id: `c_${Date.now()}`, name, link, profile: competitorsMock.profileFor(name, generateContext().type, brandLang()), addedAt: new Date().toISOString() };
      writeDbField({ competitors: [...list, c], competitorAnalysis: competitorAnalysis() });
      return respond(c, 1500);
    },
    remove: (id: string) => {
      writeDbField({ competitors: competitorList().filter((c) => c.id !== id), competitorAnalysis: competitorAnalysis() });
      return respond({ ok: true as const }, 300);
    },
    restore: (c: Competitor) => {
      const list = competitorList().filter((x) => x.id !== c.id);
      writeDbField({ competitors: [...list, c].sort((a, b) => a.addedAt.localeCompare(b.addedAt)), competitorAnalysis: competitorAnalysis() });
      return respond({ ok: true as const }, 300);
    },
    /** Re-read every competitor and rebuild the SWOT and recommendations. */
    refresh: () => {
      const list = competitorList();
      if (!list.length) return fail(new ApiError('unknown'), 300);
      const c = creditsNow();
      if (c.total - c.used < analysisCost) return fail(new ApiError('no_credits'), 600);
      spend('competitors', analysisCost);
      const made = makeAnalysis(list);
      writeDbField({ competitors: list, competitorAnalysis: made });
      return respond(made, 3000);
    },
  },
  assistant: {
    conversations: () => respond<ConversationSummary[]>([...conversations()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summary), 250),
    conversation: (id: string) => {
      const c = conversations().find((x) => x.id === id);
      return c ? respond<Conversation>(c, 250) : fail(new ApiError('unknown'), 250);
    },
    /** Sends a question; starts a conversation when there is none. Answers take a moment, like a model. */
    send: (conversationId: string | null, text: string) => {
      const list = conversations();
      const now = new Date();
      const user: ChatMessage = { id: `u_${now.getTime()}`, role: 'user', text, createdAt: now.toISOString() };
      const reply = assistantMessage(assistantReply(text, 0), new Date(now.getTime() + 1));
      const existing = conversationId ? list.find((c) => c.id === conversationId) : undefined;
      const conv: Conversation = existing
        ? { ...existing, updatedAt: reply.createdAt, messages: [...existing.messages, user, reply] }
        : { id: `conv_${now.getTime()}`, title: assistantMock.titleFrom(text, uiLang()), updatedAt: reply.createdAt, messages: [user, reply] };
      saveConversations([conv, ...list.filter((c) => c.id !== conv.id)]);
      return respond({ conversationId: conv.id, user, reply }, 1100);
    },
    /** Another answer to the same question. */
    regenerate: (conversationId: string, messageId: string) => {
      const list = conversations();
      const conv = list.find((c) => c.id === conversationId);
      const index = conv?.messages.findIndex((m) => m.id === messageId) ?? -1;
      const question = conv && [...conv.messages.slice(0, index)].reverse().find((m) => m.role === 'user');
      if (!conv || index < 0 || !question) return fail(new ApiError('unknown'), 250);
      // Try the next variants until the answer (or its card) actually differs from the one shown.
      const old = conv.messages[index];
      const same = (r: Reply) => r.text === old.text && JSON.stringify(r.card) === JSON.stringify(old.card);
      let r = assistantReply(question.text, 1);
      for (let v = 2; v < 8 && same(r); v++) r = assistantReply(question.text, v);
      const reply = assistantMessage(r);
      const messages = conv.messages.map((m, i) => (i === index ? reply : m));
      saveConversations(list.map((c) => (c.id === conv.id ? { ...c, messages, updatedAt: reply.createdAt } : c)));
      return respond(reply, 1100);
    },
    remove: (id: string) => {
      const list = conversations();
      const removed = list.find((c) => c.id === id);
      saveConversations(list.filter((c) => c.id !== id));
      return respond({ removed }, 200);
    },
    restore: (conv: Conversation) => {
      saveConversations([conv, ...conversations().filter((c) => c.id !== conv.id)]);
      return respond({ ok: true as const }, 200);
    },
  },
  telegram: {
    get: () => respond<TelegramConnection>(telegramConnection(), 200),
    /** Mock check of a bot token (format only). Only a masked copy is kept. */
    connect: (token: string) => {
      const t = token.trim();
      if (!/^\d{6,12}:[\w-]{30,}$/.test(t)) return fail(new ApiError('invalid_token'), 1200);
      const conn: TelegramConnection = { connected: true, botName: `${generateContext().brand === mock.demoBrandKit.brand_name ? 'benwhekaya' : 'nexa_shop'}_bot`, tokenMasked: `${t.split(':')[0]}:••••••••${t.slice(-4)}`, connectedAt: new Date().toISOString() };
      writeDbField({ telegram: conn });
      return respond(conn, 1200);
    },
    disconnect: () => {
      writeDbField({ telegram: { connected: false } });
      return respond({ ok: true as const }, 400);
    },
  },
  chatbot: {
    get: () => {
      const db = readDb();
      const brand = db.brand ?? mock.demoBrandKit;
      return respond<ChatbotSettings>(db.chatbot ?? (db.isNewAccount ? chatbotMock.emptyChatbot(brand.tone) : chatbotMock.demoChatbot), 300);
    },
    save: (settings: ChatbotSettings) => {
      writeDbField({ chatbot: settings });
      return respond(settings, 600);
    },
    /** What the business profile and sales sheet already know (to fill the form in one click). */
    importInfo: () => {
      const db = readDb();
      const business = db.business ?? mock.demoBusiness;
      const products = hasSales() ? salesAnalysis('import').byProduct!.map((p) => `${p.product}: ${Math.round(p.revenue / p.units)} ${uiLang() === 'ar' ? 'ج.م' : 'EGP'}`) : [];
      return respond(chatbotMock.importFromBusiness(business, products), 700);
    },
    /** The test chat answers from the settings on screen, saved or not. */
    test: (question: string, settings: ChatbotSettings) => respond(chatbotMock.botReply(question, settings), 700),
  },
  inbox: {
    list: () => respond<InboxConversation[]>(readDb().isNewAccount ? [] : chatbotMock.demoInbox, 300),
    notifyList: () => respond<string[]>(readDb().notifyMe ?? [], 100),
    notifyMe: (channel: InboxChannel | string) => {
      const list = readDb().notifyMe ?? [];
      writeDbField({ notifyMe: list.includes(channel) ? list : [...list, channel] });
      return respond({ ok: true as const }, 400);
    },
  },
  autopilot: {
    get: () => respond<AutopilotSettings>(autopilot(), 250),
    update: (settings: AutopilotSettings) => {
      const db = readDb();
      localStorage.setItem(DB_KEY, JSON.stringify({ ...db, autopilot: settings }));
      return respond(settings, 400);
    },
    bestTime: () => respond<BestTime>(mock.bestTime, 150),
    telegram: () => respond(telegramConnected(), 100),
    /**
     * Next week's plan from the settings. Status follows the mode: drafts (manual),
     * waiting for approval (with approval) or scheduled (fully automatic).
     * Costs 1 credit per post.
     */
    generatePlan: (): Promise<ScheduledPost[]> => {
      const s = autopilot();
      const c = creditsNow();
      if (c.total - c.used < s.postsPerWeek) return fail(new ApiError('no_credits'), 600);
      const slots: Date[] = [];
      const days = s.days.length ? s.days : [4];
      const times = s.times.length ? s.times : ['19:00'];
      for (let offset = 1; offset <= 14 && slots.length < s.postsPerWeek; offset++) {
        const d = new Date();
        d.setDate(d.getDate() + offset);
        if (!days.includes(d.getDay())) continue;
        const [hh, mm] = times[slots.length % times.length].split(':').map(Number);
        d.setHours(hh, mm, 0, 0);
        if (!posts().some((p) => p.scheduledAt === d.toISOString())) slots.push(d);
      }
      spend('autopilot', slots.length);
      const g = generateContext();
      const ideas = contentMock.topicIdeas[g.type];
      const status = s.mode === 'manual' ? 'draft' : s.mode === 'approval' ? 'pending' : 'scheduled';
      const made = slots.map((d, i): ScheduledPost => {
        const v = contentMock.buildVariant({ kind: 'post', topic: ideas[i % ideas.length], platform: 'telegram', goal: 'sales', tone: (readDb().brand ?? mock.demoBrandKit).tone, language: (readDb().brand ?? mock.demoBrandKit).language }, i, g);
        return { id: `p_plan_${Date.now()}_${i}`, caption: v.text, platform: 'telegram', scheduledAt: d.toISOString(), status, source: 'autopilot' };
      });
      postsMem = [...posts(), ...made];
      return respond(made, 2400);
    },
  },
  content: {
    suggestHashtags: (text: string) => {
      const g = generateContext();
      const v = contentMock.buildVariant({ kind: 'hashtags', topic: text.split(/\s+/).slice(0, 2).join(' ') || g.brand, platform: 'instagram', goal: 'sales', tone: 'friendly', language: /[a-z]/i.test(text) && !/[\u0600-\u06FF]/.test(text) ? 'english' : 'egyptian' }, Math.floor(Math.random() * 2), g);
      return respond(v.hashtags.slice(0, 5), 500);
    },
    saved: () => respond<SavedContent[]>(saved(), 300),
    /** Three variations for the brief. Costs contentCost[kind] credits. */
    generate: (brief: ContentBrief): Promise<ContentVariant[]> => {
      const cost = contentCost[brief.kind];
      const c = creditsNow();
      if (c.total - c.used < cost) return fail(new ApiError('no_credits'), 600);
      spend('content', cost);
      const g = generateContext();
      const count = contentMock.templateCount(brief.kind);
      const start = brief.kind === 'hashtags' ? 0 : Math.floor(Math.random() * count);
      return respond([0, 1, 2].map((i) => contentMock.buildVariant(brief, (start + i) % count, g)), 1800);
    },
    /** A fresh take on one card, different from the ones on screen. Included in the generation's cost. */
    regenerate: (brief: ContentBrief, replaceId: string, onScreen: string[]): Promise<ContentVariant> => {
      const count = contentMock.templateCount(brief.kind);
      const used = new Set(onScreen.map(contentMock.templateIndex));
      const current = contentMock.templateIndex(replaceId);
      let next = current;
      if (brief.kind === 'hashtags') next = current + 3;
      else for (let i = 1; i <= count; i++) if (!used.has((current + i) % count)) { next = (current + i) % count; break; }
      if (next === current) next = (current + 1) % count;
      return respond(contentMock.buildVariant(brief, next, generateContext()), 1200);
    },
    save: (variant: ContentVariant, brief: ContentBrief) => {
      const item: SavedContent = { ...variant, id: `s_${Date.now()}`, brief, savedAt: new Date().toISOString() };
      savedMem = [item, ...saved()];
      return respond(item, 300);
    },
    update: (id: string, patch: Partial<ContentVariant>) => {
      savedMem = saved().map((s) => (s.id === id ? { ...s, ...patch } : s));
      return respond({ ok: true as const }, 300);
    },
    remove: (id: string) => {
      savedMem = saved().filter((s) => s.id !== id);
      return respond({ ok: true as const }, 300);
    },
    restore: (item: SavedContent) => {
      savedMem = [item, ...saved()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      return respond({ ok: true as const }, 200);
    },
    ideas: () => respond<string[]>(contentMock.topicIdeas[generateContext().type], 150),
    /** Whether scheduling can publish (Telegram connected). */
    canSchedule: () => respond(telegramConnected(), 100),
  },
  images: {
    list: () => respond<GeneratedImage[]>(images(), 300),
    ideas: () => respond<string[]>(imagesMock.promptIdeas[generateContext().type], 150),
    /** Generates imagesPerRun images for the request (they also land in the library). */
    generate: (req: ImageRequest): Promise<GeneratedImage[]> => {
      const c = creditsNow();
      if (c.total - c.used < imageCost) return fail(new ApiError('no_credits'), 600);
      spend('images', imageCost);
      const db = readDb();
      const brand = db.brand ?? mock.demoBrandKit;
      const base = Date.now();
      const made = Array.from({ length: imagesPerRun }, (_, i): GeneratedImage => ({
        ...req,
        prompt: req.prompt.trim(),
        id: `img_${base}_${i}`,
        // seed % 3 picks the color roles, so the run's images differ from each other.
        seed: i + 3 * Math.floor(Math.random() * 1000),
        colors: req.useBrand ? { ...brand.colors } : imagesMock.stylePalettes[req.style],
        brandName: brand.brand_name,
        logoUrl: brand.logo_url,
        createdAt: new Date(base + i).toISOString(),
      }));
      imagesMem = [...made, ...images()];
      return respond(made, 3200);
    },
    /** Another take on one image, with the same settings. Included in the run's cost. */
    regenerate: (id: string): Promise<GeneratedImage> => {
      const old = images().find((x) => x.id === id);
      if (!old) return fail(new ApiError('unknown'));
      const next = { ...old, seed: old.seed + 3 * (1 + Math.floor(Math.random() * 300)) + 1, createdAt: new Date().toISOString() };
      imagesMem = images().map((x) => (x.id === id ? next : x));
      return respond(next, 2000);
    },
    remove: (id: string) => {
      imagesMem = images().filter((x) => x.id !== id);
      return respond({ ok: true as const }, 300);
    },
    restore: (img: GeneratedImage) => {
      imagesMem = [img, ...images()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return respond({ ok: true as const }, 200);
    },
  },
  data: {
    files: () => respond<UploadedFile[]>(mock.demoFiles),
    sales: () => respond<SalesRecord[]>(mock.demoSales),
    chat: () => respond<ChatMessage[]>(mock.demoChat),
  },
};
