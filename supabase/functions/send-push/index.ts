import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"
import webpush from "https://esm.sh/web-push@3.6.6"
import {
  defaultPushCopy,
  isAuthorizedRequest,
  normalizeLocale,
  validatePushRequest,
  type PushLocale,
} from "./security.ts"

// Internal-only: cron / DB webhooks / backend. Fails closed without the
// dedicated internal secret (preferred) or the service-role bearer.
// Push tokens/endpoints are never logged or returned to the caller.
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC")?.trim() ?? ""
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE")?.trim() ?? ""
const VAPID_SUBJECT_RAW = Deno.env.get("VAPID_SUBJECT")?.trim() ?? ""
const VAPID_SUBJECT =
  VAPID_SUBJECT_RAW.startsWith("mailto:") || VAPID_SUBJECT_RAW.startsWith("https://")
    ? VAPID_SUBJECT_RAW
    : "mailto:admin@kairoapp.com"

const hasWebPush = Boolean(VAPID_PUBLIC && VAPID_PRIVATE)
if (hasWebPush) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

function base64url(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "")
}

async function getFcmAccessToken(serviceAccount: {
  client_email: string
  private_key: string
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const encodedHeader = base64url(
    new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })).buffer as ArrayBuffer,
  )
  const encodedPayload = base64url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        exp: now + 3600,
        iat: now,
      }),
    ).buffer as ArrayBuffer,
  )
  const stringToSign = `${encodedHeader}.${encodedPayload}`
  const pemContents = serviceAccount.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "")
  const binaryDer = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    "pkcs8",
    binaryDer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(stringToSign),
  )
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${stringToSign}.${base64url(signature)}`,
    }),
  })
  if (!res.ok) throw new Error("FCM auth failed")
  const data = await res.json()
  if (typeof data.access_token !== "string") throw new Error("FCM auth failed")
  return data.access_token
}

// Bounded-concurrency map so a large audience cannot fan out unbounded.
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
  const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT")?.trim() ?? ""
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Push service not configured" }, 500)
  }
  if (!hasWebPush && !serviceAccountJson) {
    return json({ error: "No push channel configured" }, 500)
  }

  let payload: unknown
  try {
    payload = await req.json()
  } catch {
    return json({ error: "Invalid JSON body" }, 400)
  }
  const validated = validatePushRequest(payload)
  if (!validated.ok) {
    return json({ error: validated.error }, 400)
  }
  const { userIds, type, title, body, url } = validated.value

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabaseClient = createClient(supabaseUrl, serviceKey) as any

  // Recipient locales for default copy.
  const localeByUser = new Map<string, PushLocale>()
  for (let i = 0; i < userIds.length; i += 200) {
    const chunk = userIds.slice(i, i + 200)
    const { data } = await supabaseClient
      .from("user_settings")
      .select("user_id, locale")
      .in("user_id", chunk)
    for (const row of data ?? []) {
      localeByUser.set(row.user_id, normalizeLocale(row.locale))
    }
  }
  const copyFor = (userId: string) => {
    const defaults = defaultPushCopy(type, localeByUser.get(userId) ?? "en")
    return { title: title ?? defaults.title, body: body ?? defaults.body }
  }

  // Paginated fetch helper (500 rows per page).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function fetchAll(build: (from: number, to: number) => any): Promise<any[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[] = []
    for (let from = 0; ; from += 500) {
      const { data, error } = await build(from, from + 499)
      if (error) throw new Error("Database query failed")
      rows.push(...(data ?? []))
      if (!data || data.length < 500) break
    }
    return rows
  }

  const stats = {
    web: { attempted: 0, sent: 0, failed: 0, removed: 0 },
    fcm: { attempted: 0, sent: 0, failed: 0, removed: 0 },
  }

  try {
    // --- Web Push (VAPID) ---
    if (hasWebPush) {
      const subs = await fetchAll((from, to) =>
        supabaseClient
          .from("push_subscriptions")
          .select("id, user_id, endpoint, keys")
          .in("user_id", userIds)
          .order("id")
          .range(from, to),
      )
      stats.web.attempted = subs.length
      await mapPool(subs, 20, async (sub) => {
        const copy = copyFor(sub.user_id)
        // Both url and action_url are sent so every client generation
        // routes the click to the same allowlisted path.
        const message = JSON.stringify({
          title: copy.title,
          body: copy.body,
          url,
          action_url: url,
        })
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: sub.keys },
            message,
          )
          stats.web.sent++
        } catch (err) {
          stats.web.failed++
          const status = (err as { statusCode?: number })?.statusCode
          if (status === 404 || status === 410) {
            await supabaseClient.from("push_subscriptions").delete().eq("id", sub.id)
            await supabaseClient
              .from("devices")
              .delete()
              .eq("push_token", sub.endpoint)
            stats.web.removed++
          }
        }
      })
    }

    // --- Native push (FCM) ---
    if (serviceAccountJson) {
      let serviceAccount: {
        project_id?: string
        client_email?: string
        private_key?: string
      }
      try {
        serviceAccount = JSON.parse(serviceAccountJson)
      } catch {
        return json({ error: "Push service not configured" }, 500)
      }
      if (
        !serviceAccount.project_id ||
        !/^[a-z0-9-]+$/.test(serviceAccount.project_id) ||
        !serviceAccount.client_email ||
        !serviceAccount.private_key
      ) {
        return json({ error: "Push service not configured" }, 500)
      }

      const [fcmTokens, deviceTokens] = await Promise.all([
        fetchAll((from, to) =>
          supabaseClient
            .from("fcm_tokens")
            .select("id, user_id, token")
            .in("user_id", userIds)
            .order("id")
            .range(from, to),
        ),
        fetchAll((from, to) =>
          supabaseClient
            .from("devices")
            .select("id, user_id, push_token")
            .in("user_id", userIds)
            .in("platform", ["android", "ios"])
            .order("id")
            .range(from, to),
        ),
      ])

      const targets = new Map<
        string,
        { userId: string; fcmId?: string; deviceId?: string }
      >()
      for (const row of fcmTokens) {
        targets.set(row.token, { userId: row.user_id, fcmId: row.id })
      }
      for (const row of deviceTokens) {
        const existing = targets.get(row.push_token) ?? { userId: row.user_id }
        existing.deviceId = row.id
        targets.set(row.push_token, existing)
      }

      stats.fcm.attempted = targets.size
      if (targets.size > 0) {
        const accessToken = await getFcmAccessToken({
          client_email: serviceAccount.client_email,
          private_key: serviceAccount.private_key,
        })
        const projectId = serviceAccount.project_id
        await mapPool([...targets.entries()], 20, async ([token, target]) => {
          const copy = copyFor(target.userId)
          try {
            const res = await fetch(
              `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  message: {
                    token,
                    notification: { title: copy.title, body: copy.body },
                    data: { url, action_url: url },
                    android: { notification: { sound: "default" } },
                  },
                }),
              },
            )
            if (res.ok) {
              stats.fcm.sent++
              return
            }
            stats.fcm.failed++
            let unregistered = res.status === 404 || res.status === 410
            if (!unregistered) {
              try {
                const errData = await res.json()
                unregistered = errData?.error?.status === "UNREGISTERED"
              } catch {
                // ignore malformed provider errors
              }
            }
            if (unregistered) {
              if (target.fcmId) {
                await supabaseClient.from("fcm_tokens").delete().eq("id", target.fcmId)
              }
              if (target.deviceId) {
                await supabaseClient.from("devices").delete().eq("id", target.deviceId)
              }
              stats.fcm.removed++
            }
          } catch {
            stats.fcm.failed++
          }
        })
      }
    }
  } catch {
    console.error("[send-push] dispatch failed")
    return json({ ok: false, error: "Push dispatch failed", ...stats }, 502)
  }

  console.log(
    `[send-push] users=${userIds.length} web=${stats.web.sent}/${stats.web.attempted} fcm=${stats.fcm.sent}/${stats.fcm.attempted}`,
  )
  return json({ ok: true, targeted_users: userIds.length, ...stats })
})
