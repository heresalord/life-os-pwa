export interface ToastDetail {
  message: string
  tone?: 'info' | 'error' | 'success'
}

/** Dispatch a non-blocking, screen-reader-announced toast (see ToastHost). */
export function showToast(message: string, tone: ToastDetail['tone'] = 'info') {
  window.dispatchEvent(new CustomEvent<ToastDetail>('kairo:toast', { detail: { message, tone } }))
}
