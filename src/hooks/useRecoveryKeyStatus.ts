import { useState, useEffect, useCallback } from 'react'
import { useAuth } from './useAuth'
import { isUserRecoveryKeyVerified, syncRecoveryKeyStatusFromServer } from '../lib/recoveryKey'

export function useRecoveryKeyStatus() {
  const { user } = useAuth()
  const [isVerified, setIsVerified] = useState<boolean>(() => isUserRecoveryKeyVerified(user?.id))

  const checkStatus = useCallback(() => {
    if (!user) {
      setIsVerified(true)
      return
    }
    setIsVerified(isUserRecoveryKeyVerified(user.id))
  }, [user])

  useEffect(() => {
    checkStatus()
    if (user?.id) {
      void syncRecoveryKeyStatusFromServer(user.id).then(setIsVerified)
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key?.startsWith('life_os_recovery_')) {
        checkStatus()
      }
    }

    window.addEventListener('storage', handleStorage)
    window.addEventListener('recovery-key-updated', checkStatus)

    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('recovery-key-updated', checkStatus)
    }
  }, [user?.id, checkStatus])

  return {
    isVerified,
    refreshStatus: checkStatus,
  }
}
