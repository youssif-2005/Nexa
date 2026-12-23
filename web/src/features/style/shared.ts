import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/http';
import type { StyleState } from '@/api/types';

/** The server's own message (already in the right language) when there is one. */
export function errorText(e: unknown, fallback: string) {
  return e instanceof ApiError && e.message && e.message !== e.code ? e.message : fallback;
}

export function useSetStyle() {
  const queryClient = useQueryClient();
  return (s: StyleState) => {
    queryClient.setQueryData(['style'], s);
    void queryClient.invalidateQueries({ queryKey: ['style', 'versions'] });
  };
}
