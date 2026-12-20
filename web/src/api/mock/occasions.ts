import type { BusinessType, Occasion } from '../types';

/**
 * Occasions for the coming year (Egypt). Religious dates follow the Hijri calendar and move every
 * year: they are estimates until the moon is sighted (approximate: true). The real backend updates
 * this table yearly or computes it with a Hijri library.
 */
export const occasions: Occasion[] = [
  { id: 'o4', nameKey: 'occasions.newYear', date: '2027-01-01', type: 'global', businessTypes: 'all', sensitive: false },
  { id: 'o5', nameKey: 'occasions.copticChristmas', date: '2027-01-07', type: 'national', businessTypes: 'all', sensitive: true },
  { id: 'o6', nameKey: 'occasions.jan25', date: '2027-01-25', type: 'national', businessTypes: 'all', sensitive: true },
  { id: 'o2', nameKey: 'occasions.ramadan', date: '2027-02-08', type: 'religious', businessTypes: 'all', sensitive: true, approximate: true },
  { id: 'o7', nameKey: 'occasions.valentines', date: '2027-02-14', type: 'social', businessTypes: ['cafe', 'restaurant', 'online_store', 'other'], sensitive: false },
  { id: 'o8', nameKey: 'occasions.womensDay', date: '2027-03-08', type: 'social', businessTypes: 'all', sensitive: false },
  { id: 'o9', nameKey: 'occasions.eidFitr', date: '2027-03-10', type: 'religious', businessTypes: 'all', sensitive: true, approximate: true },
  { id: 'o1', nameKey: 'occasions.mothersDay', date: '2027-03-21', type: 'social', businessTypes: 'all', sensitive: false },
  { id: 'o10', nameKey: 'occasions.shamNessim', date: '2027-05-03', type: 'national', businessTypes: 'all', sensitive: true },
  { id: 'o11', nameKey: 'occasions.eidAdha', date: '2027-05-16', type: 'religious', businessTypes: 'all', sensitive: true, approximate: true },
  { id: 'o12', nameKey: 'occasions.hijriNewYear', date: '2027-06-06', type: 'religious', businessTypes: 'all', sensitive: true, approximate: true },
  { id: 'o13', nameKey: 'occasions.july23', date: '2027-07-23', type: 'national', businessTypes: 'all', sensitive: true },
  { id: 'o14', nameKey: 'occasions.mawlid', date: '2027-08-15', type: 'religious', businessTypes: 'all', sensitive: true, approximate: true },
  { id: 'o15', nameKey: 'occasions.backToSchool', date: '2027-09-18', type: 'commercial', businessTypes: ['cafe', 'online_store', 'services', 'other'], sensitive: false },
  { id: 'o16', nameKey: 'occasions.pharmacistDay', date: '2027-09-25', type: 'business', businessTypes: ['pharmacy'], sensitive: false },
  { id: 'o3', nameKey: 'occasions.coffeeDay', date: '2027-10-01', type: 'business', businessTypes: ['cafe'], sensitive: false },
  { id: 'o18', nameKey: 'occasions.teachersDay', date: '2027-10-05', type: 'social', businessTypes: 'all', sensitive: false },
  { id: 'o17', nameKey: 'occasions.oct6', date: '2027-10-06', type: 'national', businessTypes: 'all', sensitive: true },
  { id: 'o21', nameKey: 'occasions.foodDay', date: '2027-10-16', type: 'business', businessTypes: ['restaurant'], sensitive: false },
  { id: 'o19', nameKey: 'occasions.whiteFriday', date: '2027-11-26', type: 'commercial', businessTypes: 'all', sensitive: false },
];

type L = 'ar' | 'en';
type Text = Record<L, string>;

/** Per occasion: the image headline and the greeting post. {brand} and {city} are filled in. */
const greetings: Record<string, { headline: Text; text: Text }> = {
  o4: { headline: { ar: 'سنة جديدة سعيدة', en: 'Happy New Year' }, text: { ar: 'كل سنة وإنتم طيبين! 🎉 نتمنى لكم سنة كلها حاجات حلوة، وشكراً إنكم كنتم معانا السنة دي. من كل فريق {brand}.', en: 'Happy New Year! 🎉 Wishing you a year full of good things, and thank you for being with us this year. From everyone at {brand}.' } },
  o5: { headline: { ar: 'عيد ميلاد مجيد', en: 'Merry Christmas' }, text: { ar: 'كل سنة وإنتم طيبين بمناسبة عيد الميلاد المجيد. نتمنى لكم ولعيلتكم أيام مليانة سلام وفرحة. من كل فريق {brand}.', en: 'Merry Coptic Christmas. Wishing you and your family days full of peace and joy. From everyone at {brand}.' } },
  o6: { headline: { ar: 'تحية لمصر', en: 'Happy Police Day' }, text: { ar: 'كل سنة ومصر بخير بمناسبة عيد الشرطة وذكرى ثورة 25 يناير. تحية لكل اللي بيحموا بلدنا. 🇪🇬', en: 'On Police Day and the anniversary of January 25, we wish Egypt and its people all the best. 🇪🇬' } },
  o2: { headline: { ar: 'رمضان كريم', en: 'Ramadan Kareem' }, text: { ar: 'رمضان كريم 🌙 كل سنة وإنتم طيبين، ونتمنى لكم شهر مليان خير وبركة. {brand} مستنيكم بعد الفطار.', en: 'Ramadan Kareem 🌙 Wishing you a blessed month full of goodness. {brand} is waiting for you after iftar.' } },
  o7: { headline: { ar: 'عيد حب سعيد', en: "Happy Valentine's" }, text: { ar: 'الحب في التفاصيل الصغيرة ❤️ كل سنة وإنتم مع اللي بتحبوهم. مستنيينكم في {brand}.', en: "Love is in the small things ❤️ Happy Valentine's Day from {brand}." } },
  o8: { headline: { ar: 'تحية لكل ست', en: "Happy Women's Day" }, text: { ar: 'تحية لكل ست بتعمل فرق كل يوم، في البيت والشغل والحياة. كل سنة وإنتي ملهمة 💜', en: "To every woman making a difference every day: happy International Women's Day 💜" } },
  o9: { headline: { ar: 'عيد فطر سعيد', en: 'Eid Mubarak' }, text: { ar: 'عيد فطر مبارك 🌙 كل سنة وإنتم طيبين، وعيد سعيد عليكم وعلى حبايبكم. من كل فريق {brand}.', en: 'Eid Mubarak 🌙 Wishing you and your loved ones a happy Eid. From everyone at {brand}.' } },
  o1: { headline: { ar: 'كل سنة وإنتي طيبة يا ماما', en: "Happy Mother's Day" }, text: { ar: 'لكل أم: شكراً على كل حاجة 💐 كل سنة وإنتي طيبة. هاتوا ماما وتعالوا {brand}، اليوم ده عشانها.', en: "To every mom: thank you for everything 💐 Bring her to {brand}, today is all about her." } },
  o10: { headline: { ar: 'شم نسيم سعيد', en: 'Happy Sham El-Nessim' }, text: { ar: 'كل سنة وإنتم طيبين بمناسبة شم النسيم 🌸 يوم حلو وجو ربيع. نتمنى لكم يوم سعيد مع العيلة.', en: 'Happy Sham El-Nessim 🌸 Wishing you a lovely spring day with your family.' } },
  o11: { headline: { ar: 'عيد أضحى مبارك', en: 'Eid al-Adha Mubarak' }, text: { ar: 'عيد أضحى مبارك 🐑 كل سنة وإنتم طيبين، وينعاد عليكم بالخير والبركة. من كل فريق {brand}.', en: 'Eid al-Adha Mubarak. May it bring you and your family goodness and blessings. From everyone at {brand}.' } },
  o12: { headline: { ar: 'سنة هجرية سعيدة', en: 'Happy Hijri New Year' }, text: { ar: 'كل سنة وإنتم طيبين بمناسبة رأس السنة الهجرية. نتمنى لكم سنة مليانة خير.', en: 'Happy Islamic New Year. Wishing you a year full of goodness.' } },
  o13: { headline: { ar: 'عيد ثورة 23 يوليو', en: 'Happy Revolution Day' }, text: { ar: 'كل سنة ومصر بخير بمناسبة ذكرى ثورة 23 يوليو. 🇪🇬', en: 'Happy July 23 Revolution Day. Wishing Egypt all the best. 🇪🇬' } },
  o14: { headline: { ar: 'مولد نبوي شريف', en: 'Blessed Mawlid' }, text: { ar: 'كل سنة وإنتم طيبين بمناسبة المولد النبوي الشريف. نتمنى لكم أيام مليانة خير وسلام.', en: 'Blessed Mawlid al-Nabi. Wishing you days full of peace and goodness.' } },
  o15: { headline: { ar: 'يلا على المدارس', en: 'Back to school' }, text: { ar: 'الدراسة رجعت! 📚 بالتوفيق لكل الطلبة السنة دي، و{brand} جنبكم في كل مذاكرة.', en: "School is back! 📚 Good luck to every student this year. {brand} is with you through every study session." } },
  o16: { headline: { ar: 'يوم الصيدلي', en: 'World Pharmacists Day' }, text: { ar: 'تحية لكل صيدلي بيسهر على صحة الناس. كل سنة وإنتم بخير في يوم الصيدلي العالمي 💊', en: 'A big thank you to every pharmacist caring for our health. Happy World Pharmacists Day 💊' } },
  o3: { headline: { ar: 'يوم القهوة العالمي', en: 'Happy Coffee Day' }, text: { ar: 'النهارده يوم القهوة العالمي ☕ ومفيش احتفال أحلى من فنجان مظبوط في {brand}. قهوتك المفضلة إيه؟', en: "It's International Coffee Day ☕ and there's no better way to celebrate than a perfect cup at {brand}. What's your favorite?" } },
  o18: { headline: { ar: 'شكراً يا أستاذ', en: "Happy Teachers' Day" }, text: { ar: 'لكل مدرس ومدرسة: شكراً على كل اللي بتعملوه 🍎 كل سنة وإنتم طيبين في يوم المعلم.', en: "To every teacher: thank you for everything you do 🍎 Happy Teachers' Day." } },
  o17: { headline: { ar: 'نصر أكتوبر', en: 'October Victory Day' }, text: { ar: 'كل سنة ومصر منصورة بمناسبة ذكرى نصر أكتوبر المجيد. تحية لأبطالنا. 🇪🇬', en: 'On October 6, we honor our heroes and wish Egypt all the best. 🇪🇬' } },
  o21: { headline: { ar: 'يوم الأغذية العالمي', en: 'World Food Day' }, text: { ar: 'في يوم الأغذية العالمي، بنحتفل بالأكل الحلو اللي بيجمعنا 🍽️ شكراً إنكم بتختاروا {brand}.', en: 'On World Food Day we celebrate the good food that brings us together 🍽️ Thank you for choosing {brand}.' } },
  o19: { headline: { ar: 'الجمعة البيضاء', en: 'White Friday' }, text: { ar: 'الجمعة البيضاء وصلت! 🛍️ أكبر عروض السنة في {brand}، الحق قبل ما تخلص.', en: 'White Friday is here! 🛍️ The biggest deals of the year at {brand}. Grab them before they are gone.' } },
};

/** What the business sells, for the offer text. */
const items: Record<BusinessType, Text> = {
  cafe: { ar: 'كل المشروبات', en: 'all drinks' },
  restaurant: { ar: 'كل الوجبات', en: 'all meals' },
  pharmacy: { ar: 'منتجات العناية', en: 'care products' },
  online_store: { ar: 'كل المنتجات', en: 'all products' },
  services: { ar: 'كل الخدمات', en: 'all services' },
  other: { ar: 'كل المنتجات', en: 'all products' },
};

/** Occasion-specific offers. Others use the default for their type. */
const offers: Record<string, { title: Text; details: Text }> = {
  o2: { title: { ar: 'عرض الفطار والسحور', en: 'Iftar and suhoor deal' }, details: { ar: 'خصم 15% على {item} من المغرب لحد السحور طول الشهر.', en: '15% off {item} from sunset until suhoor, all month long.' } },
  o9: { title: { ar: 'عيدية من {brand}', en: 'An Eid gift from {brand}' }, details: { ar: 'خصم 10% على {item} أول 3 أيام العيد.', en: '10% off {item} for the first 3 days of Eid.' } },
  o11: { title: { ar: 'عيدية من {brand}', en: 'An Eid gift from {brand}' }, details: { ar: 'خصم 10% على {item} أول 3 أيام العيد.', en: '10% off {item} for the first 3 days of Eid.' } },
  o7: { title: { ar: 'عرض الاتنين', en: 'The two-for-one deal' }, details: { ar: 'اطلبوا اتنين وادفعوا واحد ونص يوم 14 فبراير.', en: 'Order two and pay for one and a half on February 14.' } },
  o1: { title: { ar: 'هدية لكل أم', en: 'A gift for every mom' }, details: { ar: 'هدية صغيرة لكل أم تيجي معانا يوم 21 مارس.', en: 'A small gift for every mom who visits on March 21.' } },
  o3: { title: { ar: 'مشروب ببلاش', en: 'A free drink' }, details: { ar: 'اطلب أي قهوة والتانية علينا طول يوم 1 أكتوبر.', en: 'Order any coffee and the second one is on us, all day on October 1.' } },
  o15: { title: { ar: 'خصم الطلبة', en: 'Student discount' }, details: { ar: 'خصم 20% على {item} لكل طالب يوري الكارنيه أول أسبوعين دراسة.', en: '20% off {item} for students with a valid ID during the first two weeks of school.' } },
  o18: { title: { ar: 'شكراً يا أستاذ', en: 'Thank you, teachers' }, details: { ar: 'خصم 20% لكل مدرس يوم 5 أكتوبر.', en: '20% off for every teacher on October 5.' } },
  o19: { title: { ar: 'خصم الجمعة البيضاء', en: 'White Friday sale' }, details: { ar: 'خصم 25% على {item} من الخميس للأحد.', en: '25% off {item} from Thursday to Sunday.' } },
};

const defaultOffer = { title: { ar: 'خصم 15%', en: '15% off' }, details: { ar: 'على {item} من النهارده لحد يوم المناسبة.', en: 'On {item} from today until the day itself.' } };
const nationalOffer = { title: { ar: 'خصم 10%', en: '10% off' }, details: { ar: 'على {item} يوم المناسبة بس.', en: 'On {item} on the day only.' } };
/** Pharmacies give a free service instead of a discount (no exaggerated promotions on health). */
const pharmacyOffer = { title: { ar: 'قياس ضغط وسكر ببلاش', en: 'Free blood pressure and sugar check' }, details: { ar: 'طول أسبوع {occasion} في الصيدلية، من غير أي التزام.', en: 'All week around {occasion} at the pharmacy, with no obligation.' } };

const announcements = {
  normal: { ar: 'بمناسبة {occasion}: {title}! 🎁 {details} مستنيينكم في {brand}، {city}.', en: 'For {occasion}: {title}! 🎁 {details} See you at {brand}, {city}.' },
  calm: { ar: 'بمناسبة {occasion}، {title}. {details} كل سنة وإنتم طيبين من {brand}.', en: 'For {occasion}: {title}. {details} Best wishes from {brand}.' },
};

export interface CampaignTexts {
  headline: string;
  greeting: string;
  offerTitle: string;
  offerDetails: string;
  announcement: string;
  /** Include the offer by default (national days and the gentler religious days start without one). */
  includeOffer: boolean;
}

/** Second take on each piece, so "Regenerate" gives a real alternative. */
const altGreeting: Text = { ar: '{headline} ✨ من قلبنا لكل عملائنا، كل سنة وإنتم بخير. فريق {brand} بيتمنى لكم أيام حلوة.', en: '{headline} ✨ From all of us at {brand}, warm wishes to you and your loved ones.' };
const altOffer = { title: { ar: 'هدية مع كل طلب', en: 'A gift with every order' }, details: { ar: 'هدية صغيرة مع أي طلب من النهارده لحد يوم المناسبة.', en: 'A small gift with any order from today until the day itself.' } };

export function campaignTexts(o: Occasion, ctx: { lang: L; brand: string; city: string; type: BusinessType; occasionName: string }, variant = 0): CampaignTexts {
  const fill = (s: string, extra: Record<string, string> = {}) =>
    s.replace(/\{(\w+)\}/g, (_, k: string) => ({ brand: ctx.brand, city: ctx.city, item: items[ctx.type][ctx.lang], occasion: ctx.occasionName, ...extra })[k] ?? '');
  const g = greetings[o.id];
  const headline = g.headline[ctx.lang];
  const base = ctx.type === 'pharmacy' ? pharmacyOffer : offers[o.id] ?? (o.type === 'national' ? nationalOffer : defaultOffer);
  const offer = variant % 2 === 1 ? altOffer : base;
  const offerTitle = fill(offer.title[ctx.lang]);
  const offerDetails = fill(offer.details[ctx.lang]);
  const calm = o.sensitive || ctx.type === 'pharmacy';
  return {
    headline,
    greeting: fill(variant % 2 === 1 ? altGreeting[ctx.lang] : g.text[ctx.lang], { headline }),
    offerTitle,
    offerDetails,
    announcement: fill(announcements[calm ? 'calm' : 'normal'][ctx.lang], { title: offerTitle, details: offerDetails }),
    includeOffer: o.type !== 'national' && o.id !== 'o12' && o.id !== 'o14' && !(ctx.type === 'pharmacy' && o.type === 'religious'),
  };
}
