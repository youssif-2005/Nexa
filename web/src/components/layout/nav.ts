import {
  BarChart3, CalendarClock, CalendarHeart, Headset, Home, Image, MessagesSquare, Package, Palette, PenSquare, PlugZap, Settings, Sparkles, Swords,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  key: string;
  to: string;
  icon: LucideIcon;
  /** Section of the build plan that delivers this page. */
  section: number;
}

export interface NavGroup {
  key: string;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    key: 'overview',
    items: [
      { key: 'dashboard', to: '/app', icon: Home, section: 5 },
      { key: 'assistant', to: '/app/assistant', icon: Sparkles, section: 12 },
    ],
  },
  {
    key: 'analyze',
    items: [
      { key: 'analyst', to: '/app/analyst', icon: BarChart3, section: 6 },
      { key: 'competitors', to: '/app/competitors', icon: Swords, section: 11 },
    ],
  },
  {
    key: 'create',
    items: [
      { key: 'content', to: '/app/content', icon: PenSquare, section: 7 },
      { key: 'images', to: '/app/images', icon: Image, section: 8 },
      { key: 'products', to: '/app/products', icon: Package, section: 8 },
    ],
  },
  {
    key: 'publish',
    items: [
      { key: 'scheduler', to: '/app/scheduler', icon: CalendarClock, section: 9 },
      { key: 'occasions', to: '/app/occasions', icon: CalendarHeart, section: 10 },
    ],
  },
  {
    key: 'customers',
    items: [{ key: 'inbox', to: '/app/inbox', icon: MessagesSquare, section: 13 }],
  },
  {
    key: 'settings',
    items: [
      { key: 'brand', to: '/app/brand', icon: Palette, section: 14 },
      { key: 'integrations', to: '/app/integrations', icon: PlugZap, section: 15 },
      { key: 'settings', to: '/app/settings', icon: Settings, section: 16 },
      { key: 'support', to: '/app/support', icon: Headset, section: 16 },
    ],
  },
];

export const allNavItems = navGroups.flatMap((g) => g.items);
