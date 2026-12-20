import type {
  Plan, PlanFeatureRow,
  AppNotification, BrandKit, BusinessProfile, ChatMessage, Credits,
  SalesRecord, ScheduledPost, UploadedFile, User, BrandColors, BusinessType, FontPairing, Tone, MonthlyPoint, WeekdayPoint, AutopilotSettings, BestTime, UsageTool, NotificationPrefs, TeamMember, Invoice } from '../types';

/*
  Demo brand: "بن وحكاية" (Ben w Hekaya), a specialty cafe near a university,
  owned by Kareem. Content strings here are customer data (what an owner would
  type or the AI would generate), not interface text.
*/

const day = 24 * 60 * 60 * 1000;
const now = Date.now();
const iso = (offsetDays: number, hour = 10) => {
  const d = new Date(now + offsetDays * day);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

export const demoUser: User = {
  id: 'u_kareem',
  name: 'كريم',
  email: 'kareem@benwhekaya.example',
  plan: 'pro',
};

/** Emails that trigger mock auth errors, so error states can be tested. */
export const demoAuth = {
  wrongEmail: 'wrong@example.com',
  takenEmail: 'taken@example.com',
};

export const demoBrandKit: BrandKit = {
  brand_name: 'بن وحكاية',
  business_type: 'cafe',
  colors: { primary: '#6B3E26', secondary: '#F3E6D8', accent: '#C8873A' },
  fonts: { heading: 'Readex Pro', body: 'IBM Plex Sans Arabic' },
  tone: 'youthful',
  language: 'egyptian',
  style: 'warm, cozy, student-friendly',
  logo_url: '',
};

export const demoBusiness: BusinessProfile = {
  name: 'بن وحكاية',
  type: 'cafe',
  description: 'كافيه قهوة مختصة ومشروبات باردة قريب من الجامعة',
  city: 'القاهرة',
  offering: 'products',
  audience: { ageRange: [18, 26], interests: ['قهوة', 'مذاكرة', 'خروجات'], area: 'حول الجامعة' },
  goal: 'sales',
  monthlyBudget: 3000,
  competitors: ['كافيه الركن', 'بينز آند بوكس'],
};

export const demoCredits: Credits = { used: 160, total: 400, renewsAt: iso(12) };

export const demoNotifications: AppNotification[] = [
  { id: 'n1', kind: 'approval', params: { count: 3 }, createdAt: iso(0, 9), read: false, href: '/app/scheduler' },
  { id: 'n2', kind: 'occasion', params: { occasion: 'occasions.mothersDay', days: 9 }, createdAt: iso(-1, 18), read: false, href: '/app/occasions' },
  { id: 'n3', kind: 'publish_failed', params: { platform: 'Telegram' }, createdAt: iso(-2, 14), read: true, href: '/app/scheduler' },
  { id: 'n4', kind: 'credits_low', params: { left: 40 }, createdAt: iso(-3, 11), read: true, href: '/app/settings?tab=billing' },
];

export const demoPosts: ScheduledPost[] = [
  { id: 'p1', caption: 'جرّب السبانش لاتيه الجديد! طعم غني وسعر طلبة، مستنيينك النهارده.', platform: 'telegram', scheduledAt: iso(1, 17), status: 'pending', source: 'autopilot' },
  { id: 'p2', caption: 'الامتحانات قربت؟ ركن المذاكرة عندنا فاضي ومستنيك، والواي فاي سريع.', platform: 'telegram', scheduledAt: iso(2, 12), status: 'scheduled', source: 'autopilot' },
  { id: 'p3', caption: 'آيس كوفي بالكراميل، الحل المثالي لحر الظهر.', platform: 'telegram', scheduledAt: iso(-1, 15), status: 'published', source: 'autopilot' },
  { id: 'p4', caption: 'خصم 10% لكل طالب يوري الكارنيه طول الأسبوع.', platform: 'telegram', scheduledAt: iso(-2, 10), status: 'failed', source: 'autopilot' },
  { id: 'p5', caption: 'صباح الخير! أول قهوة النهارده علينا لأول 10 زباين.', platform: 'telegram', scheduledAt: iso(4, 9), status: 'draft', source: 'autopilot' },
  { id: 'p7', caption: 'عرض الصبح: أي مشروب سخن + كرواسون بـ 60 جنيه بس، من 8 لـ 11.', platform: 'telegram', scheduledAt: iso(1, 9), status: 'pending', source: 'autopilot' },
  { id: 'p8', caption: 'قعدة المذاكرة بقت أحلى: اشحن موبايلك على كل ترابيزة، واطلب قهوتك من غير ما تقوم من مكانك. تعالى جرّب النهارده وقولنا رأيك!', platform: 'telegram', scheduledAt: iso(3, 19), status: 'pending', source: 'autopilot' },
  { id: 'p6', caption: 'سهرة الويك إند: موسيقى هادية وكيكة الشوكولاتة الجديدة.', platform: 'telegram', scheduledAt: iso(-3, 20), status: 'missed', source: 'autopilot' },
  { id: 'p9', caption: 'الموكا بالبندق رجعت! طعم الشتا اللي بتستناه كل سنة ☕', platform: 'telegram', scheduledAt: iso(-5, 19), status: 'published', source: 'autopilot' },
  { id: 'p10', caption: 'الواي فاي بقى أسرع والشواحن على كل ترابيزة. ركن المذاكرة مستنيك.', platform: 'telegram', scheduledAt: iso(-7, 12), status: 'published', source: 'manual' },
  { id: 'p11', caption: 'كل سنة وإنتم طيبين بمناسبة عيد الميلاد المجيد 🎄 من كل فريق بن وحكاية.', platform: 'telegram', scheduledAt: '2027-01-07T10:00:00.000Z', status: 'pending', source: 'occasion', sensitive: true, occasionId: 'o5' },
  { id: 'p13', caption: 'عرض الويك إند: 2 آيس كوفي بسعر 1 من 6 لـ 9 بالليل.', platform: 'telegram', scheduledAt: iso(6, 18), status: 'scheduled', source: 'autopilot' },
];

export const demoAutopilot: AutopilotSettings = {
  mode: 'approval',
  paused: false,
  configured: true,
  postsPerWeek: 4,
  days: [6, 1, 3, 4],
  times: ['09:00', '19:00'],
  platforms: ['telegram'],
};

export const newAutopilot: AutopilotSettings = { ...demoAutopilot, configured: false, postsPerWeek: 3, days: [6, 2, 4] };

/** Best posting time for the demo audience (students): Thursday evening. */
export const bestTime: BestTime = { day: 4, time: '19:00', source: 'default' };

export { occasions as demoOccasions } from './occasions';

export const demoSales: SalesRecord[] = [
  { product: 'لاتيه', units: 420, revenue: 29400, month: '2026-11' },
  { product: 'آيس كوفي', units: 310, revenue: 21700, month: '2026-11' },
  { product: 'موكا', units: 190, revenue: 14250, month: '2026-11' },
  { product: 'شاي', units: 260, revenue: 7800, month: '2026-11' },
  { product: 'حلويات', units: 150, revenue: 9000, month: '2026-11' },
];

export const demoFiles: UploadedFile[] = [
  { id: 'f1', name: 'sales-november.xlsx', sizeBytes: 48200, kind: 'xlsx', status: 'ready', uploadedAt: iso(-4) },
  { id: 'f3', name: 'customer-feedback.docx', sizeBytes: 22400, kind: 'docx', status: 'ready', uploadedAt: iso(-6) },
  { id: 'f2', name: 'sales-2025-old.xls', sizeBytes: 3100, kind: 'xlsx', status: 'failed', failReason: 'corrupted', uploadedAt: iso(-9) },
];

export const demoChat: ChatMessage[] = [
  { id: 'm1', role: 'user', text: 'إيه أكتر منتج بيتباع؟', createdAt: iso(0, 11) },
  { id: 'm2', role: 'assistant', text: 'اللاتيه هو الأكتر مبيعاً الشهر اللي فات: 420 كوباية بإيراد 29,400 جنيه، يعني حوالي 36% من الإيراد. الآيس كوفي جاي بعده.', createdAt: iso(0, 11) },
];

/* Placeholder prices in EGP. Yearly billing = 2 months free. */
export const plans: Plan[] = [
  { id: 'free', monthlyPrice: 0, yearlyMonthlyPrice: 0, credits: 30, highlights: ['brandKit', 'content', 'analyst', 'telegram', 'occasionsBasic'] },
  { id: 'pro', monthlyPrice: 299, yearlyMonthlyPrice: 249, credits: 400, recommended: true, highlights: ['everythingFree', 'images', 'autopilot', 'occasions', 'chatbot', 'competitors'] },
  { id: 'business', monthlyPrice: 799, yearlyMonthlyPrice: 666, credits: 1500, highlights: ['everythingPro', 'brands', 'team', 'reports', 'priority'] },
];

export const planFeatureRows: PlanFeatureRow[] = [
  { id: 'credits', values: { free: 30, pro: 400, business: 1500 } },
  { id: 'brands', values: { free: 1, pro: 1, business: 3 } },
  { id: 'team', values: { free: 1, pro: 2, business: 5 } },
  { id: 'analyst', values: { free: true, pro: true, business: true } },
  { id: 'content', values: { free: true, pro: true, business: true } },
  { id: 'images', values: { free: false, pro: true, business: true } },
  { id: 'scheduler', values: { free: true, pro: true, business: true } },
  { id: 'autopilot', values: { free: false, pro: true, business: true } },
  { id: 'occasions', values: { free: true, pro: true, business: true } },
  { id: 'competitors', values: { free: false, pro: true, business: true } },
  { id: 'chatbot', values: { free: false, pro: true, business: true } },
  { id: 'assistant', values: { free: true, pro: true, business: true } },
  { id: 'reports', values: { free: false, pro: false, business: true } },
  { id: 'support', values: { free: false, pro: false, business: true } },
];

// ---- Onboarding (mock AI suggestions) ----

/** Style tags the Brand Kit review offers (labels in onboarding.styleTags.*). */
export const styleTagIds = ['warm', 'modern', 'minimal', 'playful', 'elegant', 'bold', 'natural', 'classic'];

export const fontPairings: FontPairing[] = [
  { id: 'modern', heading: 'Readex Pro', body: 'IBM Plex Sans Arabic' },
  { id: 'clean', heading: 'IBM Plex Sans Arabic', body: 'IBM Plex Sans Arabic' },
  { id: 'friendly', heading: 'Readex Pro', body: 'Readex Pro' },
];

/** Starting palettes per business type (used when a logo can't be read and by the brand builder). */
export const typePalettes: Record<BusinessType, BrandColors[]> = {
  cafe: [
    { primary: '#6B3E26', secondary: '#F3E6D8', accent: '#C8873A' },
    { primary: '#2F4F3A', secondary: '#EFE9DD', accent: '#D08C3C' },
    { primary: '#1F2A44', secondary: '#F5EFE6', accent: '#B5651D' },
  ],
  restaurant: [
    { primary: '#9B2C2C', secondary: '#FFF4E5', accent: '#E0A100' },
    { primary: '#264653', secondary: '#F4F1DE', accent: '#E76F51' },
    { primary: '#3D2C2E', secondary: '#FAF3EB', accent: '#D4A373' },
  ],
  pharmacy: [
    { primary: '#0E7C66', secondary: '#E8F6F2', accent: '#2563EB' },
    { primary: '#1D4ED8', secondary: '#EEF4FF', accent: '#10B981' },
    { primary: '#0F766E', secondary: '#F0FDFA', accent: '#F59E0B' },
  ],
  online_store: [
    { primary: '#7C2D92', secondary: '#FAF5FF', accent: '#F97316' },
    { primary: '#111827', secondary: '#F9FAFB', accent: '#EF4444' },
    { primary: '#BE185D', secondary: '#FDF2F8', accent: '#0EA5E9' },
  ],
  services: [
    { primary: '#1E3A8A', secondary: '#EFF6FF', accent: '#F59E0B' },
    { primary: '#334155', secondary: '#F8FAFC', accent: '#0EA5E9' },
    { primary: '#065F46', secondary: '#ECFDF5', accent: '#6366F1' },
  ],
  other: [
    { primary: '#4338CA', secondary: '#EEF2FF', accent: '#F59E0B' },
    { primary: '#0F172A', secondary: '#F1F5F9', accent: '#14B8A6' },
    { primary: '#B45309', secondary: '#FFFBEB', accent: '#2563EB' },
  ],
};

export const typeDefaults: Record<BusinessType, { tone: Tone; styleTags: string[] }> = {
  cafe: { tone: 'youthful', styleTags: ['warm', 'modern'] },
  restaurant: { tone: 'friendly', styleTags: ['warm', 'bold'] },
  pharmacy: { tone: 'formal', styleTags: ['minimal', 'natural'] },
  online_store: { tone: 'friendly', styleTags: ['modern', 'bold'] },
  services: { tone: 'formal', styleTags: ['minimal', 'classic'] },
  other: { tone: 'friendly', styleTags: ['modern'] },
};

/** Dashboard numbers for the demo account (Kareem). */
export const demoDashboard = {
  newMessages: 7,
  trends: { scheduledPosts: 0.25, newMessages: 0.4 },
  setup: { brandKit: true, telegram: true, dataFile: true, firstPost: true, autopilot: true, competitors: true },
};

/** Six months of revenue for the demo sales sheet (November matches demoSales). */
export const demoMonthly: MonthlyPoint[] = [
  { month: '2026-06', revenue: 52000 },
  { month: '2026-07', revenue: 58500 },
  { month: '2026-08', revenue: 61200 },
  { month: '2026-09', revenue: 66800 },
  { month: '2026-10', revenue: 74100 },
  { month: '2026-11', revenue: 82150 },
];

/** Orders per weekday in November (0 = Sunday). Thursday is the busiest. */
export const demoWeekdays: WeekdayPoint[] = [
  { day: 6, orders: 235 },
  { day: 0, orders: 160 },
  { day: 1, orders: 170 },
  { day: 2, orders: 175 },
  { day: 3, orders: 190 },
  { day: 4, orders: 260 },
  { day: 5, orders: 140 },
];

/** Findings from the demo Word file (customer feedback survey). */
export const demoDocument = { pages: 4, responses: 38, praise: 'الواي فاي وركن المذاكرة', request: 'أكل خفيف زي السندوتشات' };

/** This month's spending before today, per tool (sums to demoCredits.used). */
export const demoUsage: Record<UsageTool, number> = { content: 58, images: 52, autopilot: 22, occasions: 20, competitors: 8 };

export const defaultNotificationPrefs: NotificationPrefs = { approvals: true, occasions: true, failures: true, creditsLow: true, weekly: false, email: true, telegram: false };

export const demoTeam: TeamMember[] = [{ id: 'm_1', name: 'منى', email: 'mona@benwhekaya.example', role: 'editor', status: 'active' }];

export const demoInvoices: Invoice[] = [
  { id: 'inv_3', date: iso(-18), plan: 'pro', amount: 299, status: 'paid' },
  { id: 'inv_2', date: iso(-48), plan: 'pro', amount: 299, status: 'paid' },
  { id: 'inv_1', date: iso(-78), plan: 'pro', amount: 299, status: 'paid' },
];
