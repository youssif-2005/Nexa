import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api } from '@/api/client';
import { ApiError } from '@/api/http';
import { queryKeys } from '@/api/hooks';
import type { ChatMessage } from '@/api/types';
import { toast } from '@/stores/toast';

/** The open conversation, shared by the full page and the floating panel (null = a new chat). */
// Kept for the browser tab's session, so a reload reopens the same chat.
interface AssistantStore {
  conversationId: string | null;
  setConversationId: (id: string | null) => void;
  /** A question typed somewhere else (the home page): the panel sends it as soon as it opens. */
  ask: string | null;
  setAsk: (ask: string | null) => void;
}

export const useAssistantStore = create<AssistantStore>()(
  persist(
    (set) => ({
      conversationId: null,
      setConversationId: (conversationId) => set({ conversationId }),
      ask: null,
      setAsk: (ask) => set({ ask }),
    }),
    { name: 'nexa-assistant', storage: createJSONStorage(() => sessionStorage), partialize: (s) => ({ conversationId: s.conversationId }) },
  ),
);

/** The toast title for a failed answer: says why when the server said so. */
function failKey(e: unknown): string {
  if (!(e instanceof ApiError)) return 'assistantPage.failed';
  if (e.code === 'rate_limited') return 'assistantPage.errors.rateLimited';
  if (e.code === 'spend_cap') return 'assistantPage.errors.spendCap';
  if (e.code === 'limit') return 'assistantPage.errors.full';
  if (e.code === 'validation') return 'assistantPage.errors.tooLong';
  return 'assistantPage.failed';
}

/** Messages of the open conversation, with sending, word-by-word display and regenerate. */
export function useAssistantChat() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { conversationId, setConversationId } = useAssistantStore();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typing, setTyping] = useState(false);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  // Set when this hook created the conversation itself, so it doesn't reload what it already shows.
  const ownNew = useRef<string | null>(null);
  const timers = useRef<number[]>([]);
  const run = useRef(0);

  useEffect(() => () => timers.current.forEach(clearInterval), []);

  useEffect(() => {
    // A chat this hook just started keeps streaming; nothing to load.
    if (conversationId && ownNew.current === conversationId) {
      ownNew.current = null;
      return;
    }
    run.current += 1;
    timers.current.forEach(clearInterval);
    timers.current = [];
    setMissing(false);
    setTyping(false);
    if (!conversationId) {
      setMessages([]);
      return;
    }
    // A chat id saved by the old mock version (before the real assistant) no longer exists: start fresh.
    if (!conversationId.startsWith('cnv_')) {
      setConversationId(null);
      return;
    }
    let alive = true;
    setLoading(true);
    api.assistant
      .conversation(conversationId)
      .then((c) => alive && setMessages(c.messages))
      .catch(() => {
        if (!alive) return;
        setMissing(true);
        setMessages([]);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [conversationId, setConversationId]);

  const refreshList = useCallback(() => void queryClient.invalidateQueries({ queryKey: queryKeys.assistant }), [queryClient]);

  /** Writes the answer word by word, then shows its card and follow-ups. */
  const stream = (reply: ChatMessage, at?: number) => {
    const words = reply.text.split(' ');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const put = (m: ChatMessage) => setMessages((list) => list.map((x) => (x.id === reply.id ? m : x)));
    setMessages((list) => {
      const draft = { ...reply, text: reduced ? reply.text : '', streaming: !reduced };
      if (at === undefined) return [...list, draft];
      const next = [...list];
      next.splice(at, 0, draft);
      return next;
    });
    if (reduced) return;
    let i = 0;
    const timer = window.setInterval(() => {
      i += 1;
      const done = i >= words.length;
      put(done ? reply : { ...reply, text: words.slice(0, i).join(' '), streaming: true });
      if (done) clearInterval(timer);
    }, 35);
    timers.current.push(timer);
  };

  const busy = typing || messages.some((m) => m.streaming);

  const send = async (text: string) => {
    if (busy) return;
    const token = run.current;
    const temp: ChatMessage = { id: `pending_${Date.now()}`, role: 'user', text, createdAt: new Date().toISOString() };
    setMessages((list) => [...list, temp]);
    setTyping(true);
    try {
      // A chat that was not found (deleted, or from another account) is not sent to: this starts a new one.
      const r = await api.assistant.send(missing ? null : conversationId, text);
      if (token !== run.current) return;
      setMessages((list) => list.map((m) => (m.id === temp.id ? r.user : m)));
      setMissing(false);
      if (r.conversationId !== conversationId) {
        ownNew.current = r.conversationId;
        setConversationId(r.conversationId);
      }
      setTyping(false);
      stream(r.reply);
      refreshList();
    } catch (e) {
      setMessages((list) => list.filter((m) => m.id !== temp.id));
      toast({ tone: 'error', title: t(failKey(e)) });
    } finally {
      setTyping(false);
    }
  };

  const regenerate = async (messageId: string) => {
    if (busy || !conversationId) return;
    const token = run.current;
    const index = messages.findIndex((m) => m.id === messageId);
    if (index < 0) return;
    const previous = messages[index];
    setMessages((list) => list.filter((m) => m.id !== messageId));
    setTyping(true);
    try {
      const reply = await api.assistant.regenerate(conversationId, messageId);
      if (token !== run.current) return;
      setTyping(false);
      stream(reply, index);
      refreshList();
    } catch (e) {
      setMessages((list) => {
        const next = [...list];
        next.splice(index, 0, previous);
        return next;
      });
      toast({ tone: 'error', title: t(failKey(e)) });
    } finally {
      setTyping(false);
    }
  };

  return { conversationId, setConversationId, messages, typing, loading, missing, busy, send, regenerate, newChat: () => setConversationId(null) };
}
