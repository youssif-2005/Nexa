import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Languages, Menu, Moon, Send, Mail, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/stores/ui';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Dialog';
import { Logo } from '@/components/layout/Logo';
import { cn } from '@/lib/cn';
import { formatNumber, type Lang } from '@/lib/format';

/** Scrolls to the URL hash (e.g. /#features), or to the top on a new page. */
function useHashScroll() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (target) target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      else window.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(id);
  }, [pathname, hash]);
}

const navLink =
  'transition-ui rounded-md px-3 py-2 text-base font-medium text-muted-foreground hover:bg-surface-2 hover:text-foreground aria-[current=page]:text-foreground';

function NavLinks({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <ul className={className}>
      <li>
        <Link to="/#features" className={cn(navLink, 'block')} onClick={onNavigate}>
          {t('marketing.nav.features')}
        </Link>
      </li>
      <li>
        <NavLink to="/pricing" className={cn(navLink, 'block')} onClick={onNavigate}>
          {t('marketing.nav.pricing')}
        </NavLink>
      </li>
      <li>
        <a href="#contact" className={cn(navLink, 'block')} onClick={onNavigate}>
          {t('marketing.nav.contact')}
        </a>
      </li>
    </ul>
  );
}

/** Language and theme toggles, shared by the public layouts. */
export function SettingsButtons() {
  const { t, i18n } = useTranslation();
  const { theme, toggleTheme, setLang } = useUiStore();
  const lang = i18n.language;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label={t('topbar.switchLanguageLabel')}>
        <Languages className="size-4" aria-hidden />
        <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('topbar.switchLanguage')}</span>
      </Button>
      <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t(theme === 'dark' ? 'topbar.themeToLight' : 'topbar.themeToDark')}>
        {theme === 'dark' ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
      </Button>
    </>
  );
}

function Navbar() {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="sticky top-0 z-[var(--z-sticky)] border-b border-border bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-[var(--topbar-height)] max-w-[var(--content-site)] items-center gap-4 px-4 sm:px-6">
        <Logo to="/" />
        <nav aria-label={t('marketing.nav.label')} className="hidden md:block">
          <NavLinks className="flex items-center gap-1" />
        </nav>
        <div className="ms-auto flex items-center gap-1">
          <div className="hidden items-center gap-1 lg:flex">
            <SettingsButtons />
          </div>
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link to="/login">{t('marketing.nav.login')}</Link>
          </Button>
          <Button asChild>
            <Link to="/signup">{t('marketing.nav.signup')}</Link>
          </Button>
          <Drawer
            open={menuOpen}
            onOpenChange={setMenuOpen}
            title={t('common.appName')}
            trigger={
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('a11y.openMenu')}>
                <Menu className="size-5" aria-hidden />
              </Button>
            }
          >
            <nav aria-label={t('marketing.nav.label')}>
              <NavLinks className="flex flex-col gap-1" onNavigate={() => setMenuOpen(false)} />
            </nav>
            <div className="mt-6 flex flex-col gap-2 border-t border-border pt-6">
              <Button asChild variant="secondary" block>
                <Link to="/login" onClick={() => setMenuOpen(false)}>
                  {t('marketing.nav.login')}
                </Link>
              </Button>
              <div className="flex items-center gap-1">
                <SettingsButtons />
              </div>
            </div>
          </Drawer>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const linkCls = 'transition-ui rounded-sm text-muted-foreground hover:text-foreground';
  const year = formatNumber(new Date().getFullYear(), lang, { useGrouping: false });
  return (
    <footer id="contact" className="scroll-mt-20 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-[var(--content-site)] gap-10 px-4 py-12 sm:px-6 md:grid-cols-[2fr_1fr_1fr_1.5fr]">
        <div className="flex flex-col gap-3">
          <Logo to="/" />
          <p className="max-w-xs text-muted-foreground">{t('common.tagline')}</p>
        </div>
        <div>
          <h2 className="mb-3 text-base font-semibold text-foreground">{t('marketing.footer.product')}</h2>
          <ul className="flex flex-col gap-2">
            <li><Link to="/#features" className={linkCls}>{t('marketing.nav.features')}</Link></li>
            <li><Link to="/pricing" className={linkCls}>{t('marketing.nav.pricing')}</Link></li>
            <li><Link to="/signup" className={linkCls}>{t('marketing.nav.signup')}</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="mb-3 text-base font-semibold text-foreground">{t('marketing.footer.company')}</h2>
          <ul className="flex flex-col gap-2">
            {/* Placeholder pages (not in the MVP); kept as plain text so they are not dead links. */}
            <li className="text-muted-foreground">{t('marketing.footer.about')}</li>
            <li className="text-muted-foreground">{t('marketing.footer.privacy')}</li>
            <li className="text-muted-foreground">{t('marketing.footer.terms')}</li>
          </ul>
        </div>
        <div>
          <h2 className="mb-3 text-base font-semibold text-foreground">{t('marketing.footer.contactTitle')}</h2>
          <ul className="flex flex-col gap-2">
            <li>
              <a href={`mailto:${t('marketing.footer.email')}`} className={cn(linkCls, 'inline-flex items-center gap-2')}>
                <Mail className="size-4 shrink-0" aria-hidden />
                <span className="ltr-run">{t('marketing.footer.email')}</span>
              </a>
            </li>
            <li className="inline-flex items-center gap-2 text-muted-foreground">
              <Send className="rtl-flip size-4 shrink-0" aria-hidden />
              <span>
                {t('marketing.footer.telegram')}: <span className="ltr-run">{t('marketing.footer.telegramHandle')}</span>
              </span>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[var(--content-site)] flex-col gap-2 px-4 py-5 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>{t('marketing.footer.copyright', { year })}</p>
          <p>{t('marketing.footer.demoNote')}</p>
        </div>
      </div>
    </footer>
  );
}

/** Frame for the public marketing pages (landing and pricing). */
export function MarketingLayout() {
  useHashScroll();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <Navbar />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
