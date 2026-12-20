import type { BusinessProfile, ChatbotSettings, InboxConversation, Tone } from '../types';

/*
  Mock customer chatbot. The real bot sends the customer's question and the business info to a
  language model; here it matches keywords against the info the owner wrote. Everything below is
  business content or generated replies (customer-facing, in the brand's Egyptian voice), not UI text.
*/

export const demoChatbot: ChatbotSettings = {
  enabled: true,
  hours: 'كل يوم من 8 الصبح لحد 1 بالليل. الجمعة من 1 الضهر.',
  location: 'شارع التحرير، الدقي، الجيزة. قدام بوابة الجامعة الرئيسية، الدور الأرضي.',
  menu: ['لاتيه: 70 ج.م', 'آيس كوفي: 70 ج.م', 'موكا: 75 ج.م', 'كابتشينو: 65 ج.م', 'شاي: 30 ج.م', 'تشيز كيك: 85 ج.م', 'كرواسون: 45 ج.م'].join('\n'),
  faqs: [
    { id: 'f1', q: 'فيه واي فاي؟', a: 'أيوه، فيه واي فاي سريع ببلاش، والباسورد مكتوب على كل ترابيزة.' },
    { id: 'f2', q: 'ممكن أحجز ترابيزة؟', a: 'الحجز للمجموعات من 6 أفراد أو أكتر. ابعتلنا العدد والميعاد وهنأكدلك.' },
    { id: 'f3', q: 'فيه خصم للطلبة؟', a: 'أيوه، 15% خصم على أي مشروب بالكارنيه من الأحد للخميس.' },
    { id: 'f4', q: 'بتوصلوا؟', a: 'بنوصّل في الدقي والمهندسين من خلال طلبات وتلبيات.' },
  ],
  tone: 'youthful',
  fallback: 'handover',
  handoverMessage: 'سؤال حلو! هسأل صاحب المكان ويرد عليك في أقرب وقت.',
};

export const emptyChatbot = (tone: Tone): ChatbotSettings => ({
  enabled: false,
  hours: '',
  location: '',
  menu: '',
  faqs: [],
  tone,
  fallback: 'handover',
  handoverMessage: 'سؤال حلو! هسأل صاحب المكان ويرد عليك في أقرب وقت.',
});

/** "Import from my business info": what onboarding already knows. */
export function importFromBusiness(b: BusinessProfile, products: string[]): Partial<ChatbotSettings> {
  return {
    location: b.city ? `${b.city}` : '',
    menu: products.length ? products.join('\n') : '',
  };
}

const openers: Record<Tone, string> = {
  friendly: 'أهلاً بيك!',
  formal: 'أهلاً وسهلاً، يسعدنا تواصلك.',
  youthful: 'أهلاً يا صاحبي! 👋',
  premium: 'أهلاً بحضرتك.',
};

const normalize = (s: string) =>
  s
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[؟?!.,،]/g, ' ')
    .toLowerCase();

const words = (s: string) => normalize(s).split(/\s+/).filter((w) => w.length > 1);

export interface BotAnswer {
  text: string;
  /** The bot couldn't answer from the info and handed the chat to the owner. */
  handedOver: boolean;
  /** Which part of the info the answer came from (shown in the test chat). */
  source?: 'hours' | 'location' | 'menu' | 'faq' | 'greeting';
}

export function botReply(question: string, s: ChatbotSettings): BotAnswer {
  const q = normalize(question);
  const fallback = (): BotAnswer => ({
    text: s.fallback === 'handover' ? s.handoverMessage || 'هسأل صاحب المكان ويرد عليك.' : 'مش متأكد من الإجابة. ممكن تسيبلي رقمك وحد من الفريق يكلمك؟',
    handedOver: true,
  });

  if (/^(اهلا|هاي|سلام|صباح|مساء|hi|hello|hey)/.test(q.trim())) return { text: `${openers[s.tone]} تحب تعرف إيه؟ المواعيد، المكان، ولا المنيو؟`, handedOver: false, source: 'greeting' };

  // A product named in the question: answer its menu line.
  const lines = s.menu.split('\n').map((l) => l.trim()).filter(Boolean);
  const product = lines.find((l) => {
    const name = normalize(l.split(/[:\-–]/)[0]).trim();
    return name.length > 1 && q.includes(name);
  });
  if (product) return { text: `${openers[s.tone]} ${product}.`, handedOver: false, source: 'menu' };

  // FAQs: the one sharing the most words with the question.
  const qWords = words(question);
  const best = s.faqs
    .map((f) => ({ f, score: words(f.q).filter((w) => qWords.some((x) => x === w || (w.length > 3 && x.startsWith(w.slice(0, -1))))).length }))
    .sort((a, b) => b.score - a.score)[0];
  if (best && best.score >= 1 && best.f.a.trim()) return { text: best.f.a, handedOver: false, source: 'faq' };

  if (/مواعيد|ميعاد|بتفتحو|بتقفلو|فاتحين|مفتوح|الساعه كام|امتي|open|close|hours/.test(q)) return s.hours.trim() ? { text: `${openers[s.tone]} مواعيدنا: ${s.hours}`, handedOver: false, source: 'hours' } : fallback();
  if (/فين|عنوان|مكان|اوصل|لوكيشن|where|address|location/.test(q)) return s.location.trim() ? { text: `${openers[s.tone]} عنواننا: ${s.location}`, handedOver: false, source: 'location' } : fallback();
  if (/منيو|اسعار|سعر|بكام|عندكو|عندكم|menu|price/.test(q)) return lines.length ? { text: `${openers[s.tone]} ده المنيو:\n${lines.join('\n')}`, handedOver: false, source: 'menu' } : fallback();

  return fallback();
}

const at = (daysAgo: number, h: number, m: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

/** Preview data for the upcoming unified inbox. */
export const demoInbox: InboxConversation[] = [
  {
    id: 'c1',
    customer: 'منة أحمد',
    channel: 'telegram',
    unread: 2,
    status: 'needsYou',
    tags: ['عميلة دايمة', 'طلبة'],
    orders: 14,
    firstSeen: at(120, 10, 0),
    messages: [
      { id: 'm1', from: 'customer', text: 'مساء الخير، عايزة أحجز ترابيزة لـ 8 أفراد يوم الخميس', at: at(0, 18, 2) },
      { id: 'm2', from: 'bot', text: 'الحجز للمجموعات من 6 أفراد أو أكتر. ابعتلنا العدد والميعاد وهنأكدلك.', at: at(0, 18, 2) },
      { id: 'm3', from: 'customer', text: '8 أفراد الساعة 7 بالليل، وينفع تورتة عيد ميلاد؟', at: at(0, 18, 5) },
      { id: 'm4', from: 'bot', text: 'سؤال حلو! هسأل صاحب المكان ويرد عليك في أقرب وقت.', at: at(0, 18, 5) },
    ],
  },
  {
    id: 'c2',
    customer: 'Omar Khaled',
    channel: 'instagram',
    unread: 1,
    status: 'bot',
    tags: ['جديد'],
    orders: 0,
    firstSeen: at(0, 16, 40),
    messages: [
      { id: 'm1', from: 'customer', text: 'Do you have oat milk?', at: at(0, 16, 40) },
      { id: 'm2', from: 'bot', text: 'Yes! Oat and almond milk are available for any drink (+10 EGP).', at: at(0, 16, 40) },
    ],
  },
  {
    id: 'c3',
    customer: 'يوسف سامي',
    channel: 'whatsapp',
    unread: 0,
    status: 'done',
    tags: ['توصيل'],
    orders: 5,
    firstSeen: at(40, 12, 0),
    messages: [
      { id: 'm1', from: 'customer', text: 'بتوصلوا المهندسين؟', at: at(1, 13, 10) },
      { id: 'm2', from: 'bot', text: 'بنوصّل في الدقي والمهندسين من خلال طلبات وتلبيات.', at: at(1, 13, 10) },
      { id: 'm3', from: 'customer', text: 'تمام شكراً 🙏', at: at(1, 13, 12) },
    ],
  },
  {
    id: 'c4',
    customer: 'سلمى حسن',
    channel: 'facebook',
    unread: 0,
    status: 'done',
    tags: ['شكوى اتحلّت'],
    orders: 3,
    firstSeen: at(60, 9, 0),
    messages: [
      { id: 'm1', from: 'customer', text: 'الطلب امبارح وصل متأخر ساعة', at: at(2, 11, 0) },
      { id: 'm2', from: 'owner', text: 'آسفين جداً يا سلمى، المرة الجاية المشروب علينا. ابعتي رقم الطلب.', at: at(2, 11, 20) },
      { id: 'm3', from: 'customer', text: 'شكراً على الاهتمام ❤️', at: at(2, 11, 25) },
    ],
  },
];
