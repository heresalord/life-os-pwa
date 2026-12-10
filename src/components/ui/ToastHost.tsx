import { useEffect, useState } from 'react'
import type { ToastDetail } from '../../lib/toast'

interface Toast extends ToastDetail {
  id: number
}

/** Renders toasts dispatched via showToast(); announced politely to AT. */
export function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([])

  useEffect(() => {
    let nextId = 1
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail
      const id = nextId++
      setToasts((current) => [...current.slice(-2), { ...detail, id }])
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id))
      }, 5000)
    }
    window.addEventListener('kairo:toast', onToast)
    return () => window.removeEventListener('kairo:toast', onToast)
  }, [])

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className="max-w-md rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-text shadow-lg"
        >
          {toast.message}
        </div>
      ))}
    </div>
  )
}
