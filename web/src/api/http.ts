import i18n from '@/i18n';
import { useSessionStore } from '@/stores/session';
import { toast } from '@/stores/toast';

/**
 * Thin fetch wrapper for the real backend (/api/v1, proxied by Vite to the FastAPI server).
 * Session cookies are httpOnly, so this code never sees a token.
 */

export type ApiErrorCode =
  | 'network'
  | 'no_credits'
  | 'not_connected'
  | 'invalid_credentials'
  | 'email_taken'
  | 'invalid_token'
  | 'duplicate'
  | 'limit'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'wrong_password'
  | 'plan_required'
  | 'file_too_large'
  | 'file_type'
  | 'rate_limited'
  | 'spend_cap'
  | 'ai_unavailable'
  | 'ai_refused'
  | 'data_file'
  | 'not_ready'
  | 'workspace_suspended'
  | 'signups_closed'
  | 'admin_exists'
  | 'unknown';

const KNOWN = new Set<string>([
  'network', 'no_credits', 'not_connected', 'invalid_credentials', 'email_taken', 'invalid_token', 'duplicate', 'limit',
  'unauthenticated', 'forbidden', 'not_found', 'validation', 'wrong_password', 'plan_required', 'file_too_large',
  'file_type', 'rate_limited', 'spend_cap', 'ai_unavailable', 'ai_refused', 'data_file', 'not_ready',
  'workspace_suspended', 'signups_closed', 'admin_exists',
]);

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message?: string,
    /** Server details, e.g. { fields: { email: 'value_error' } } for validation errors. */
    public details: Record<string, unknown> = {},
  ) {
    super(message ?? code);
  }
}

const BASE = '/api/v1';

interface Options {
  body?: unknown;
  form?: FormData;
  /** Auth routes handle 401 themselves (no refresh-and-retry). */
  noRefresh?: boolean;
}

let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'nexa' } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function send(method: string, path: string, opts: Options): Promise<Response> {
  const headers: Record<string, string> = { 'X-Requested-With': 'nexa', 'Accept-Language': i18n.language === 'en' ? 'en' : 'ar' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  try {
    return await fetch(`${BASE}${path}`, { method, headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError('network');
  }
}

export async function toApiError(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null;
  const code = data?.error?.code;
  // A 5xx from the dev proxy (backend not running) has no JSON body: treat it as a network problem.
  if (!code && res.status >= 500) return new ApiError('network');
  return new ApiError(code && KNOWN.has(code) ? (code as ApiErrorCode) : 'unknown', data?.error?.message, data?.error?.details ?? {});
}

export async function http<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, opts: Options = {}): Promise<T> {
  let res = await send(method, path, opts);
  if (res.status === 401 && !opts.noRefresh) {
    if (await refreshSession()) res = await send(method, path, opts);
    if (res.status === 401) {
      // The session ended (expired, password changed, server secret rotated): back to /login.
      useSessionStore.getState().signOut();
      throw new ApiError('unauthenticated');
    }
  }
  if (!res.ok) {
    const error = await toApiError(res);
    if (error.code === 'workspace_suspended' && useSessionStore.getState().userId) {
      // A site admin suspended this account while it was open: back to /login, with the reason once.
      useSessionStore.getState().signOut();
      toast({ tone: 'error', title: error.message });
    }
    throw error;
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Turns a data: URL (logos kept in drafts) into a File for upload. */
export async function dataUrlToFile(dataUrl: string, name: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type });
}

/** Keeps short AI steps on screen long enough for their staged progress to be readable. */
export async function atLeast<T>(ms: number, work: Promise<T>): Promise<T> {
  const [result] = await Promise.all([work, new Promise((r) => setTimeout(r, ms))]);
  return result;
}
