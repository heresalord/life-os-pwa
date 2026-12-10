/**
 * Web Push subscription lifecycle.
 *
 * Registration goes through the register_web_push / unregister_push_token
 * RPCs so an endpoint belongs to exactly one account: subscribing after an
 * account switch transfers the endpoint away from the previous account.
 * Endpoints/tokens are never logged.
 */

const SAFE_PATH_PREFIXES = [
  '/projects',
  '/tasks',
  '/friends',
  '/finance',
  '/messages',
  '/notes',
  '/books',
  '/goals',
  '/day',
  '/settings',
  '/inbox',
  '/agenda',
  '/profile',
  '/more',
  '/trash',
]

/** Only same-app relative paths may be notification click targets. */
export function safeInternalUrl(value: unknown): string {
  if (typeof value !== 'string') return '/'
  const path = value.trim()
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.length > 512 ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0020\u007f]/.test(path)
  ) {
    return '/'
  }
  const pathname = path.split(/[?#]/)[0]
  if (pathname === '/') return path
  return SAFE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
    ? path
    : '/'
}

function vapidPublicKey(): string | undefined {
  try {
    return import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
  } catch {
    return undefined
  }
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)))
    .buffer as ArrayBuffer
}

async function getSupabase() {
  const { supabase } = await import('./supabase')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

export async function registerPushSW(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null
  try {
    return await navigator.serviceWorker.ready
  } catch {
    console.warn('[Push] Service worker not ready')
    return null
  }
}

export type PushResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'no_vapid_key'
        | 'no_sw_support'
        | 'permission_denied'
        | 'sw_failed'
        | 'unknown'
    }

export async function subscribeToPush(userId: string): Promise<PushResult> {
  const vapidKey = vapidPublicKey()
  if (!vapidKey) return { ok: false, reason: 'no_vapid_key' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, reason: 'no_sw_support' }
  }

  try {
    const reg = await registerPushSW()
    if (!reg) return { ok: false, reason: 'sw_failed' }

    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return { ok: false, reason: 'permission_denied' }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    })
    const subJson = sub.toJSON()
    if (!subJson.endpoint || !subJson.keys) {
      return { ok: false, reason: 'unknown' }
    }

    const supabase = await getSupabase()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    // Never register an endpoint under a stale/different account id.
    if (!user || user.id !== userId) return { ok: false, reason: 'unknown' }

    const { error } = await supabase.rpc('register_web_push', {
      p_endpoint: subJson.endpoint,
      p_keys: subJson.keys,
      p_user_agent: navigator.userAgent,
    })
    if (error) return { ok: false, reason: 'unknown' }
    return { ok: true }
  } catch {
    console.warn('[Push] Subscribe failed')
    return { ok: false, reason: 'unknown' }
  }
}

export async function unsubscribeFromPush(userId: string): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (!sub) return
    try {
      const supabase = await getSupabase()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (user && user.id === userId) {
        await supabase.rpc('unregister_push_token', { p_token: sub.endpoint })
      }
    } catch {
      console.warn('[Push] Server unregister failed')
    }
    // Always drop the local subscription, even if the server call failed.
    await sub.unsubscribe()
  } catch {
    console.warn('[Push] Unsubscribe failed')
  }
}

export async function isPushSubscribed(): Promise<boolean> {
  try {
    if (!('serviceWorker' in navigator)) return false
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    return !!sub
  } catch {
    return false
  }
}

// True only when the full push stack is available AND the VAPID key is set.
export const pushSupported =
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window &&
  Boolean(vapidPublicKey())
