import { useQuery } from '@tanstack/react-query';
import { http } from './http';

/** The chat between a business and the MINTA team ("contact us"). */

export type SupportStatus = 'bot' | 'waiting' | 'answered';
export interface SupportMessage { id: string; from: 'owner' | 'bot' | 'admin'; text: string; at: string; note: 'handover' | null; author: string | null }
export interface SupportChat { status: SupportStatus; messages: SupportMessage[] }

/** Longest message the server takes. */
export const SUPPORT_MAX = 1000;
export const supportKey = ['support'] as const;

export const supportApi = {
  read: () => http<SupportChat>('GET', '/support'),
  send: (text: string) => http<SupportChat>('POST', '/support/messages', { body: { text } }),
  askPerson: () => http<SupportChat>('POST', '/support/person'),
  backToBot: () => http<SupportChat>('POST', '/support/bot'),
};

/** While a person is expected or answering, new replies show up on their own. */
export const useSupportChat = () =>
  useQuery({ queryKey: supportKey, queryFn: supportApi.read, refetchInterval: (q) => (q.state.data && q.state.data.status !== 'bot' ? 6_000 : 30_000) });
