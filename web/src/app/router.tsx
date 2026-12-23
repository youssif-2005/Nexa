import { createBrowserRouter, Outlet } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { SkipLink } from '@/components/layout/SkipLink';
import { PublicLayout } from '@/pages/PublicLayout';
import { MarketingLayout } from '@/features/marketing/MarketingLayout';
import { AuthLayout } from '@/features/auth/AuthLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ErrorPage } from '@/pages/ErrorPage';
import { RedirectIfAuthed, RequireAuth, RequireOnboarding } from './guards/guards';

function Root() {
  return (
    <>
      <SkipLink />
      <Outlet />
    </>
  );
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <ErrorPage />,
    children: [
      {
        element: <MarketingLayout />,
        children: [
          { path: '/', lazy: async () => ({ Component: (await import('@/features/marketing/LandingPage')).LandingPage }) },
          { path: '/pricing', lazy: async () => ({ Component: (await import('@/features/marketing/PricingPage')).PricingPage }) },
        ],
      },
      {
        element: <AuthLayout />,
        children: [
          { path: '/forgot-password', lazy: async () => ({ Component: (await import('@/features/auth/ForgotPasswordPage')).ForgotPasswordPage }) },
          {
            element: <RedirectIfAuthed />,
            children: [
              { path: '/login', lazy: async () => ({ Component: (await import('@/features/auth/LoginPage')).LoginPage }) },
              { path: '/signup', lazy: async () => ({ Component: (await import('@/features/auth/SignupPage')).SignupPage }) },
            ],
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/onboarding', lazy: async () => ({ Component: (await import('@/features/onboarding/OnboardingPage')).OnboardingPage }) },
        ],
      },
      {
        element: <PublicLayout />,
        children: [
          { path: '*', element: <NotFoundPage /> },
        ],
      },
      // The style guide uses the real app shell but is public, so the team can open it any time.
      {
        element: <AppShell />,
        children: [
          {
            path: '/styleguide',
            lazy: async () => ({ Component: (await import('@/features/styleguide/StyleguidePage')).StyleguidePage }),
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireOnboarding />,
            children: [
              {
                path: '/app',
                element: <AppShell />,
                children: [
                  { index: true, lazy: async () => ({ Component: (await import('@/features/dashboard/DashboardPage')).DashboardPage }) },
                  { path: 'analyst', lazy: async () => ({ Component: (await import('@/features/analyst/AnalystPage')).AnalystPage }) },
                  { path: 'images', lazy: async () => ({ Component: (await import('@/features/images/ImagesPage')).ImagesPage }) },
                  { path: 'settings', lazy: async () => ({ Component: (await import('@/features/settings/SettingsPage')).SettingsPage }) },
                  { path: 'integrations', lazy: async () => ({ Component: (await import('@/features/integrations/IntegrationsPage')).IntegrationsPage }) },
                  { path: 'brand', lazy: async () => ({ Component: (await import('@/features/brand/BrandPage')).BrandPage }) },
                  { path: 'products', lazy: async () => ({ Component: (await import('@/features/products/ProductsPage')).ProductsPage }) },
                  { path: 'products/:id', lazy: async () => ({ Component: (await import('@/features/products/ProductDetail')).ProductDetail }) },
                  { path: 'brand/style', lazy: async () => ({ Component: (await import('@/features/style/StylePage')).StylePage }) },
                  { path: 'inbox', lazy: async () => ({ Component: (await import('@/features/inbox/InboxPage')).InboxPage }) },
                  { path: 'assistant', lazy: async () => ({ Component: (await import('@/features/assistant/AssistantPage')).AssistantPage }) },
                  { path: 'competitors', lazy: async () => ({ Component: (await import('@/features/competitors/CompetitorsPage')).CompetitorsPage }) },
                  { path: 'occasions', lazy: async () => ({ Component: (await import('@/features/occasions/OccasionsPage')).OccasionsPage }) },
                  { path: 'occasions/:id', lazy: async () => ({ Component: (await import('@/features/occasions/CampaignBuilder')).CampaignBuilder }) },
                  { path: 'scheduler', lazy: async () => ({ Component: (await import('@/features/scheduler/SchedulerPage')).default }) },
                  { path: 'content', lazy: async () => ({ Component: (await import('@/features/content/ContentPage')).ContentPage }) },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
