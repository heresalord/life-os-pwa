import { MutationCache, QueryClient } from '@tanstack/react-query'
import { normalizeError } from './errors'
import { showToast } from './toast'
import { translateCurrent } from '../i18n'

/**
 * Online-first query client: Supabase is the source of truth, the React
 * Query cache is only an in-memory view. No offline persistence, no
 * queued mutations — a failed mutation surfaces a localized error toast
 * (unless the mutation opts out via meta.suppressErrorToast because it
 * already reports the failure itself).
 */
export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (mutation.meta?.suppressErrorToast) return
      showToast(translateCurrent(normalizeError(error).messageKey), 'error')
    },
  }),
  defaultOptions: {
    queries: {
      networkMode: 'online',
      gcTime: 1000 * 60 * 10,
      staleTime: 1000 * 30,
      refetchOnWindowFocus: true,
      retry: 1,
    },
    mutations: {
      networkMode: 'online',
      retry: 0,
    },
  },
})
