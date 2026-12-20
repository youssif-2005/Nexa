import type { BusinessType, GeneratedImage, ImageRatio, ImageStyle } from '../types';

/** Palettes used when "Use my Brand Kit" is off (each style has its own look). */
export const stylePalettes: Record<ImageStyle, GeneratedImage['colors']> = {
  minimal: { primary: '#1F2937', secondary: '#F5F5F4', accent: '#A8A29E' },
  bold: { primary: '#B91C1C', secondary: '#FEF3C7', accent: '#F59E0B' },
  photo: { primary: '#3F2A1E', secondary: '#E7D7C9', accent: '#B07A4A' },
  illustration: { primary: '#1D4ED8', secondary: '#E0F2FE', accent: '#F97316' },
  festive: { primary: '#6D28D9', secondary: '#FDF4FF', accent: '#FACC15' },
};

/** Quick prompt ideas under the prompt box, by business type. */
export const promptIdeas: Record<BusinessType, string[]> = {
  cafe: ['كوباية سبانش لاتيه على ترابيزة خشب', 'عرض المذاكرة: قهوة وكتب', 'آيس كوفي بالكراميل في يوم صيف'],
  restaurant: ['طبق مشويات على ترابيزة العيلة', 'عرض الغدا: وجبة وكانز', 'طبق الشيف الجديد'],
  pharmacy: ['منتجات عناية بالبشرة على رف أبيض', 'نصيحة صحية للشتا', 'عرض الفيتامينات'],
  online_store: ['تشكيلة جديدة على خلفية سادة', 'شحن مجاني لكل الطلبات', 'عرض نهاية الأسبوع'],
  services: ['فريقنا في الشغل', 'خصم الحجز المبكر', 'خدمة جديدة'],
  other: ['منتج جديد', 'عرض الأسبوع', 'قصة البراند'],
};

const day = (offset: number, hour = 12) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

const brand = { primary: '#6B3E26', secondary: '#F3E6D8', accent: '#C8873A' };
const item = (id: string, prompt: string, ratio: ImageRatio, style: ImageStyle, seed: number, offset: number, useBrand = true): GeneratedImage => ({
  id,
  prompt,
  ratio,
  style,
  useBrand,
  seed,
  colors: useBrand ? brand : stylePalettes[style],
  brandName: 'بن وحكاية',
  logoUrl: '',
  createdAt: day(offset),
});

/** Demo cafe's image library. */
export const demoImages: GeneratedImage[] = [
  item('i1', 'كوباية سبانش لاتيه على ترابيزة خشب', 'post', 'photo', 11, -1),
  item('i2', 'عرض المذاكرة: قهوة وكتب', 'story', 'illustration', 23, -2),
  item('i3', 'آيس كوفي بالكراميل في يوم صيف', 'post', 'bold', 37, -3),
  item('i4', 'افتتاح ركن المذاكرة الجديد', 'cover', 'minimal', 41, -5),
  item('i5', 'كل سنة وإنتم طيبين', 'post', 'festive', 53, -8),
  item('i6', 'كيكة الشوكولاتة الجديدة', 'story', 'photo', 67, -10, false),
];
