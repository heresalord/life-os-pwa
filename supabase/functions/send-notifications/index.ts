import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"
import {
  isAuthorizedRequest,
  normalizeLocale,
  reminderCopy,
  type ReminderKind,
} from "./security.ts"

// Internal-only scheduled job (hourly via pg_cron -> dispatch_edge_function).
// Fails closed without the internal secret or service-role bearer.
// Logs contain counts only — never user ids, names, or tokens.

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

async function mapPool<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (index < items.length) {
        const item = items[index++]
        await fn(item)
      }
    },
  )
  await Promise.all(workers)
}

serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405)
  }

  const internalSecret = Deno.env.get("INTERNAL_EDGE_SECRET")?.trim() ?? ""
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? ""
  if (!isAuthorizedRequest((name) => req.headers.get(name), internalSecret, serviceKey)) {
    return json({ error: "Unauthorized" }, 401)
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? ""
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Notification service not configured" }, 500)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabaseClient = createClient(supabaseUrl, serviceKey) as any
  const dedupeCutoff = new Date(Date.now() - 55 * 60 * 1000).toISOString()
  const stats = { processed: 0, dispatched: 0, skipped_duplicate: 0, errors: 0 }

  async function dispatch(
    userId: string,
    type: string,
    kind: ReminderKind,
    locale: "en" | "fr",
    actionUrl: string,
    vars: { count?: number; habits?: string } = {},
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    const { data: recent } = await supabaseClient
      .from("notifications")
      .select("id")
      .eq("user_id", userId)
      .eq("type", type)
      .gte("created_at", dedupeCutoff)
      .limit(1)
    if (recent && recent.length > 0) {
      stats.skipped_duplicate++
      return
    }
    const copy = reminderCopy(kind, locale, vars)
    const { error } = await supabaseClient.rpc("notify", {
      p_user_id: userId,
      p_type: type,
      p_payload: { title: copy.title, body: copy.body, action_url: actionUrl, ...extra },
    })
    if (error) {
      stats.errors++
    } else {
      stats.dispatched++
    }
  }

  try {
    // Paginated fetch of opted-in settings, then profiles for timezones.
    // (The previous embedded join keyed user_settings by its own id rather
    // than user_id, so it matched almost nobody.)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const settingsRows: any[] = []
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabaseClient
        .from("user_settings")
        .select(
          "user_id, locale, notification_preferences, morning_reminder_time, night_reminder_time",
        )
        .eq("notifications_enabled", true)
        .order("user_id")
        .range(from, from + 499)
      if (error) throw new Error("settings query failed")
      settingsRows.push(...(data ?? []))
      if (!data || data.length < 500) break
    }

    const timezoneByUser = new Map<string, string>()
    const userIds = settingsRows.map((row) => row.user_id)
    for (let i = 0; i < userIds.length; i += 200) {
      const { data } = await supabaseClient
        .from("user_profiles")
        .select("id, timezone")
        .in("id", userIds.slice(i, i + 200))
      for (const row of data ?? []) {
        timezoneByUser.set(row.id, row.timezone || "UTC")
      }
    }

    const nowUtc = new Date()

    await mapPool(settingsRows, 5, async (settings) => {
      stats.processed++
      const userId: string = settings.user_id
      const locale = normalizeLocale(settings.locale)
      const timezone = timezoneByUser.get(userId) || "UTC"

      let formatter: Intl.DateTimeFormat
      try {
        formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "numeric",
          hour12: false,
          weekday: "long",
        })
      } catch {
        formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: "UTC",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "numeric",
          hour12: false,
          weekday: "long",
        })
      }
      const parts = formatter.formatToParts(nowUtc)
      const part = (type: string) => parts.find((p) => p.type === type)?.value
      const localDate = `${part("year")}-${part("month")}-${part("day")}`
      const hour = parseInt(part("hour") ?? "0", 10) % 24
      const weekday = part("weekday")

      const prefs = settings.notification_preferences ?? {}
      const morningHour = parseInt(
        String(settings.morning_reminder_time ?? "8").split(":")[0],
        10,
      )
      const eveningHour = parseInt(
        String(settings.night_reminder_time ?? "21").split(":")[0],
        10,
      )

      const needsDailyRecord =
        (prefs.morning_reminder !== false && hour === morningHour) ||
        (prefs.evening_reminder !== false && hour === eveningHour)
      let morningComplete = false
      let eveningComplete = false
      if (needsDailyRecord) {
        const { data: todayRecord } = await supabaseClient
          .from("daily_records")
          .select("morning_complete, evening_complete")
          .eq("user_id", userId)
          .eq("date", localDate)
          .maybeSingle()
        morningComplete = todayRecord?.morning_complete === true
        eveningComplete = todayRecord?.evening_complete === true
      }

      if (prefs.morning_reminder !== false && hour === morningHour && !morningComplete) {
        await dispatch(userId, "morning_reminder", "morning", locale, "/day?guided=morning")
      }
      if (prefs.evening_reminder !== false && hour === eveningHour && !eveningComplete) {
        await dispatch(userId, "evening_reminder", "evening", locale, "/day?guided=evening")
      }

      if (prefs.task_due_today !== false && hour === 7) {
        const { count, error } = await supabaseClient
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("date", localDate)
          .eq("completed", false)
          .eq("skipped", false)
          .is("deleted_at", null)
        if (!error && count && count > 0) {
          await dispatch(
            userId, "task.reminder", "tasks_today", locale, "/tasks",
            { count }, { task_count: count },
          )
        }
      }

      if (prefs.task_overdue !== false && hour === 9) {
        const { count, error } = await supabaseClient
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .lt("date", localDate)
          .eq("completed", false)
          .eq("skipped", false)
          .is("deleted_at", null)
        if (!error && count && count > 0) {
          await dispatch(
            userId, "task.reminder", "tasks_overdue", locale, "/tasks",
            { count }, { task_count: count, overdue: true },
          )
        }
      }

      if (prefs.streak_alert !== false && hour === 20) {
        const { data: habits } = await supabaseClient
          .from("goals")
          .select("id, name")
          .eq("user_id", userId)
          .eq("tracker_type", "habit")
          .eq("state", "active")
          .gt("habit_streak", 0)
          .is("deleted_at", null)
          .limit(50)
        if (habits && habits.length > 0) {
          // One batched lookup instead of one query per habit.
          const { data: logs } = await supabaseClient
            .from("habit_logs")
            .select("goal_id")
            .in("goal_id", habits.map((h: { id: string }) => h.id))
            .eq("date", localDate)
            .is("deleted_at", null)
          const checked = new Set((logs ?? []).map((l: { goal_id: string }) => l.goal_id))
          const unchecked = habits
            .filter((h: { id: string }) => !checked.has(h.id))
            .map((h: { name: string }) => h.name)
          if (unchecked.length > 0) {
            const names = unchecked.slice(0, 2).join(locale === "fr" ? " et " : " and ")
            const label = unchecked.length > 2 ? `${names}…` : names
            await dispatch(
              userId, "streak_alert", "streak", locale, "/goals",
              { habits: label }, { habit_count: unchecked.length },
            )
          }
        }
      }

      if (prefs.weekly_review !== false && hour === 19 && weekday === "Sunday") {
        await dispatch(userId, "weekly_review", "weekly", locale, "/day/history")
      }
    })
  } catch {
    console.error("[send-notifications] run failed")
    return json({ ok: false, error: "Notification run failed", ...stats }, 502)
  }

  console.log(
    `[send-notifications] processed=${stats.processed} dispatched=${stats.dispatched} duplicates=${stats.skipped_duplicate} errors=${stats.errors}`,
  )
  return json({ ok: true, ...stats })
})
