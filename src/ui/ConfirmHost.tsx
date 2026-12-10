import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, HelpCircle } from 'lucide-react'
import { setConfirmListener, type ConfirmRequest } from './confirm'

/** Renders the popup asked for by confirmDialog(); it sits above any open sheet. */
export function ConfirmHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setConfirmListener((next) => setRequest((current) => {
      current?.resolve(false)
      return next
    }))
    return () => setConfirmListener(null)
  }, [])

  useEffect(() => {
    if (!request) return
    const card = cardRef.current
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    card?.querySelector<HTMLElement>('[data-confirm-cancel]')?.focus()
    // Capture keys first so the sheet underneath does not close or move focus too.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        finish(false)
      } else if (event.key === 'Tab' && card) {
        event.stopImmediatePropagation()
        const buttons = [...card.querySelectorAll<HTMLElement>('button')]
        const index = buttons.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
    // finish only reads the current request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  const finish = (ok: boolean) => {
    request?.resolve(ok)
    setRequest(null)
  }

  if (!request) return null
  const danger = request.tone === 'danger'
  return (
    <div className="confirm-backdrop" onClick={(event) => { if (event.target === event.currentTarget) finish(false) }}>
      <div className={`confirm-card${danger ? ' danger' : ''}`} ref={cardRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby={request.message ? 'confirm-message' : undefined}>
        <span className="confirm-icon" aria-hidden="true">{danger ? <AlertTriangle size={22} /> : <HelpCircle size={22} />}</span>
        <h2 id="confirm-title">{request.title}</h2>
        {request.message && <p id="confirm-message">{request.message}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" data-confirm-cancel onClick={() => finish(false)}>{request.cancelLabel}</button>
          <button type="button" className={`btn ${danger ? 'confirm-danger' : 'btn-primary'}`} onClick={() => finish(true)}>{request.confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
