import { useQuery } from '@tanstack/react-query';
import i18n from '@/i18n';
import { queryClient } from '@/app/queryClient';
import { ApiError, toApiError } from './http';
import type { SupportMessage, SupportStatus } from './support';

/**
 * The admin panel API (/api/v1/admin). Admin accounts, cookie and session are separate from customer accounts,
 * so this client never touches the customer session.
 */

export type PlanId = 'free' | 'pro' | 'business';
export type Period = 7 | 30 | 90;

export interface AdminMe { id: string; name: string; email: string }

export interface AdminOverview {
  days: Period; customers: number; newCustomers: number; activeCustomers: number; onboarded: number; suspended: number; testAccounts: number;
  plans: { plan: PlanId; count: number }[];
  signups: { date: string; count: number }[];
  postsPublished: number; imagesMade: number; aiCostMonthUsd: number; aiCapMonthUsd: number; problems: number;
}

export interface CustomerRow {
  id: string; business: string; ownerName: string | null; ownerEmail: string | null; plan: PlanId; createdAt: string; lastActiveAt: string | null;
  onboarded: boolean; suspended: boolean; test: boolean; creditsLeft: number; creditsTotal: number; aiCostUsd: number;
}

export interface AdminActionRow { id: string; admin: string; action: string; target: string | null; details: Record<string, unknown>; at: string }

export interface CustomerDetail extends CustomerRow {
  ownerPhone: string | null; suspendedAt: string | null; suspendReason: string | null; creditsRenewAt: string | null; aiCapUsd: number;
  postsPublished: number; postsWaiting: number; postsFailed: number; images: number; products: number; channels: string[]; actions: AdminActionRow[];
}

export interface CustomersPage { items: CustomerRow[]; total: number; page: number; pageSize: number }
export interface CustomerFilters { q: string; plan: string; status: string; page: number }

export interface AiUsage {
  days: Period; calls: number; failed: number; costUsd: number; creditsUsed: number; costMonthUsd: number; capMonthUsd: number;
  tasks: { task: string; calls: number; failed: number; costUsd: number }[];
  models: { provider: string; model: string; calls: number; failed: number; costUsd: number }[];
}

export interface Problems {
  days: Period; total: number;
  items: { id: string; kind: 'job' | 'post'; what: string; error: string | null; at: string; workspaceId: string | null; business: string | null }[];
  ai: { provider: string; model: string; error: string | null; count: number; lastAt: string }[];
}

export interface SiteState { aiEnabled: boolean; signupsOpen: boolean; publishingEnabled: boolean; aiLockedByServer: boolean }
export type SiteSwitch = 'aiEnabled' | 'signupsOpen' | 'publishingEnabled';

export interface AdminAccount { id: string; name: string; email: string; status: 'active' | 'invited' | 'disabled'; linkPending: boolean; lastLoginAt: string | null; createdAt: string }

export interface SupportRow { id: string; business: string; ownerName: string | null; test: boolean; status: SupportStatus; waitingSince: string | null; lastText: string; lastAt: string }
export interface SupportInbox { items: SupportRow[]; total: number; waiting: number; page: number; pageSize: number }
export interface SupportThreadData { id: string; business: string; ownerName: string | null; plan: PlanId; suspended: boolean; status: SupportStatus; messages: SupportMessage[] }

const ME = ['admin', 'me'] as const;

async function call<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/admin${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'nexa', 'Accept-Language': i18n.language === 'en' ? 'en' : 'ar', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('network');
  }
  if (!res.ok) {
    const error = await toApiError(res);
    // The session ended or the account was disabled: the guard sends the admin to the login page.
    if (error.code === 'unauthenticated') queryClient.setQueryData(ME, null);
    throw error;
  }
  return (await res.json()) as T;
}

/** Signing in or out drops everything the previous admin loaded. */
function setMe(me: AdminMe | null) {
  queryClient.removeQueries({ queryKey: ['admin'], predicate: (q) => q.queryKey[1] !== 'me' });
  queryClient.setQueryData(ME, me);
}

const id = encodeURIComponent;

export const adminApi = {
  me: () =>
    call<AdminMe>('GET', '/me').catch((e: unknown) => {
      if (e instanceof ApiError && e.code === 'unauthenticated') return null;
      throw e;
    }),
  signIn: async (email: string, password: string) => setMe(await call<AdminMe>('POST', '/login', { email, password })),
  acceptInvite: async (token: string, password: string) => setMe(await call<AdminMe>('POST', '/invite/accept', { token, password })),
  signOut: async () => {
    await call('POST', '/logout');
    setMe(null);
  },
  changePassword: (current: string, next: string) => call('POST', '/password', { current, next }),
  overview: (days: Period) => call<AdminOverview>('GET', `/overview?days=${days}`),
  ai: (days: Period) => call<AiUsage>('GET', `/ai?days=${days}`),
  problems: (days: Period) => call<Problems>('GET', `/problems?days=${days}`),
  actions: () => call<AdminActionRow[]>('GET', '/actions'),
  customers: (f: CustomerFilters) => {
    const p = new URLSearchParams({ page: String(f.page) });
    if (f.q) p.set('q', f.q);
    if (f.plan) p.set('plan', f.plan);
    if (f.status) p.set('status', f.status);
    return call<CustomersPage>('GET', `/customers?${p}`);
  },
  customer: (wid: string) => call<CustomerDetail>('GET', `/customers/${id(wid)}`),
  setPlan: (wid: string, plan: PlanId) => call<CustomerDetail>('POST', `/customers/${id(wid)}/plan`, { plan }),
  addCredits: (wid: string, amount: number) => call<CustomerDetail>('POST', `/customers/${id(wid)}/credits`, { amount }),
  suspend: (wid: string, reason: string) => call<CustomerDetail>('POST', `/customers/${id(wid)}/suspend`, { reason }),
  reactivate: (wid: string) => call<CustomerDetail>('POST', `/customers/${id(wid)}/reactivate`),
  site: () => call<SiteState>('GET', '/site'),
  setSite: (key: SiteSwitch, on: boolean) => call<SiteState>('PATCH', '/site', { [key]: on }),
  admins: () => call<AdminAccount[]>('GET', '/admins'),
  addAdmin: (name: string, email: string) => call<{ link: string }>('POST', '/admins', { name, email }),
  newLink: (adminId: string) => call<{ link: string }>('POST', `/admins/${id(adminId)}/link`),
  setAdminEnabled: (adminId: string, on: boolean) => call('POST', `/admins/${id(adminId)}/${on ? 'enable' : 'disable'}`),
  support: (waiting: boolean, page: number) => call<SupportInbox>('GET', `/support?waiting=${waiting}&page=${page}`),
  supportWaiting: () => call<{ count: number }>('GET', '/support/waiting'),
  supportThread: (wid: string) => call<SupportThreadData>('GET', `/support/${id(wid)}`),
  supportReply: (wid: string, text: string) => call<SupportThreadData>('POST', `/support/${id(wid)}/reply`, { text }),
  supportDone: (wid: string) => call<SupportThreadData>('POST', `/support/${id(wid)}/done`),
};

export const useAdminMe = () => useQuery({ queryKey: ME, queryFn: adminApi.me });
export const useAdminOverview = (days: Period) => useQuery({ queryKey: ['admin', 'overview', days], queryFn: () => adminApi.overview(days) });
export const useAdminAi = (days: Period) => useQuery({ queryKey: ['admin', 'ai', days], queryFn: () => adminApi.ai(days) });
export const useAdminProblems = (days: Period) => useQuery({ queryKey: ['admin', 'problems', days], queryFn: () => adminApi.problems(days) });
export const useAdminActions = () => useQuery({ queryKey: ['admin', 'actions'], queryFn: adminApi.actions });
export const useCustomers = (f: CustomerFilters) =>
  useQuery({ queryKey: ['admin', 'customers', f], queryFn: () => adminApi.customers(f), placeholderData: (prev) => prev });
export const useCustomer = (wid: string) => useQuery({ queryKey: ['admin', 'customer', wid], queryFn: () => adminApi.customer(wid) });
export const useSiteState = () => useQuery({ queryKey: ['admin', 'site'], queryFn: adminApi.site });
export const useAdmins = () => useQuery({ queryKey: ['admin', 'admins'], queryFn: adminApi.admins });
// Messages arrive while the panel is open, so these refresh on their own.
export const useSupportInbox = (waiting: boolean, page: number) =>
  useQuery({ queryKey: ['admin', 'support', 'list', waiting, page], queryFn: () => adminApi.support(waiting, page), placeholderData: (prev) => prev, refetchInterval: 15_000 });
export const useSupportWaiting = () => useQuery({ queryKey: ['admin', 'support', 'waiting'], queryFn: adminApi.supportWaiting, refetchInterval: 30_000 });
export const useSupportThread = (wid: string) =>
  useQuery({ queryKey: ['admin', 'support', 'chat', wid], queryFn: () => adminApi.supportThread(wid), refetchInterval: 6_000 });
