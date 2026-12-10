import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import {
  buildEmail,
  isAuthorizedRequest,
  validateEmailRequest,
} from "./security.ts"

// Internal-only function: called by dispatch_email() via pg_net.
// Authorization fails closed (see security.ts):
//   * INTERNAL_EMAIL_SECRET set  -> x-kairo-internal-secret header required
//   * otherwise                  -> exact service-role bearer required
//   * neither configured         -> all requests rejected
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")?.trim() ?? ""
const FROM_EMAIL = Deno.env.get("EMAIL_FROM")?.trim() ?? "kairo@volkastudio.com"
const FROM_NAME = (Deno.env.get("EMAIL_FROM_NAME")?.trim() ?? "Kairo")
  .replace(/[\r\n<>]/g, "")
  .slice(0, 80) || "Kairo"
const APP_URL_RAW = Deno.env.get("APP_URL")?.trim() ?? "https://kairoapp.com"

function validAppUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    const isLocalhost = url.hostname === "localhost" || url.hostname === "127.0.0.1"
    if (url.protocol !== "https:" && !(isLocalhost && url.protocol === "http:")) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405)
  }

  const internalSecret = Deno.env.get("INTERNAL_EMAIL_SECRET")?.trim() ?? ""
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? ""
  if (!isAuthorizedRequest((name) => req.headers.get(name), internalSecret, serviceKey)) {
    return json({ error: "Unauthorized" }, 401)
  }

  const appUrl = validAppUrl(APP_URL_RAW)
  if (!RESEND_API_KEY || !appUrl || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(FROM_EMAIL)) {
    console.error("[send-email] configuration incomplete")
    return json({ error: "Email service not configured" }, 500)
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0")
  if (Number.isFinite(contentLength) && contentLength > 32768) {
    return json({ error: "Request too large" }, 413)
  }

  let payload: unknown
  try {
    payload = await req.json()
  } catch {
    return json({ error: "Invalid JSON body" }, 400)
  }

  const validated = validateEmailRequest(payload)
  if (!validated.ok) {
    return json({ error: validated.error }, 400)
  }
  const { to, eventType, locale, variables } = validated.value
  const { subject, html, text } = buildEmail(eventType, locale, variables, appUrl)

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${FROM_NAME} <${FROM_EMAIL}>`,
        to: [to],
        subject,
        html,
        text,
        tags: [{ name: "event_type", value: eventType }],
      }),
    })

    if (!res.ok) {
      // Do not echo upstream payloads or recipient addresses.
      console.error(`[send-email] provider rejected ${eventType} with status ${res.status}`)
      return json({ ok: false, error: "Email provider error" }, 502)
    }

    console.log(`[send-email] sent ${eventType} (${locale})`)
    return json({ ok: true })
  } catch {
    console.error(`[send-email] delivery failed for ${eventType}`)
    return json({ ok: false, error: "Email delivery failed" }, 502)
  }
})
