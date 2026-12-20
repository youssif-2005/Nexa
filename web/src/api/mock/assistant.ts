/*
  Mock NEXA Assistant. The real backend sends the conversation, the Brand Kit and the owner's data
  to a language model; here the intent is read from keywords and the answer is filled from templates.
  These strings are generated content (like a model's output), not interface text. They follow the
  interface language, because the owner is talking to the assistant in it.
*/

type L = 'ar' | 'en';

export type AssistantIntent = 'campaign' | 'sales' | 'image' | 'post' | 'bestTime' | 'competitors' | 'brand' | 'greeting' | 'unknown';

const rules: [AssistantIntent, RegExp][] = [
  ['campaign', /حمل[ةه]|الجمع[ةه] البيضا|بلاك فرايداي|مناسب[ةه]|رمضان|عيد|campaign|white friday|black friday|occasion|ramadan|eid|mother'?s day/i],
  ['sales', /مبيعات|مبيع|بيعت|بتتباع|بيتباع|بتبيع|بيبيع|أكتر حاجة بت|اكتر حاجة بت|الأكثر مبيع|بيعاً|إيراد|ايراد|لخ[ّ]?ص|ملخص|أرقام|ارقام|sales|revenue|summar|numbers|sold|sell|best.?sell|top.?product/i],
  ['image', /صور[ةه]|تصميم|بوستر|image|picture|photo|design|poster/i],
  ['post', /بوست|منشور|كابشن|اكتب|نص|عرض|post|caption|write|copy|offer|promo/i],
  ['bestTime', /وقت|إمتى|امتى|ميعاد|أنشر|انشر|جدول|when|time|schedule|publish/i],
  ['competitors', /منافس|swot|competitor|rival/i],
  ['brand', /هوي[ةه]|براند|ألوان|الوان|لوجو|نبر[ةه]|brand|colou?rs?|logo|tone/i],
  ['greeting', /^(أهلا|اهلا|هاي|سلام|صباح|مساء|hi|hello|hey|good (morning|evening))/i],
];

/** An explicit ask to write a post wins over the topic it mentions ("write a post about the best seller"). */
const writePost = /(اكتب|اكتبلي|write|draft).*(بوست|منشور|كابشن|post|caption)/i;

export const detectAssistantIntent = (text: string): AssistantIntent => {
  const q = text.trim();
  if (writePost.test(q) && !/حمل[ةه]|campaign/i.test(q)) return 'post';
  return rules.find(([, re]) => re.test(q))?.[0] ?? 'unknown';
};

/** Which occasion the owner means, by keywords; undefined picks the next relevant one. */
export function occasionFromText(text: string): string | undefined {
  if (/الجمع[ةه] البيضا|بلاك فرايداي|white friday|black friday/i.test(text)) return 'o19';
  if (/رمضان|ramadan/i.test(text)) return 'o2';
  if (/عيد الأم|عيد الام|mother/i.test(text)) return 'o1';
  if (/عيد الفطر|eid al-fitr|eid fitr/i.test(text)) return 'o9';
  if (/الأضحى|الاضحى|adha/i.test(text)) return 'o11';
  if (/الحب|valentine/i.test(text)) return 'o7';
  if (/القهو[ةه]|coffee day/i.test(text)) return 'o3';
  return undefined;
}

/** The topic of a post or image request, without the asking words. */
const stopAr = new Set(['من', 'فضلك', 'ممكن', 'لو', 'سمحت', 'اكتب', 'اكتبلي', 'اعمل', 'اعملي', 'اعملّي', 'صمم', 'صمّم', 'ولد', 'ولّد', 'لي', 'ليا', 'بوست', 'منشور', 'كابشن', 'صورة', 'صوره', 'تصميم', 'بوستر', 'عن', 'على', 'جديد', 'جديدة']);
const stopEn = new Set(['please', 'can', 'you', 'could', 'write', 'make', 'create', 'generate', 'design', 'a', 'an', 'the', 'me', 'post', 'caption', 'image', 'picture', 'photo', 'poster', 'for', 'about', 'of', 'on', 'new']);

/** The topic of a post or image request, without the asking words. */
export function topicFromText(text: string, fallback: string): string {
  const words = text.replace(/[؟?!.,،]/g, ' ').split(/\s+/).filter(Boolean);
  const kept = words
    .filter((w) => !stopAr.has(w) && !stopEn.has(w.toLowerCase()))
    .map((w, i) => {
      if (i > 0) return w;
      // "لمشروب" (for a drink) -> "مشروب", "للعيد" -> "العيد"; keep words that start with "لا" like "لاتيه".
      if (w.startsWith('لل')) return `ا${w.slice(1)}`;
      if (w.length > 3 && w.startsWith('ل') && w[1] !== 'ا') return w.slice(1);
      return w;
    });
  const topic = kept.join(' ').trim();
  return topic.length >= 3 ? topic : fallback;
}

export interface AssistantFacts {
  owner: string;
  brand: string;
  sales?: { revenue: string; top: string; topShare: string; growth: string; growthUp: boolean; low: string };
  bestTime: { day: string; time: string };
  occasion?: { name: string; date: string; days: number; offer?: string; sensitive: boolean };
  competitors?: { count: number; strength?: string; weakness?: string };
  brandKit: { tone: string; language: string };
  topic?: string;
}

const T = {
  ar: {
    campaign: [
      (f: AssistantFacts) =>
        `جهّزتلك خطة لحملة ${f.occasion!.name} (${f.occasion!.date}، فاضل ${f.occasion!.days} يوم).${f.occasion!.offer ? ` العرض المقترح: ${f.occasion!.offer}.` : ' المناسبة دي من غير عرض، والتركيز على تهنئة هادية.'} الخطة فيها ${f.occasion!.offer ? 'إعلان للعرض قبلها بـ 3 أيام وبوست تهنئة يوم المناسبة' : 'بوست تهنئة يوم المناسبة'}، بألوان ${f.brand}.${f.occasion!.sensitive ? ' ولأنها مناسبة حساسة، مفيش حاجة هتتنشر غير بموافقتك.' : ''} راجعها وعدّل اللي يعجبك وبعدين وافق.`,
      (f: AssistantFacts) =>
        `دي خطة ${f.occasion!.name} لـ ${f.brand}. المناسبة ${f.occasion!.date}.${f.occasion!.offer ? ` الفكرة: ${f.occasion!.offer}، وهنعلن عنها بدري علشان الناس تلحق.` : ' هنكتفي بتهنئة محترمة من غير عروض.'}${f.occasion!.sensitive ? ' كل البوستات هتستنى موافقتك.' : ''} افتح الحملة علشان تشوف الكلام والصورة.`,
    ],
    sales: [
      (f: AssistantFacts) =>
        `ملخص مبيعات الشهر اللي فات: إجمالي الإيراد ${f.sales!.revenue}، وأكتر حاجة بتتباع ${f.sales!.top} وبتجيب ${f.sales!.topShare} من الإيراد. الإيراد ${f.sales!.growthUp ? 'زاد' : 'قل'} ${f.sales!.growth} عن الشهر اللي قبله. أضعف منتج ${f.sales!.low}، وممكن نعمله عرض يحرّكه.`,
      (f: AssistantFacts) =>
        `الشهر اللي فات كان ${f.sales!.growthUp ? 'كويس' : 'أهدى شوية'}: ${f.sales!.revenue} إيراد، بفرق ${f.sales!.growth} عن الشهر اللي قبله. ${f.sales!.top} هو النجم بنسبة ${f.sales!.topShare}، و${f.sales!.low} محتاج دفعة.`,
    ],
    noSales: [
      () => 'لسه مرفعتش ملف مبيعات، فمش قادر ألخّص أرقامك. ارفع ملف Excel أو CSV في محلل البيانات، وبعدها اسألني تاني وهديك ملخص ورسوم.',
    ],
    post: [
      (f: AssistantFacts) => `كتبتلك بوست عن "${f.topic}" بنبرة ${f.brandKit.tone} زي هوية ${f.brand}. تقدر تضيفه للجدولة على طول، أو تعدّله في استوديو المحتوى، أو تعمله صورة.`,
      (f: AssistantFacts) => `ده اقتراح تاني لبوست "${f.topic}". لو عجبك ضيفه للجدولة واختار الميعاد.`,
    ],
    image: [
      (f: AssistantFacts) => `جهّزتلك وصف الصورة عن "${f.topic}". افتحه في استوديو الصور، وهيتولّد بألوان ${f.brand} واللوجو بتاعك.`,
      (f: AssistantFacts) => `فكرة الصورة جاهزة: "${f.topic}". استوديو الصور هيطلّعها بهويتك في كذا مقاس.`,
    ],
    bestTime: [
      (f: AssistantFacts) => `حسب تفاعل جمهورك، أحسن وقت تنشر فيه يوم ${f.bestTime.day} الساعة ${f.bestTime.time}. الأوتوبايلوت بيستخدم الوقت ده لوحده، وتقدر تغيّره من الجدولة.`,
      (f: AssistantFacts) => `جمهورك بيتفاعل أكتر يوم ${f.bestTime.day} حوالين ${f.bestTime.time}. حط أهم بوستاتك في الوقت ده.`,
    ],
    competitors: [
      (f: AssistantFacts) =>
        f.competitors!.count
          ? `بتتابع ${f.competitors!.count} منافسين. أهم نقطة قوة عندك: ${f.competitors!.strength}. وأهم حاجة محتاج تشتغل عليها: ${f.competitors!.weakness}. افتح تحليل المنافسين للتفاصيل والخطوات.`
          : 'لسه مضفتش منافسين. ضيف اتنين أو تلاتة في تحليل المنافسين، وهطلعلك مقارنة وتحليل SWOT وخطوات عملية.',
    ],
    brand: [
      (f: AssistantFacts) => `هوية ${f.brand} محفوظة عندي: النبرة ${f.brandKit.tone} واللغة ${f.brandKit.language}، وكل البوستات والصور بتطلع بالألوان واللوجو بتوعك. لو عايز تغيّر حاجة افتح هوية البراند.`,
    ],
    greeting: [
      (f: AssistantFacts) => `أهلاً يا ${f.owner}! أنا مساعد NEXA، بعرف هوية ${f.brand} وبياناتك. أقدر أكتبلك بوستات، أجهّز حملات المناسبات، ألخّص مبيعاتك، أو أقولك أحسن وقت تنشر. تحب نبدأ بإيه؟`,
    ],
    unknown: [
      () => 'مش متأكد فهمت قصدك. أنا شاطر في كتابة البوستات، تجهيز حملات المناسبات، تلخيص المبيعات، أحسن وقت للنشر، والمنافسين. جرّب واحدة من دول:',
    ],
    followUps: {
      campaign: ['اكتب بوست للعرض', 'إمتى أحسن وقت أنشر؟'],
      sales: ['اكتب بوست عن المنتج الأكتر مبيعاً', 'اعمل عرض للمنتج الأضعف'],
      post: ['اعمل صورة للبوست ده', 'إمتى أحسن وقت أنشر؟'],
      image: ['اكتب كابشن للصورة', 'خطّط لي حملة الجمعة البيضاء'],
      bestTime: ['اكتب بوست لبكرة', 'لخّص مبيعات الشهر اللي فات'],
      competitors: ['اكتب بوست يبيّن ميزتي', 'خطّط لي حملة الجمعة البيضاء'],
      brand: ['اكتب بوست بهويتي', 'اعمل صورة لمشروب جديد'],
      greeting: ['خطّط لي حملة الجمعة البيضاء', 'لخّص مبيعات الشهر اللي فات', 'اكتب بوست لمشروب جديد'],
      unknown: ['اكتب بوست لمشروب جديد', 'لخّص مبيعات الشهر اللي فات', 'إمتى أحسن وقت أنشر؟'],
      noSales: ['اكتب بوست لمشروب جديد'],
    },
    tones: { friendly: 'ودودة', formal: 'رسمية', youthful: 'شبابية', premium: 'فاخرة' } as Record<string, string>,
    languages: { egyptian: 'العامية المصري', msa: 'العربي الفصحى', english: 'الإنجليزي' } as Record<string, string>,
    titleFallback: 'محادثة جديدة',
  },
  en: {
    campaign: [
      (f: AssistantFacts) =>
        `Here's a plan for your ${f.occasion!.name} campaign (${f.occasion!.date}, ${f.occasion!.days} days away).${f.occasion!.offer ? ` Suggested offer: ${f.occasion!.offer}.` : ' This occasion has no offer; the focus is a calm greeting.'} It includes ${f.occasion!.offer ? 'an offer announcement 3 days before and a greeting post on the day' : 'a greeting post on the day'}, in ${f.brand}'s colors.${f.occasion!.sensitive ? " Because it's a sensitive occasion, nothing is published without your approval." : ''} Review it, edit what you like, then approve.`,
      (f: AssistantFacts) =>
        `This is the ${f.occasion!.name} plan for ${f.brand}, on ${f.occasion!.date}.${f.occasion!.offer ? ` The idea: ${f.occasion!.offer}, announced early so people can plan.` : ' Just a respectful greeting, no offers.'}${f.occasion!.sensitive ? ' Every post will wait for your approval.' : ''} Open the campaign to see the text and image.`,
    ],
    sales: [
      (f: AssistantFacts) =>
        `Last month's sales: total revenue ${f.sales!.revenue}. Your best seller is ${f.sales!.top}, bringing ${f.sales!.topShare} of revenue. Revenue ${f.sales!.growthUp ? 'grew' : 'dropped'} ${f.sales!.growth} from the month before. ${f.sales!.low} is your weakest product, and an offer could move it.`,
      (f: AssistantFacts) =>
        `Last month was ${f.sales!.growthUp ? 'good' : 'a bit slower'}: ${f.sales!.revenue} in revenue, ${f.sales!.growth} different from the month before. ${f.sales!.top} is the star at ${f.sales!.topShare}, and ${f.sales!.low} needs a push.`,
    ],
    noSales: [() => "You haven't uploaded a sales file yet, so I can't summarize your numbers. Upload an Excel or CSV file in the Data Analyst, then ask me again for a summary and charts."],
    post: [
      (f: AssistantFacts) => `I wrote a post about "${f.topic}" in ${f.brand}'s ${f.brandKit.tone} tone. Add it to the scheduler, edit it in Content Studio, or make an image for it.`,
      (f: AssistantFacts) => `Here's another take on "${f.topic}". If you like it, add it to the scheduler and pick a time.`,
    ],
    image: [
      (f: AssistantFacts) => `I prepared an image prompt for "${f.topic}". Open it in Image Studio and it will be generated in ${f.brand}'s colors with your logo.`,
      (f: AssistantFacts) => `The image idea is ready: "${f.topic}". Image Studio will make it with your brand in several sizes.`,
    ],
    bestTime: [
      (f: AssistantFacts) => `Based on your audience's engagement, the best time to post is ${f.bestTime.day} at ${f.bestTime.time}. Autopilot uses this time automatically, and you can change it in the scheduler.`,
      (f: AssistantFacts) => `Your audience engages most on ${f.bestTime.day} around ${f.bestTime.time}. Put your most important posts there.`,
    ],
    competitors: [
      (f: AssistantFacts) =>
        f.competitors!.count
          ? `You follow ${f.competitors!.count} competitors. Your top strength: ${f.competitors!.strength}. The main thing to work on: ${f.competitors!.weakness}. Open Competitor Analysis for details and steps.`
          : "You haven't added competitors yet. Add two or three in Competitor Analysis and I'll give you a comparison, a SWOT and practical steps.",
    ],
    brand: [(f: AssistantFacts) => `${f.brand}'s Brand Kit is saved: a ${f.brandKit.tone} tone in ${f.brandKit.language}, and every post and image uses your colors and logo. To change anything, open the Brand Kit.`],
    greeting: [(f: AssistantFacts) => `Hi ${f.owner}! I'm the NEXA Assistant. I know ${f.brand}'s brand and your data. I can write posts, prepare occasion campaigns, summarize your sales, or tell you the best time to post. Where should we start?`],
    unknown: [() => "I'm not sure I understood. I'm good at writing posts, preparing occasion campaigns, summarizing sales, finding the best time to post, and competitors. Try one of these:"],
    followUps: {
      campaign: ['Write a post for the offer', "When's the best time to post?"],
      sales: ['Write a post about my best seller', 'Make an offer for my weakest product'],
      post: ['Make an image for this post', "When's the best time to post?"],
      image: ['Write a caption for the image', 'Plan my White Friday campaign'],
      bestTime: ['Write a post for tomorrow', "Summarize last month's sales"],
      competitors: ['Write a post that shows my edge', 'Plan my White Friday campaign'],
      brand: ['Write a post in my brand voice', 'Make an image for a new drink'],
      greeting: ['Plan my White Friday campaign', "Summarize last month's sales", 'Write a post for a new drink'],
      unknown: ['Write a post for a new drink', "Summarize last month's sales", "When's the best time to post?"],
      noSales: ['Write a post for a new drink'],
    },
    tones: { friendly: 'friendly', formal: 'formal', youthful: 'youthful', premium: 'premium' } as Record<string, string>,
    languages: { egyptian: 'Egyptian Arabic', msa: 'Modern Standard Arabic', english: 'English' } as Record<string, string>,
    titleFallback: 'New chat',
  },
};

export type ReplyKey = Exclude<AssistantIntent, never> | 'noSales';

export function replyText(key: ReplyKey, facts: AssistantFacts, lang: L, variant: number) {
  const list = T[lang][key];
  return list[variant % list.length](facts);
}

export const followUpsFor = (key: ReplyKey, lang: L) => T[lang].followUps[key];
export const toneName = (tone: string, lang: L) => T[lang].tones[tone] ?? tone;
export const languageName = (language: string, lang: L) => T[lang].languages[language] ?? language;

/** A conversation title from its first question. */
export const titleFrom = (text: string, lang: L) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return T[lang].titleFallback;
  return clean.length > 42 ? `${clean.slice(0, 40).trimEnd()}…` : clean;
};

/** The demo account's earlier chats. */
export const demoQuestions: Record<L, { text: string; daysAgo: number }[]> = {
  ar: [
    { text: 'اكتب بوست عن لاتيه الكراميل الجديد', daysAgo: 1 },
    { text: 'إمتى أحسن وقت أنشر؟', daysAgo: 4 },
    { text: 'لخّص مبيعات الشهر اللي فات', daysAgo: 9 },
  ],
  en: [
    { text: 'Write a post about the new caramel latte', daysAgo: 1 },
    { text: "When's the best time to post?", daysAgo: 4 },
    { text: "Summarize last month's sales", daysAgo: 9 },
  ],
};
