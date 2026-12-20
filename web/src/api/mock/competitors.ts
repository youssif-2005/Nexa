import type { BusinessType, CompetitorAnalysis, CompetitorProfile, Recommendation } from '../types';

/*
  Mock competitor research. The real backend would read the competitors' public pages; here each
  profile is built from pools per business type, seeded by the name so it stays the same.
  These strings are generated content (like a model's output), not interface text.
*/

type L = 'ar' | 'en';
type Pool = { products: string[]; themes: string[]; strengths: string[] };
type Family = 'cafe' | 'restaurant' | 'pharmacy' | 'general';

const family = (t: BusinessType): Family => (t === 'cafe' || t === 'restaurant' || t === 'pharmacy' ? t : 'general');

const pools: Record<Family, Record<L, Pool>> = {
  cafe: {
    ar: {
      products: ['قهوة مختصة', 'مشروبات باردة', 'حلويات', 'فطار', 'سموزي', 'شاي', 'ساندوتشات'],
      themes: ['عروض يومية', 'صور المشروبات', 'فيديوهات قصيرة', 'أجواء المكان', 'مسابقات', 'محتوى من العملاء', 'أغاني ومزيكا'],
      strengths: ['مكان واسع', 'أسعار مناسبة للطلبة', 'ديكور مميز', 'سرعة في الخدمة', 'متابعين كتير', 'فيديوهات بتتشاف كتير'],
    },
    en: {
      products: ['Specialty coffee', 'Cold drinks', 'Desserts', 'Breakfast', 'Smoothies', 'Tea', 'Sandwiches'],
      themes: ['Daily deals', 'Drink photos', 'Short videos', 'Place vibes', 'Giveaways', 'Customer content', 'Music nights'],
      strengths: ['Big space', 'Student-friendly prices', 'Standout decor', 'Fast service', 'Large following', 'Popular videos'],
    },
  },
  restaurant: {
    ar: {
      products: ['مشويات', 'أكل بيتي', 'بيتزا', 'ساندوتشات', 'حلويات', 'عصاير'],
      themes: ['عروض العيلة', 'صور الأكل', 'فيديوهات المطبخ', 'آراء العملاء', 'توصيل سريع'],
      strengths: ['طعم ثابت', 'توصيل سريع', 'كميات كبيرة', 'منيو متنوع', 'أسعار مناسبة'],
    },
    en: {
      products: ['Grills', 'Home-style food', 'Pizza', 'Sandwiches', 'Desserts', 'Juices'],
      themes: ['Family deals', 'Food photos', 'Kitchen videos', 'Reviews', 'Fast delivery'],
      strengths: ['Consistent taste', 'Fast delivery', 'Big portions', 'Varied menu', 'Fair prices'],
    },
  },
  pharmacy: {
    ar: {
      products: ['أدوية', 'منتجات عناية', 'فيتامينات', 'مستلزمات أطفال', 'أجهزة قياس'],
      themes: ['نصايح صحية', 'منتجات جديدة', 'توصيل للبيت', 'مواعيد العمل', 'أسئلة وأجوبة'],
      strengths: ['مفتوحة 24 ساعة', 'توصيل سريع', 'صيدلي بيرد على طول', 'تشكيلة كبيرة', 'أسعار ثابتة'],
    },
    en: {
      products: ['Medicines', 'Care products', 'Vitamins', 'Baby supplies', 'Health devices'],
      themes: ['Health tips', 'New products', 'Home delivery', 'Opening hours', 'Q&A'],
      strengths: ['Open 24 hours', 'Fast delivery', 'Pharmacist replies fast', 'Wide range', 'Stable prices'],
    },
  },
  general: {
    ar: {
      products: ['منتجات أساسية', 'منتجات جديدة', 'باقات', 'هدايا', 'خدمات إضافية'],
      themes: ['عروض', 'صور المنتجات', 'فيديوهات قصيرة', 'آراء العملاء', 'مسابقات'],
      strengths: ['أسعار منافسة', 'شحن سريع', 'خدمة عملاء كويسة', 'متابعين كتير', 'تشكيلة كبيرة'],
    },
    en: {
      products: ['Core products', 'New arrivals', 'Bundles', 'Gifts', 'Add-on services'],
      themes: ['Deals', 'Product photos', 'Short videos', 'Reviews', 'Giveaways'],
      strengths: ['Competitive prices', 'Fast shipping', 'Good customer service', 'Large following', 'Wide range'],
    },
  },
};

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
/** n distinct items starting at a seeded offset. Bounded: one pass over the list at most. */
const pick = <T,>(list: T[], seed: number, n: number) => {
  const start = Math.abs(Math.trunc(seed)) % list.length;
  return Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(start + i) % list.length]);
};

/** Hand-written profiles for the demo cafe's two competitors. */
const demoProfiles: Record<string, CompetitorProfile> = {
  'كافيه الركن': { products: ['قهوة مختصة', 'حلويات', 'فطار'], priceLevel: 3, postsPerWeek: 6, themes: ['صور المشروبات', 'أجواء المكان', 'فيديوهات قصيرة'], strengths: ['ديكور مميز', 'فيديوهات بتتشاف كتير'] },
  'بينز آند بوكس': { products: ['قهوة مختصة', 'مشروبات باردة', 'كتب'], priceLevel: 1, postsPerWeek: 3, themes: ['عروض يومية', 'مسابقات', 'محتوى من العملاء'], strengths: ['أسعار مناسبة للطلبة', 'مكان هادي للمذاكرة'] },
};

export function profileFor(name: string, type: BusinessType, lang: L): CompetitorProfile {
  if (demoProfiles[name]) return demoProfiles[name];
  const pool = pools[family(type)][lang];
  const h = hash(name.toLowerCase());
  return {
    products: pick(pool.products, h, 3),
    priceLevel: ((h % 3) + 1) as 1 | 2 | 3,
    postsPerWeek: 2 + (h % 6),
    themes: pick(pool.themes, h >>> 3, 3),
    strengths: pick(pool.strengths, h >>> 5, 2),
  };
}

/** The owner's own column, from what NEXA knows about the business. */
export function youProfile(type: BusinessType, lang: L, postsPerWeek: number): CompetitorProfile {
  if (type === 'cafe' && lang === 'ar') return { products: ['قهوة مختصة', 'مشروبات باردة', 'حلويات'], priceLevel: 2, postsPerWeek, themes: ['عروض للطلبة', 'صور المشروبات', 'ركن المذاكرة'], strengths: ['قريب من الجامعة', 'واي فاي سريع وشواحن'] };
  const pool = pools[family(type)][lang];
  return { products: pool.products.slice(0, 3), priceLevel: 2, postsPerWeek, themes: pool.themes.slice(0, 2), strengths: pool.strengths.slice(0, 2) };
}

const T = {
  ar: {
    cheaper: 'أسعارك أقل من متوسط السوق',
    postsMore: 'بتنشر بانتظام أكتر من أغلب منافسينك',
    postsLess: (you: number, avg: number) => `بتنشر ${you} بوستات في الأسبوع، ومنافسينك في المتوسط ${avg}`,
    noVideo: 'مفيش فيديوهات قصيرة، وده أكتر نوع محتوى بيوصل دلوقتي',
    noLoyalty: 'مفيش برنامج ولاء يخلّي العميل يرجع تاني',
    pricier: 'أسعارك أعلى من بعض المنافسين، فلازم توضّح القيمة اللي بتقدمها',
    gapTheme: (theme: string) => `محدش من منافسينك بيركّز على "${theme}"`,
    occasions: 'رمضان والمناسبات الجاية فرصة لحملات قبل المنافسين',
    chatbot: 'الرد السريع على الرسايل يميّزك، وممكن البوت يعمله',
    strongPoster: (name: string, n: number) => `${name} بينشر ${n} مرات في الأسبوع وبيشد الانتباه`,
    cheaperRival: (name: string) => `${name} أرخص منك وبيجذب نفس الجمهور`,
    market: 'منافسين جداد بيفتحوا في نفس المنطقة',
    recs: {
      reel: { title: 'اعمل ريلز قصيرة كل أسبوع', why: 'منافسينك بيكسبوا وصول بالفيديوهات، وإنت لسه مابتعملهاش.', topic: (p: string) => `${p} بطريقة سريعة وممتعة` },
      frequency: { title: (n: number) => `زوّد النشر لـ ${n} بوستات في الأسبوع`, why: 'الانتظام بيخلّيك قدام جمهورك أكتر من المنافسين.' },
      occasion: { title: 'جهّز حملة رمضان بدري', why: 'لو بدأت قبل المنافسين هتلحق الجمهور الأول.' },
      image: { title: 'وضّح قيمة أسعارك في صورة عرض', why: 'المقارنة بالمنافسين بتبيّن إن ده عامل مهم للجمهور.', prompt: 'عرض الطلبة: قهوة مختصة بسعر مناسب' },
      loyalty: { title: 'ابدأ برنامج ولاء بسيط', why: 'كارت "الـ 10 بـ 9" بيخلّي العميل يرجعلك بدل المنافس.', topic: 'كارت ولاء: المشروب العاشر ببلاش' },
    },
  },
  en: {
    cheaper: 'Your prices are below the market average',
    postsMore: 'You post more regularly than most competitors',
    postsLess: (you: number, avg: number) => `You post ${you} times a week; competitors average ${avg}`,
    noVideo: 'No short videos, the content type that reaches the most people now',
    noLoyalty: 'No loyalty program to bring customers back',
    pricier: 'Your prices are higher than some competitors, so show the value you offer',
    gapTheme: (theme: string) => `None of your competitors focus on "${theme}"`,
    occasions: 'Ramadan and upcoming occasions are a chance to campaign before competitors',
    chatbot: 'Fast replies to messages set you apart, and the chatbot can do it',
    strongPoster: (name: string, n: number) => `${name} posts ${n} times a week and gets attention`,
    cheaperRival: (name: string) => `${name} is cheaper and targets the same audience`,
    market: 'New competitors are opening in the same area',
    recs: {
      reel: { title: 'Make a short reel every week', why: "Competitors gain reach with videos and you don't make them yet.", topic: (p: string) => `${p}, quick and fun` },
      frequency: { title: (n: number) => `Post ${n} times a week`, why: 'Regular posting keeps you in front of your audience more than competitors.' },
      occasion: { title: 'Prepare your Ramadan campaign early', why: 'Starting before competitors gets you the audience first.' },
      image: { title: 'Show your price value in an offer image', why: 'The comparison shows price matters to your audience.', prompt: 'Student offer: specialty coffee at a fair price' },
      loyalty: { title: 'Start a simple loyalty program', why: 'A "buy 9, get the 10th free" card brings customers back to you, not to a competitor.', topic: 'Loyalty card: the 10th drink is free' },
    },
  },
};

const VIDEO = { ar: 'فيديوهات قصيرة', en: 'Short videos' };

export function buildAnalysis(you: CompetitorProfile, rivals: { id: string; name: string; profile: CompetitorProfile }[], lang: L): Omit<CompetitorAnalysis, 'updatedAt'> {
  const t = T[lang];
  const ps = rivals.map((r) => r.profile);
  const avgPosts = Math.round(ps.reduce((s, p) => s + p.postsPerWeek, 0) / ps.length);
  const avgPrice = ps.reduce((s, p) => s + p.priceLevel, 0) / ps.length;
  const rivalsUseVideo = ps.some((p) => p.themes.includes(VIDEO[lang]));
  const youUseVideo = you.themes.includes(VIDEO[lang]);

  const strengths = [...you.strengths];
  if (you.priceLevel < avgPrice) strengths.push(t.cheaper);
  if (you.postsPerWeek >= avgPosts) strengths.push(t.postsMore);

  const weaknesses: string[] = [];
  if (you.postsPerWeek < avgPosts) weaknesses.push(t.postsLess(you.postsPerWeek, avgPosts));
  if (rivalsUseVideo && !youUseVideo) weaknesses.push(t.noVideo);
  weaknesses.push(t.noLoyalty);
  if (ps.some((p) => p.priceLevel < you.priceLevel)) weaknesses.push(t.pricier);

  const covered = new Set(ps.flatMap((p) => p.themes));
  const gap = you.themes.find((th) => !covered.has(th));
  const opportunities = [...(gap ? [t.gapTheme(gap)] : []), t.occasions, t.chatbot];

  const loudest = rivals.reduce((a, b) => (b.profile.postsPerWeek > a.profile.postsPerWeek ? b : a));
  const cheapest = rivals.find((r) => r.profile.priceLevel < you.priceLevel);
  const threats = [...(loudest.profile.postsPerWeek > you.postsPerWeek ? [t.strongPoster(loudest.name, loudest.profile.postsPerWeek)] : []), ...(cheapest ? [t.cheaperRival(cheapest.name)] : []), t.market];

  const recommendations: Recommendation[] = [];
  if (rivalsUseVideo && !youUseVideo) recommendations.push({ id: 'r_reel', title: t.recs.reel.title, why: t.recs.reel.why, action: { tool: 'content', kind: 'reel', topic: t.recs.reel.topic(you.products[0]) } });
  const target = Math.max(avgPosts, you.postsPerWeek + 1, 4);
  if (you.postsPerWeek < target) recommendations.push({ id: 'r_freq', title: t.recs.frequency.title(target), why: t.recs.frequency.why, action: { tool: 'scheduler' } });
  recommendations.push({ id: 'r_occ', title: t.recs.occasion.title, why: t.recs.occasion.why, action: { tool: 'occasions', occasionId: 'o2' } });
  recommendations.push({ id: 'r_img', title: t.recs.image.title, why: t.recs.image.why, action: { tool: 'images', prompt: t.recs.image.prompt } });
  recommendations.push({ id: 'r_loyal', title: t.recs.loyalty.title, why: t.recs.loyalty.why, action: { tool: 'content', kind: 'post', topic: t.recs.loyalty.topic } });

  return {
    covered: rivals.map((r) => r.id),
    you,
    swot: { strengths: strengths.slice(0, 4), weaknesses: weaknesses.slice(0, 4), opportunities: opportunities.slice(0, 4), threats: threats.slice(0, 4) },
    recommendations: recommendations.slice(0, 5),
  };
}
