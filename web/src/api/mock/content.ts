import type { BusinessType, ContentBrief, ContentGoal, ContentLanguage, ContentVariant, SavedContent, Tone } from '../types';

/**
 * Mock text generation for Content Studio. The real backend sends the brief,
 * the Brand Kit and the Business Profile to a language model and returns the
 * same ContentVariant shape. Templates here only make the demo feel real:
 * every brief field (topic, goal, tone, language, platform) changes the output.
 */

interface Ctx {
  topic: string;
  brand: string;
  city: string;
}

const fill = (s: string, c: Ctx) => s.replaceAll('{topic}', c.topic).replaceAll('{brand}', c.brand).replaceAll('{city}', c.city);

type ByLang<T> = Record<ContentLanguage, T>;

const openers: ByLang<Record<Tone, string>> = {
  egyptian: { friendly: 'يا أهلاً بيك!', youthful: 'يا جماعة! 🔥', premium: 'تجربة تستاهلها.', formal: 'يسعدنا نقدّملك:' },
  msa: { friendly: 'أهلاً بكم!', youthful: 'خبر رائع! 🔥', premium: 'تجربة تليق بك.', formal: 'يسعدنا أن نقدّم لكم:' },
  english: { friendly: 'Hey there!', youthful: 'Big news! 🔥', premium: 'Made for moments that matter.', formal: 'We are pleased to introduce:' },
};

const goalLines: ByLang<Record<ContentGoal, string>> = {
  egyptian: {
    sales: 'اطلب دلوقتي أو عدّي علينا في {city} 📍',
    followers: 'تابعنا عشان تعرف جديدنا أول بأول.',
    messages: 'ابعتلنا رسالة ونجهّزلك طلبك.',
    awareness: 'شارك البوست مع صحابك اللي بيحبوا الحاجات الحلوة.',
  },
  msa: {
    sales: 'اطلب الآن أو زرنا في {city} 📍',
    followers: 'تابعنا ليصلك كل جديد.',
    messages: 'راسلنا لنجهّز طلبك.',
    awareness: 'شارك المنشور مع أصدقائك.',
  },
  english: {
    sales: 'Order now or drop by in {city} 📍',
    followers: 'Follow us so you never miss what is new.',
    messages: 'Send us a message and we will get your order ready.',
    awareness: 'Share this with a friend who would love it.',
  },
};

const ctaButtons: ByLang<Record<ContentGoal, string>> = {
  egyptian: { sales: 'اطلب دلوقتي', followers: 'تابعنا', messages: 'ابعت رسالة', awareness: 'اعرف أكتر' },
  msa: { sales: 'اطلب الآن', followers: 'تابعنا', messages: 'راسلنا', awareness: 'اعرف المزيد' },
  english: { sales: 'Order now', followers: 'Follow us', messages: 'Send message', awareness: 'Learn more' },
};

const postBodies: ByLang<string[]> = {
  egyptian: [
    '{topic} وصل {brand}، طعم مختلف ومعمول بعناية عشان يبقى رفيقك في أي وقت.',
    'لو بتدوّر على حاجة تفرّق في يومك، {topic} عندنا هو الحل. تعالى جرّبه وقولنا رأيك.',
    'في {brand} بنحب نفاجئك: {topic} بقى متاح، ومكانك مستنيك.',
    '{topic} + قعدة حلوة في {brand} = أحلى بريك في اليوم.',
    'مش محتاج سبب عشان تدلّع نفسك. {topic} من {brand} مستنيك النهارده.',
  ],
  msa: [
    '{topic} متوفر الآن في {brand}، بمذاق مميز وجودة نحرص عليها في كل تفصيلة.',
    'إن كنت تبحث عن لحظة مختلفة في يومك، فإن {topic} هو اختيارك الأمثل.',
    'نقدّم لكم {topic} بعناية تامة، لتجربة تستحق التكرار.',
    '{topic} ولحظات هادئة في {brand}، أفضل استراحة في يومك.',
    'لا تحتاج إلى مناسبة لتكافئ نفسك، {topic} بانتظارك اليوم.',
  ],
  english: [
    '{topic} has arrived at {brand}, made with care to keep you company any time of day.',
    'Looking for something to brighten your day? {topic} is the answer. Come try it and tell us what you think.',
    'At {brand} we love surprises: {topic} is now available, and your seat is waiting.',
    '{topic} + a cozy corner at {brand} = the best break of your day.',
    'You do not need a reason to treat yourself. {topic} is waiting for you today.',
  ],
};

const adTemplates: ByLang<[string, string][]> = {
  egyptian: [
    ['{topic} وصل!', 'طعم جديد مستنيك في {brand}. جرّبه النهارده وخلّي يومك أحلى.'],
    ['عرض الأسبوع على {topic}', 'لفترة محدودة: استمتع بـ {topic} بسعر مميز في {brand}. العرض لحد آخر الأسبوع.'],
    ['سرّ البريك الحلو', 'الكل بيسأل عن {topic}. تعالى اعرف السر بنفسك في {brand}، {city}.'],
    ['مكانك محجوز', 'قعدة هادية و{topic} على مزاجك. {brand} مستنيك.'],
  ],
  msa: [
    ['{topic} وصل!', 'مذاق جديد بانتظارك في {brand}. جرّبه اليوم واجعل يومك أجمل.'],
    ['عرض الأسبوع على {topic}', 'لفترة محدودة: استمتع بـ {topic} بسعر مميز في {brand}. العرض حتى نهاية الأسبوع.'],
    ['سر الاستراحة المثالية', 'الجميع يسأل عن {topic}. اكتشف السر بنفسك في {brand}، {city}.'],
    ['مكانك محجوز', 'أجواء هادئة و{topic} كما تحب. {brand} بانتظارك.'],
  ],
  english: [
    ['{topic} is here!', 'A new favorite is waiting at {brand}. Try it today and make your day better.'],
    ["This week's deal on {topic}", 'For a limited time, enjoy {topic} at a special price at {brand}. Offer ends this week.'],
    ['The secret to a perfect break', 'Everyone is asking about {topic}. Find out why at {brand} in {city}.'],
    ['Your seat is waiting', 'A calm corner and {topic} just the way you like it. {brand} is waiting for you.'],
  ],
};

interface ReelTemplate {
  title: string;
  hook: string;
  scenes: string[];
  caption: string;
  duration: number;
}

const reelTemplates: ByLang<ReelTemplate[]> = {
  egyptian: [
    {
      title: 'من الكواليس',
      hook: 'لقطة قريبة لـ {topic} وهو بيتحضّر، من غير كلام.',
      scenes: ['خطوات التحضير بسرعة على مزيكا هادية', 'لقطة بطيئة للشكل النهائي', 'زبون بيجرّب، ورد فعله الحقيقي', 'لوجو {brand} وجملة: مستنيينك'],
      caption: 'ورا كل {topic} حكاية. تعالى عيشها في {brand} 🎬',
      duration: 20,
    },
    {
      title: 'مين قال مفيش جديد؟',
      hook: 'نص على الشاشة: لما حد يقولك مفيش حاجة جديدة...',
      scenes: ['وش زهقان ومستني', 'يكتشف {topic} في {brand}', 'رد فعل مبالغ فيه وضحك', 'نص: جرّبه بنفسك'],
      caption: 'مين قال مفيش جديد؟ {topic} غيّر اللعبة 😄',
      duration: 15,
    },
    {
      title: '3 أسباب',
      hook: 'نص على الشاشة: 3 أسباب تخليك تجرّب {topic}',
      scenes: ['السبب الأول: الطعم، مع لقطة قريبة', 'السبب التاني: المكان، مع لقطة واسعة', 'السبب التالت: السعر، مع لقطة للمنيو', 'دعوة: مستنيينك في {brand}'],
      caption: '3 أسباب كفاية تخليك تيجي النهارده. وإنت، إيه سببك الرابع؟',
      duration: 25,
    },
    {
      title: 'POV أول مرة',
      hook: 'نص: POV أول مرة تجرّب {topic}',
      scenes: ['دخول المكان من عين الزبون', 'الطلب من الكاشير', 'أول تجربة بلقطة قريبة', 'ابتسامة ولوجو {brand}'],
      caption: 'POV: لقيت حاجتك المفضلة الجديدة 🤍',
      duration: 15,
    },
  ],
  msa: [
    {
      title: 'من خلف الكواليس',
      hook: 'لقطة قريبة لتحضير {topic}، دون كلام.',
      scenes: ['خطوات التحضير بسرعة مع موسيقى هادئة', 'لقطة بطيئة للشكل النهائي', 'زبون يجرّب ورد فعله الحقيقي', 'شعار {brand} وعبارة: بانتظارك'],
      caption: 'خلف كل {topic} حكاية. عشها معنا في {brand} 🎬',
      duration: 20,
    },
    {
      title: 'من قال لا جديد؟',
      hook: 'نص على الشاشة: عندما يقول لك أحدهم لا جديد...',
      scenes: ['وجه يشعر بالملل', 'يكتشف {topic} في {brand}', 'رد فعل مبالغ فيه وضحك', 'نص: جرّبه بنفسك'],
      caption: 'من قال لا جديد؟ {topic} غيّر كل شيء 😄',
      duration: 15,
    },
    {
      title: '3 أسباب',
      hook: 'نص على الشاشة: 3 أسباب لتجربة {topic}',
      scenes: ['السبب الأول: المذاق، مع لقطة قريبة', 'السبب الثاني: المكان، مع لقطة واسعة', 'السبب الثالث: السعر، مع لقطة للقائمة', 'دعوة: بانتظارك في {brand}'],
      caption: '3 أسباب تكفي لزيارتنا اليوم. وأنت، ما سببك الرابع؟',
      duration: 25,
    },
    {
      title: 'التجربة الأولى',
      hook: 'نص: تجربتك الأولى مع {topic}',
      scenes: ['دخول المكان من منظور الزبون', 'الطلب من الكاشير', 'أول تجربة بلقطة قريبة', 'ابتسامة وشعار {brand}'],
      caption: 'حين تجد مفضّلك الجديد 🤍',
      duration: 15,
    },
  ],
  english: [
    {
      title: 'Behind the scenes',
      hook: 'Close-up of {topic} being made, no talking.',
      scenes: ['Fast prep steps over calm music', 'Slow-motion shot of the final look', 'A customer tries it, real reaction', '{brand} logo with the line: see you soon'],
      caption: 'Every {topic} has a story. Come live it at {brand} 🎬',
      duration: 20,
    },
    {
      title: 'Who said nothing is new?',
      hook: 'On-screen text: when someone says there is nothing new...',
      scenes: ['A bored face, waiting', 'They discover {topic} at {brand}', 'Over-the-top reaction and laughs', 'Text: try it yourself'],
      caption: 'Who said nothing is new? {topic} changed the game 😄',
      duration: 15,
    },
    {
      title: '3 reasons',
      hook: 'On-screen text: 3 reasons to try {topic}',
      scenes: ['Reason 1: the taste, close-up', 'Reason 2: the place, wide shot', 'Reason 3: the price, menu shot', 'Call to action: see you at {brand}'],
      caption: '3 reasons are enough to come by today. What is your fourth?',
      duration: 25,
    },
    {
      title: 'POV: first time',
      hook: 'Text: POV, your first time trying {topic}',
      scenes: ['Walking in from the customer view', 'Ordering at the counter', 'First taste, close-up', 'A smile and the {brand} logo'],
      caption: 'POV: you just found your new favorite 🤍',
      duration: 15,
    },
  ],
};

const hashtagPools: Record<'ar' | 'en', Record<BusinessType, { broad: string[]; niche: string[] }>> = {
  ar: {
    cafe: { broad: ['قهوة', 'كافيه', 'مشروبات', 'بريك', 'صباح_الخير', 'قهوة_الصبح'], niche: ['قهوة_مختصة', 'باريستا', 'لاتيه_آرت', 'عشاق_القهوة', 'ركن_المذاكرة', 'مشروبات_باردة'] },
    restaurant: { broad: ['أكل', 'مطعم', 'غدا', 'عشا', 'أكل_بيتي', 'جعان'], niche: ['أكل_مصري', 'مشويات', 'دليفري', 'وجبات_عائلية', 'أكلات_سريعة', 'شيف'] },
    pharmacy: { broad: ['صحة', 'صيدلية', 'عناية', 'نصايح_صحية', 'جمال', 'عافية'], niche: ['عناية_بالبشرة', 'فيتامينات', 'صحة_الأطفال', 'صيدلي', 'مناعة', 'وقاية'] },
    online_store: { broad: ['تسوق', 'أونلاين', 'عروض', 'جديد', 'هدايا', 'خصومات'], niche: ['تسوق_أونلاين', 'شحن_سريع', 'منتجات_مصرية', 'دفع_عند_الاستلام', 'كوبون', 'متجر'] },
    services: { broad: ['خدمات', 'جودة', 'احترافية', 'عروض', 'ثقة', 'جديد'], niche: ['خدمة_عملاء', 'حجز', 'استشارة', 'صيانة', 'مواعيد', 'خبرة'] },
    other: { broad: ['جديد', 'عروض', 'مصر', 'اليوم', 'تسوق', 'جودة'], niche: ['براند_مصري', 'مشروع_صغير', 'دعم_المحلي', 'منتج_جديد', 'حصري', 'خدمة'] },
  },
  en: {
    cafe: { broad: ['coffee', 'cafe', 'coffeetime', 'drinks', 'goodmorning', 'break'], niche: ['specialtycoffee', 'barista', 'latteart', 'coffeelovers', 'studyspot', 'icedcoffee'] },
    restaurant: { broad: ['food', 'restaurant', 'lunch', 'dinner', 'foodie', 'hungry'], niche: ['egyptianfood', 'grill', 'delivery', 'familymeal', 'streetfood', 'chef'] },
    pharmacy: { broad: ['health', 'pharmacy', 'wellness', 'selfcare', 'beauty', 'healthtips'], niche: ['skincare', 'vitamins', 'kidshealth', 'pharmacist', 'immunity', 'prevention'] },
    online_store: { broad: ['shopping', 'online', 'deals', 'new', 'gifts', 'sale'], niche: ['shoponline', 'fastshipping', 'madeinegypt', 'cashondelivery', 'coupon', 'store'] },
    services: { broad: ['services', 'quality', 'professional', 'offers', 'trusted', 'new'], niche: ['customerservice', 'booking', 'consulting', 'maintenance', 'appointments', 'experts'] },
    other: { broad: ['new', 'offers', 'egypt', 'today', 'shopping', 'quality'], niche: ['egyptianbrand', 'smallbusiness', 'shoplocal', 'newproduct', 'exclusive', 'service'] },
  },
};

const setNames: ByLang<[string, string, string]> = {
  egyptian: ['منتشرة وبتوصل لناس كتير', 'متخصصة في مجالك', 'محلية لمنطقتك'],
  msa: ['واسعة الانتشار', 'متخصصة في مجالك', 'محلية لمنطقتك'],
  english: ['Popular, wide reach', 'Niche, your field', 'Local, your area'],
};

/** Turns any phrase into a hashtag body: spaces to underscores, punctuation removed. */
export const toTag = (s: string) =>
  s
    .trim()
    .replace(/[^\p{L}\p{N}\s_]/gu, '')
    .replace(/\s+/g, '_');

const hashtagCount: Record<ContentBrief['platform'], number> = { instagram: 6, facebook: 3, telegram: 2 };

let seq = 0;
const uid = (kind: string, idx: number) => `${kind}_${idx}_${Date.now().toString(36)}${++seq}`;
/** Template index stored in the id, so regenerate can avoid repeating a result. */
export const templateIndex = (id: string) => Number(id.split('_')[1]);

function shuffle<T>(arr: T[], salt: number) {
  const out = [...arr];
  let s = salt * 9301 + 49297;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function tagsFor(brief: ContentBrief, type: BusinessType, ctx: Ctx, salt: number) {
  const pool = hashtagPools[brief.language === 'english' ? 'en' : 'ar'][type];
  const base = [toTag(brief.topic), toTag(ctx.brand)];
  const mixed = shuffle([...pool.niche, ...pool.broad], salt);
  return [...new Set([...base, ...mixed])].slice(0, hashtagCount[brief.platform]);
}

export interface GenerateContext {
  brand: string;
  city: string;
  type: BusinessType;
}

/** Builds the variant for one template index of the brief's kind. */
export function buildVariant(brief: ContentBrief, idx: number, g: GenerateContext): ContentVariant {
  const ctx: Ctx = { topic: brief.topic.trim(), brand: g.brand, city: g.city };
  const lang = brief.language;
  const goal = fill(goalLines[lang][brief.goal], ctx);
  if (brief.kind === 'post') {
    const bodies = postBodies[lang];
    const text = `${openers[lang][brief.tone]} ${fill(bodies[idx % bodies.length], ctx)}\n\n${goal}`;
    return { id: uid('post', idx), kind: 'post', text, hashtags: tagsFor(brief, g.type, ctx, idx + 1) };
  }
  if (brief.kind === 'ad') {
    const list = adTemplates[lang];
    const [headline, body] = list[idx % list.length];
    return { id: uid('ad', idx), kind: 'ad', headline: fill(headline, ctx), text: `${fill(body, ctx)} ${goal}`, cta: ctaButtons[lang][brief.goal], hashtags: [] };
  }
  if (brief.kind === 'reel') {
    const list = reelTemplates[lang];
    const r = list[idx % list.length];
    return {
      id: uid('reel', idx),
      kind: 'reel',
      headline: fill(r.title, ctx),
      hook: fill(r.hook, ctx),
      scenes: r.scenes.map((s) => fill(s, ctx)),
      durationSec: r.duration,
      text: `${fill(r.caption, ctx)}\n\n${goal}`,
      hashtags: tagsFor(brief, g.type, ctx, idx + 7),
    };
  }
  // Hashtag sets: 0 popular, 1 niche, 2 local. Higher indexes reshuffle the same sets.
  const set = idx % 3;
  const pool = hashtagPools[lang === 'english' ? 'en' : 'ar'][g.type];
  const topicTag = toTag(ctx.topic);
  const cityTag = toTag(ctx.city);
  const local = lang === 'english' ? [cityTag, `${cityTag}_cafes`, `${cityTag}_food`, toTag(ctx.brand), topicTag, 'egypt'] : [cityTag, `خروجات_${cityTag}`, `عروض_${cityTag}`, toTag(ctx.brand), topicTag, 'مصر'];
  const lists = [shuffle([topicTag, ...pool.broad], idx + 3), shuffle([topicTag, ...pool.niche], idx + 5), local];
  return { id: uid('hashtags', idx), kind: 'hashtags', headline: setNames[lang][set], text: '', hashtags: [...new Set(lists[set])].slice(0, 7) };
}

/** How many distinct templates exist for a kind (hashtags reshuffle without end). */
export const templateCount = (kind: ContentBrief['kind']) => (kind === 'post' ? 5 : kind === 'hashtags' ? 99 : 4);

const brief = (kind: ContentBrief['kind'], topic: string, platform: ContentBrief['platform'] = 'instagram', goal: ContentGoal = 'sales'): ContentBrief => ({
  kind,
  topic,
  platform,
  goal,
  tone: 'youthful',
  language: 'egyptian',
});

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(11, 0, 0, 0);
  return d.toISOString();
};

/** Demo cafe's saved library (realistic Arabic samples). */
export const demoSaved: SavedContent[] = [
  {
    id: 's1',
    kind: 'post',
    text: 'يا جماعة! 🔥 السبانش لاتيه رجع، وبنفس الطعم اللي وحشكم. قهوة مختصة ولبن مكثّف على مزاجك.\n\nاطلب دلوقتي أو عدّي علينا في القاهرة 📍',
    hashtags: ['سبانش_لاتيه', 'بن_وحكاية', 'قهوة_مختصة', 'عشاق_القهوة'],
    brief: brief('post', 'سبانش لاتيه'),
    savedAt: day(-1),
  },
  {
    id: 's2',
    kind: 'ad',
    headline: 'عرض المذاكرة',
    text: 'أي مشروب سخن + ساعتين في ركن المذاكرة بـ 70 جنيه بس. الواي فاي سريع والشواحن على كل ترابيزة.',
    cta: 'اطلب دلوقتي',
    hashtags: [],
    brief: brief('ad', 'عرض المذاكرة', 'facebook'),
    savedAt: day(-2),
  },
  {
    id: 's3',
    kind: 'reel',
    headline: 'من الكواليس',
    hook: 'لقطة قريبة للآيس كوفي بالكراميل وهو بيتحضّر، من غير كلام.',
    scenes: ['التلج بيقع في الكوباية بالتصوير البطيء', 'صوص الكراميل بينزل على الجناب', 'زبونة بتاخد أول رشفة وتبتسم', 'لوجو بن وحكاية وجملة: مستنيينك'],
    durationSec: 20,
    text: 'ورا كل آيس كوفي حكاية. تعالى عيشها في بن وحكاية 🎬',
    hashtags: ['آيس_كوفي', 'بن_وحكاية', 'مشروبات_باردة'],
    brief: brief('reel', 'آيس كوفي بالكراميل', 'instagram', 'followers'),
    savedAt: day(-4),
  },
  {
    id: 's4',
    kind: 'post',
    text: 'صباح الفل ☀️ أول 10 زباين النهارده قهوتهم علينا. مستنيينكم من 8 الصبح!\n\nشارك البوست مع صحابك اللي بيحبوا القهوة.',
    hashtags: ['صباح_الخير', 'قهوة_الصبح'],
    brief: brief('post', 'قهوة الصبح مجاناً', 'telegram', 'awareness'),
    savedAt: day(-6),
  },
  {
    id: 's5',
    kind: 'hashtags',
    headline: 'محلية لمنطقتك',
    text: '',
    hashtags: ['القاهرة', 'خروجات_القاهرة', 'كافيهات_الجامعة', 'بن_وحكاية', 'ركن_المذاكرة'],
    brief: brief('hashtags', 'ركن المذاكرة'),
    savedAt: day(-8),
  },
  {
    id: 's6',
    kind: 'post',
    text: 'كيكة الشوكولاتة الجديدة نزلت 🍫 طرية ومعمولة عندنا كل يوم. جرّبها مع الكابتشينو وقولنا رأيك.\n\nابعتلنا رسالة ونحجزلك قطعتك.',
    hashtags: ['كيكة_شوكولاتة', 'بن_وحكاية', 'حلويات'],
    brief: brief('post', 'كيكة الشوكولاتة', 'instagram', 'messages'),
    savedAt: day(-10),
  },
];

/** Quick topic ideas under the brief, by business type (the demo cafe gets its best sellers). */
export const topicIdeas: Record<BusinessType, string[]> = {
  cafe: ['سبانش لاتيه', 'عرض المذاكرة', 'آيس كوفي بالكراميل'],
  restaurant: ['وجبة العيلة', 'عرض الغدا', 'طبق الشيف الجديد'],
  pharmacy: ['نصايح للشتا', 'عروض العناية بالبشرة', 'فيتامينات المناعة'],
  online_store: ['تشكيلة جديدة', 'شحن مجاني', 'عرض نهاية الأسبوع'],
  services: ['خدمة جديدة', 'استشارة مجانية', 'خصم الحجز المبكر'],
  other: ['منتج جديد', 'عرض الأسبوع', 'قصة البراند'],
};
