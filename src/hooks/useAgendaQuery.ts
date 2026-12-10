import { useQuery } from '@tanstack/react-query'
import { useAuth } from './useAuth'
import { QK } from '../lib/queryKeys'
import { doesAgendaRecurOn, type AgendaRecurrenceLike } from '../lib/domainHelpers'
import { selectRows } from '../lib/online'
import type { AgendaBlock } from '../types/models'

/**
 * Pure recurrence check (see domainHelpers.doesAgendaRecurOn): anchor date
 * must itself match the pattern, end_date bounds the series, and per-date
 * exceptions remove individual occurrences.
 */
export function doesBlockRecurOnDate(block: AgendaBlock, targetDate: string): boolean {
  return doesAgendaRecurOn(
    {
      date: block.date,
      recurrence: block.recurrence as AgendaRecurrenceLike | null,
    },
    targetDate
  )
}

function expandRecurringBlocks(allBlocks: AgendaBlock[], date: string): AgendaBlock[] {
  return allBlocks
    .filter(b => b.recurrence && b.date !== date && doesBlockRecurOnDate(b, date))
    .map(b => ({
      ...b,
      date,
      id: `virtual__${b.id}__${date}`,
    }))
}

export function useAgendaQuery(date: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: QK.agenda(date, user?.id ?? ''),
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      // Recurring series are anchored on other dates, so fetch the user's
      // blocks and expand occurrences for the requested date.
      const allBlocks = await selectRows<AgendaBlock>('agenda_blocks', user!.id)
      const local = allBlocks.filter(
        b => b.date === date && (!b.recurrence || doesBlockRecurOnDate(b, date))
      )
      const expandedRecurring = expandRecurringBlocks(allBlocks, date)

      return [...local, ...expandedRecurring].sort((a, b) => {
        if (a.all_day && !b.all_day) return -1
        if (!a.all_day && b.all_day) return 1
        return a.start_time.localeCompare(b.start_time)
      })
    },
  })
}
