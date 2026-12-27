import {
  BarChart3, Bookmark, Bot, CalendarClock, CalendarHeart, Headset, Home, Image, Megaphone, MessagesSquare, Package, Palette, PenSquare, PlugZap,
  Settings, Sparkles, Swords, Wand2, type LucideIcon,
} from 'lucide-react';

/**
 * The one map of the product, shared by every version: six places instead of fourteen links.
 * Labels come from versions.areas.* and versions.pages.*; `is` decides which page the address belongs to.
 */
export interface Page {
  key: string;
  to: string;
  icon: LucideIcon;
  is: (path: string, q: URLSearchParams) => boolean;
}
export interface Area {
  key: string;
  icon: LucideIcon;
  pages: Page[];
}

const starts = (p: string) => (path: string) => path === p || path.startsWith(`${p}/`);

export const areas: Area[] = [
  { key: 'home', icon: Home, pages: [{ key: 'home', to: '/app', icon: Home, is: (p) => p === '/app' || p === '/app/' }] },
  {
    key: 'content',
    icon: PenSquare,
    pages: [
      { key: 'create', to: '/app/create', icon: PenSquare, is: starts('/app/create') },
      { key: 'ads', to: '/app/content', icon: Megaphone, is: (p, q) => p === '/app/content' && q.get('view') !== 'library' },
      { key: 'images', to: '/app/images', icon: Image, is: starts('/app/images') },
      { key: 'saved', to: '/app/content?view=library', icon: Bookmark, is: (p, q) => p === '/app/content' && q.get('view') === 'library' },
    ],
  },
  {
    key: 'publish',
    icon: CalendarClock,
    pages: [
      { key: 'posts', to: '/app/scheduler', icon: CalendarClock, is: (p, q) => p === '/app/scheduler' && q.get('tab') !== 'autopilot' },
      { key: 'occasions', to: '/app/occasions', icon: CalendarHeart, is: starts('/app/occasions') },
      { key: 'autopilot', to: '/app/scheduler?tab=autopilot', icon: Bot, is: (p, q) => p === '/app/scheduler' && q.get('tab') === 'autopilot' },
    ],
  },
  { key: 'products', icon: Package, pages: [{ key: 'products', to: '/app/products', icon: Package, is: starts('/app/products') }] },
  { key: 'customers', icon: MessagesSquare, pages: [{ key: 'inbox', to: '/app/inbox', icon: MessagesSquare, is: starts('/app/inbox') }] },
  {
    key: 'insights',
    icon: BarChart3,
    pages: [
      { key: 'analyst', to: '/app/analyst', icon: BarChart3, is: starts('/app/analyst') },
      { key: 'competitors', to: '/app/competitors', icon: Swords, is: starts('/app/competitors') },
    ],
  },
];

/** Set up once, visit rarely: lives in the account menu, not in the daily navigation. */
export const accountArea: Area = {
  key: 'account',
  icon: Settings,
  pages: [
    { key: 'brand', to: '/app/brand', icon: Palette, is: (p) => p === '/app/brand' },
    { key: 'style', to: '/app/brand/style', icon: Wand2, is: starts('/app/brand/style') },
    { key: 'integrations', to: '/app/integrations', icon: PlugZap, is: starts('/app/integrations') },
    { key: 'settings', to: '/app/settings', icon: Settings, is: starts('/app/settings') },
    { key: 'support', to: '/app/support', icon: Headset, is: starts('/app/support') },
  ],
};

export const assistantPage: Page = { key: 'assistant', to: '/app/assistant', icon: Sparkles, is: starts('/app/assistant') };

export function locate(path: string, search: string): { area?: Area; page?: Page } {
  const q = new URLSearchParams(search);
  for (const area of [...areas, accountArea]) {
    const page = area.pages.find((x) => x.is(path, q));
    if (page) return { area, page };
  }
  return assistantPage.is(path, q) ? { page: assistantPage } : {};
}
