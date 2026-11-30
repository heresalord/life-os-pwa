import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}

async function hashRecoveryPhrase(phrase: string, email: string): Promise<string> {
  const words = phrase.trim().split(/\s+/)
  const normalizedPhrase = words.map(w => w.toLowerCase().trim()).join(" ")
  const normalizedEmail = email.toLowerCase().trim()
  const payload = `${normalizedPhrase}:${normalizedEmail}`

  const data = new TextEncoder().encode(payload)
  const hashBuffer = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("")
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405)
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? ""
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? ""
    if (!supabaseUrl || !serviceKey) {
      return jsonResponse({ error: "Server recovery service not configured." }, 500)
    }

    const { email, phrase, new_password } = await req.json()

    if (typeof email !== "string" || !email.trim()) {
      return jsonResponse({ error: "Email is required." }, 400)
    }
    if (typeof phrase !== "string") {
      return jsonResponse({ error: "Recovery phrase is required." }, 400)
    }
    const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length !== 12) {
      return jsonResponse({ error: "Please enter all 12 words of your recovery phrase." }, 400)
    }
    if (typeof new_password !== "string" || new_password.length < 8) {
      return jsonResponse({ error: "New password must be at least 8 characters." }, 400)
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const normalizedEmail = email.toLowerCase().trim()
    const { data: userId, error: lookupErr } = await supabaseAdmin.rpc(
      "get_user_id_by_email",
      { p_email: normalizedEmail }
    )

    if (lookupErr || !userId) {
      return jsonResponse({ error: "Invalid email or recovery phrase." }, 401)
    }

    const { data: keyRow, error: keyErr } = await supabaseAdmin
      .from("user_recovery_keys")
      .select("key_hash")
      .eq("user_id", userId)
      .maybeSingle()

    if (keyErr || !keyRow?.key_hash) {
      return jsonResponse({ error: "Invalid email or recovery phrase." }, 401)
    }

    const computedHash = await hashRecoveryPhrase(words.join(" "), normalizedEmail)
    if (!constantTimeEqual(computedHash, String(keyRow.key_hash).toLowerCase())) {
      return jsonResponse({ error: "Invalid email or recovery phrase." }, 401)
    }

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: new_password,
    })

    if (updateErr) {
      return jsonResponse({ error: updateErr.message || "Failed to update password." }, 400)
    }

    return jsonResponse({ ok: true })
  } catch (err: any) {
    console.error("[recover-account] Error:", err)
    return jsonResponse({ error: "Recovery failed. Please try again." }, 500)
  }
})
