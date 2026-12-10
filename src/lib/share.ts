/**
 * Collaborative sharing client.
 *
 * Security model (see 20261210_security_hardening.sql):
 * - Codes are generated server-side with ~192 bits of entropy, stored only
 *   as SHA-256 hashes, bound to the recipient email, expiring (7 days by
 *   default), and single-use.
 * - Create/redeem/revoke go through SECURITY DEFINER RPCs that verify item
 *   ownership. There is deliberately NO direct-table fallback: if the RPC
 *   is unavailable, sharing fails closed.
 * - The plaintext code is returned exactly once at creation and is never
 *   readable back from the database.
 */

export type ShareItemType = 'project' | 'task' | 'inbox'

export interface SharedItem {
  id: string
  shared_by: string
  shared_with_email: string
  shared_with_id: string | null
  item_type: ShareItemType
  item_id: string
  /** Always null after creation; kept for API compatibility. */
  code: string | null
  status: 'pending' | 'accepted' | 'revoked' | 'expired'
  created_at: string
  expires_at?: string | null
  redeemed_at?: string | null
  revoked_at?: string | null
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Canonical form: uppercase, whitespace removed. */
export function normalizeShareCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '')
}

export function isValidShareCode(code: string): boolean {
  // New codes are SHARE-<48 hex>; legacy pending codes were SHARE-<6 chars>
  // and remain redeemable until their (shortened) expiry.
  return /^SHARE-?[A-Z0-9]{6,64}$/.test(normalizeShareCode(code))
}

export function isValidShareEmail(email: string): boolean {
  const clean = email.trim().toLowerCase()
  return clean.length <= 254 && EMAIL_RE.test(clean)
}

async function getSupabase() {
  const { supabase } = await import('./supabase')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

/**
 * Create a share code for an item the caller owns.
 * Returns the plaintext code (shown once; only its hash is stored).
 */
export async function createShareCode(
  type: ShareItemType,
  itemId: string,
  targetEmail: string
): Promise<string> {
  if (!UUID_RE.test(itemId)) throw new Error('Invalid item to share')
  const email = targetEmail.trim().toLowerCase()
  if (!isValidShareEmail(email)) throw new Error('Invalid recipient email')

  const supabase = await getSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Authentication required to share items')

  const { data, error } = await supabase.rpc('create_share_code', {
    p_item_type: type,
    p_item_id: itemId,
    p_recipient_email: email,
  })
  if (error || !data?.code) {
    throw new Error(error?.message || 'Could not create share code')
  }
  return data.code as string
}

/**
 * Redeem a share code. The code must have been issued to the caller's
 * email address, be unexpired, and not have been redeemed before.
 */
export async function redeemShareCode(code: string): Promise<SharedItem> {
  const cleanCode = normalizeShareCode(code)
  if (!isValidShareCode(cleanCode)) {
    throw new Error('Invalid or expired share code')
  }

  const supabase = await getSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Authentication required to redeem share codes')

  const { data, error } = await supabase.rpc('redeem_share_code', {
    p_code: cleanCode,
  })
  if (error) throw new Error('Invalid or expired share code')
  if (!data || data.ok === false) {
    throw new Error(
      data?.error === 'rate_limited'
        ? 'Too many attempts. Please try again later.'
        : 'Invalid or expired share code'
    )
  }
  return data as SharedItem
}

/** Revoke a share the caller sent, or leave a share the caller accepted. */
export async function revokeShareCode(shareId: string): Promise<boolean> {
  if (!UUID_RE.test(shareId)) return false
  const supabase = await getSupabase()
  const { data, error } = await supabase.rpc('revoke_share_code', {
    p_share_id: shareId,
  })
  if (error) throw new Error('Could not revoke share')
  return Boolean(data)
}

const SHARED_ITEM_COLUMNS =
  'id, shared_by, shared_with_email, shared_with_id, item_type, item_id, ' +
  'status, created_at, expires_at, redeemed_at, revoked_at'

/** Fetch shares sent by / received by the current user (codes excluded). */
export async function fetchMySharedItems(): Promise<{
  sent: SharedItem[]
  received: SharedItem[]
}> {
  const supabase = await getSupabase()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { sent: [], received: [] }

  const { data, error } = await supabase
    .from('shared_items')
    .select(SHARED_ITEM_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(200)

  if (error) {
    console.warn('[share] fetchMySharedItems failed')
    return { sent: [], received: [] }
  }

  const items = ((data ?? []) as Record<string, unknown>[]).map(
    (row) => ({ ...row, code: null }) as unknown as SharedItem
  )
  return {
    sent: items.filter((i) => i.shared_by === user.id),
    received: items.filter((i) => i.shared_by !== user.id),
  }
}
