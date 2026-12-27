import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './locales/ar.json';
import en from './locales/en.json';
import arMarketing from './locales/ar.marketing.json';
import enMarketing from './locales/en.marketing.json';
import arAuth from './locales/ar.auth.json';
import enAuth from './locales/en.auth.json';
import arOnboarding from './locales/ar.onboarding.json';
import enOnboarding from './locales/en.onboarding.json';
import arDashboard from './locales/ar.dashboard.json';
import enDashboard from './locales/en.dashboard.json';
import arAnalyst from './locales/ar.analyst.json';
import enAnalyst from './locales/en.analyst.json';
import arContent from './locales/ar.content.json';
import enContent from './locales/en.content.json';
import arImages from './locales/ar.images.json';
import enImages from './locales/en.images.json';
import arScheduler from './locales/ar.scheduler.json';
import enScheduler from './locales/en.scheduler.json';
import arOccasions from './locales/ar.occasions.json';
import enOccasions from './locales/en.occasions.json';
import arCompetitors from './locales/ar.competitors.json';
import enCompetitors from './locales/en.competitors.json';
import arAssistant from './locales/ar.assistant.json';
import enAssistant from './locales/en.assistant.json';
import arInbox from './locales/ar.inbox.json';
import enInbox from './locales/en.inbox.json';
import arBrand from './locales/ar.brand.json';
import enBrand from './locales/en.brand.json';
import arIntegrations from './locales/ar.integrations.json';
import enIntegrations from './locales/en.integrations.json';
import arSettings from './locales/ar.settings.json';
import enSettings from './locales/en.settings.json';
import arStyle from './locales/ar.style.json';
import enStyle from './locales/en.style.json';
import arProducts from './locales/ar.products.json';
import enProducts from './locales/en.products.json';
import arAdmin from './locales/ar.admin.json';
import enAdmin from './locales/en.admin.json';
import arSupport from './locales/ar.support.json';
import enSupport from './locales/en.support.json';
import arMain from './locales/ar.main.json';
import enMain from './locales/en.main.json';
import { useUiStore } from '@/stores/ui';

// Locale files are split by area (app, marketing, auth, onboarding); each adds its own top-level key.
void i18n.use(initReactI18next).init({
  resources: {
    ar: { translation: { ...ar, ...arMarketing, ...arAuth, ...arOnboarding, ...arDashboard, ...arAnalyst, ...arContent, ...arImages, ...arScheduler, ...arOccasions, ...arCompetitors, ...arAssistant, ...arInbox, ...arBrand, ...arIntegrations, ...arSettings, ...arStyle, ...arProducts, ...arAdmin, ...arSupport, ...arMain } },
    en: { translation: { ...en, ...enMarketing, ...enAuth, ...enOnboarding, ...enDashboard, ...enAnalyst, ...enContent, ...enImages, ...enScheduler, ...enOccasions, ...enCompetitors, ...enAssistant, ...enInbox, ...enBrand, ...enIntegrations, ...enSettings, ...enStyle, ...enProducts, ...enAdmin, ...enSupport, ...enMain } },
  },
  lng: useUiStore.getState().lang,
  fallbackLng: 'ar',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
