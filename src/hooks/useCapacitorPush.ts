import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from '../lib/supabase'
import { safeInternalUrl } from '../lib/pushNotifications'

/**
 * Native (FCM/APNs) push registration.
 *
 * - Tokens are registered via the register_push_token RPC, which transfers
 *   a device token away from any previous account on the same device.
 * - Tokens and notification payloads are never logged.
 * - Notification taps only navigate to allowlisted in-app paths.
 * - When the signed-in user changes, the previous token registration is
 *   removed (best effort: if auth has already switched, the next
 *   registration for the new account transfers the token server-side).
 */
export function useCapacitorPush(userId: string | undefined) {
  const tokenRef = useRef<string | null>(null)

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !userId) return
    let cancelled = false
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sb = supabase as any

    const register = async () => {
      try {
        let permStatus = await PushNotifications.checkPermissions()
        if (permStatus.receive === 'prompt') {
          permStatus = await PushNotifications.requestPermissions()
        }
        if (permStatus.receive !== 'granted' || cancelled) return
        await PushNotifications.register()
      } catch {
        console.warn('[Push] Native registration failed')
      }
    }

    const addListeners = async () => {
      await PushNotifications.addListener('registration', async (token) => {
        if (cancelled || !token.value) return
        tokenRef.current = token.value
        const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
        const { error } = await sb.rpc('register_push_token', {
          p_platform: platform,
          p_token: token.value,
          p_device: platform,
        })
        if (error) console.warn('[Push] Token registration failed')
      })

      await PushNotifications.addListener('registrationError', () => {
        console.warn('[Push] Native registration error')
      })

      await PushNotifications.addListener(
        'pushNotificationActionPerformed',
        (notification) => {
          const data = notification.notification.data ?? {}
          const target = safeInternalUrl(data.url ?? data.action_url)
          window.location.href = target
        }
      )
    }

    void addListeners()
    void register()

    return () => {
      cancelled = true
      const token = tokenRef.current
      tokenRef.current = null
      if (token) {
        // Best-effort cleanup for the account that is signing out /
        // switching. If the session already belongs to another user, the
        // RPC only deletes rows owned by the current user, and the new
        // account's registration transfers the token server-side.
        void sb
          .rpc('unregister_push_token', { p_token: token })
          .then(() => undefined)
          .catch(() => undefined)
      }
      void PushNotifications.removeAllListeners()
    }
  }, [userId])
}
