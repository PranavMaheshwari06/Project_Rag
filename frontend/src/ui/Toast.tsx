import { useCallback, useEffect, useState } from 'react'
import './ui.css'

/** How long a toast stays; matches the toast keyframes (--t-toast in tokens.css). */
export const TOAST_MS = 3200

export type ToastState = { text: string; id: number } | null

/** `show(text)` puts up a toast; the same text twice restarts it and its timer. */
export function useToast(): { toast: ToastState; show: (text: string) => void } {
  const [toast, setToast] = useState<ToastState>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(t)
  }, [toast])
  const show = useCallback((text: string) => setToast((t) => ({ text, id: (t?.id ?? 0) + 1 })), [])
  return { toast, show }
}

/** Confirms an action. The live region is always in the page so screen readers announce each message. */
export function Toast({ toast }: { toast: ToastState }) {
  return (
    <div role="status" className="toast-region">
      {toast && (
        <div key={toast.id} className="toast m-toast">
          <span aria-hidden="true" className="toast-icon">
            ✓
          </span>
          {toast.text}
        </div>
      )}
    </div>
  )
}
