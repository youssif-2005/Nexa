/**
 * All numbers, dates and money go through these helpers so the whole product
 * uses Western digits (0-9) in both Arabic and English ("-u-nu-latn").
 */
export type Lang = 'ar' | 'en';

const localeFor = (lang: Lang) => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-EG-u-nu-latn');

export function formatNumber(value: number, lang: Lang, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(localeFor(lang), options).format(value);
}

export function formatCurrency(value: number, lang: Lang) {
  return new Intl.NumberFormat(localeFor(lang), {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 0,
  }).format(value);
}

/** What the AI models cost us: always "$0.71", isolated so the sign stays put inside Arabic text. */
export function formatUsd(value: number) {
  return `\u2066${new Intl.NumberFormat(localeFor('en'), { style: 'currency', currency: 'USD' }).format(value)}\u2069`;
}

/** Isolated, so "34%" keeps its order inside an Arabic sentence. */
export function formatPercent(value: number, lang: Lang) {
  return `\u2066${new Intl.NumberFormat(localeFor(lang), { style: 'percent', maximumFractionDigits: 0 }).format(value)}\u2069`;
}

export function formatDate(date: Date | string, lang: Lang, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  return new Intl.DateTimeFormat(localeFor(lang), options).format(new Date(date));
}

export function formatTime(date: Date | string, lang: Lang) {
  return new Intl.DateTimeFormat(localeFor(lang), { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(date));
}

/** Hijri date, used next to the Gregorian date for religious occasions. */
export function formatHijri(date: Date | string, lang: Lang) {
  const locale = lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura-nu-latn';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(date));
}

export function formatRelativeDays(days: number, lang: Lang) {
  return new Intl.RelativeTimeFormat(localeFor(lang), { numeric: 'auto' }).format(days, 'day');
}
