import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"
import {
  clientIpFromHeaders,
  normalizeRecoveryPhrase,
  sha256Hex,
  validateRecoveryRequest,
} from "./security.ts"

// Account recovery via 12-word phrase.
// Hardening vs. the previous version:
//   * DB-backed rate limiting (recovery_attempt_gate) — fails closed with
//     503 if the migration/RPCs are not deployed yet.
//   * The phrase is single-use: claim_recovery_key atomically reserves it,
//     finalize_recovery_key deletes it on success. The client must prompt
//     the user to generate a NEW recovery key after a successful reset
//     (response includes requires_new_recovery_key: true).
//   * Generic errors only; no account-existence oracle.
//   * Audit events (no email/IP stored; buckets are SHA-256 hashes).
//   * Best-effort global session revocation after the password change.
//   * Password policy: 12–128 chars (see security.ts; client copy must
//     be updated from the old 8/6-char checks).

function corsHeaders(req: Request): Record<string, string> {
  const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
  const origin = req.headers.get("origin") ?? ""
  const allowOrigin =
    allowed.length === 0 ? "*" : allowed.includes(origin) ? origin : ""
  return {
    ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin } : {}),
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  }
}

serve(async (req) => {
  const cors = corsHeaders(req)
  const json = (body: Record<string, unknown>, status = 200, extra = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json", ...extra },
    })
  const genericFailure = () =>
    json({ error: "Invalid email or recovery phrase." }, 401)

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors })
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405)
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0")
  if (Number.isFinite(contentLength) && contentLength > 8192) {
    return json({ error: "Request too large" }, 413)
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? ""
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? ""
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Recovery is temporarily unavailable." }, 503)
  }

  let payload: unknown
  try {
    payload = await req.json()
  } catch {
    return json({ error: "Invalid request." }, 400)
  }
  const validated = validateRecoveryRequest(payload)
  if (!validated.ok) {
    // Password-policy errors are safe to surface; credential errors are not.
    const isPasswordError = validated.error.startsWith("New password")
    return json(
      { error: validated.error },
      isPasswordError ? 400 : 401,
    )
  }
  const { email, words, newPassword } = validated.value

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  }) as any

  const audit = async (
    userId: string | null,
    eventType: string,
    metadata: Record<string, unknown> = {},
  ) => {
    try {
      await supabaseAdmin.rpc("record_security_audit_event", {
        p_user_id: userId,
        p_event_type: eventType,
        p_metadata: metadata,
      })
    } catch {
      // Auditing must never break recovery.
    }
  }

  try {
    const emailHash = await sha256Hex(email)
    const ipHash = await sha256Hex(
      clientIpFromHeaders((name) => req.headers.get(name)),
    )

    const { data: gate, error: gateError } = await supabaseAdmin.rpc(
      "recovery_attempt_gate",
      { p_email_hash: emailHash, p_ip_hash: ipHash },
    )
    if (gateError || !gate) {
      // Fail closed: no rate limiter, no recovery attempts.
      console.error("[recover-account] rate-limit gate unavailable")
      return json({ error: "Recovery is temporarily unavailable." }, 503)
    }
    if (!gate.allowed) {
      await audit(null, "recovery.attempt_blocked")
      return json(
        { error: "Too many recovery attempts. Please try again later." },
        429,
        { "Retry-After": String(gate.retry_after_seconds ?? 900) },
      )
    }

    // Hash before lookup so unknown-email and wrong-phrase paths do
    // comparable work.
    const phraseHash = await sha256Hex(normalizeRecoveryPhrase(words, email))

    const { data: userId, error: lookupError } = await supabaseAdmin.rpc(
      "get_user_id_by_email",
      { p_email: email },
    )
    if (lookupError || !userId) {
      await audit(null, "recovery.failed")
      return genericFailure()
    }

    const { data: claimToken, error: claimError } = await supabaseAdmin.rpc(
      "claim_recovery_key",
      { p_user_id: userId, p_key_hash: phraseHash },
    )
    if (claimError || !claimToken) {
      await audit(userId, "recovery.failed")
      return genericFailure()
    }

    const { error: updateError } =
      await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: newPassword,
      })
    if (updateError) {
      await supabaseAdmin.rpc("finalize_recovery_key", {
        p_user_id: userId,
        p_claim_token: claimToken,
        p_success: false,
      })
      await audit(userId, "recovery.password_update_failed")
      return json(
        { error: "Recovery failed. Please try again." },
        400,
      )
    }

    // Single-use: the phrase that just worked can never work again.
    await supabaseAdmin.rpc("finalize_recovery_key", {
      p_user_id: userId,
      p_claim_token: claimToken,
      p_success: true,
    })
    await supabaseAdmin.rpc("recovery_attempt_clear", {
      p_email_hash: emailHash,
    })

    // Best-effort global session revocation. The exact GoTrue admin route
    // must be verified against the live project; failure is audited and
    // does not undo the password change.
    let sessionsRevoked = false
    try {
      const res = await fetch(
        `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/admin/users/${userId}/sessions`,
        {
          method: "DELETE",
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        },
      )
      sessionsRevoked = res.ok
    } catch {
      sessionsRevoked = false
    }
    await audit(userId, "recovery.succeeded", {
      sessions_revoked: sessionsRevoked,
    })
    if (!sessionsRevoked) {
      await audit(userId, "recovery.session_revocation_failed")
    }

    return json({
      ok: true,
      recovery_key_consumed: true,
      requires_new_recovery_key: true,
      sessions_revoked: sessionsRevoked,
    })
  } catch {
    console.error("[recover-account] unexpected failure")
    return json({ error: "Recovery failed. Please try again." }, 500)
  }
})
