import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, BellRing, LoaderCircle, Share, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { disablePush, enablePush, getPushState, sendTestPush, type PushState } from './push'

function usePushState() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    getPushState().then((next) => { if (!cancelled) setState(next) }).catch(() => { if (!cancelled) setState('unsupported') })
    return () => { cancelled = true }
  }, [])
  const run = useCallback(async (action: () => Promise<PushState | void>) => {
    setBusy(true)
    setError('')
    try {
      const next = await action()
      if (next) setState(next)
    } catch {
      setError('failed')
    } finally {
      setBusy(false)
    }
  }, [])
  return { state, busy, error, enable: () => run(enablePush), disable: () => run(disablePush), test: () => run(async () => { await sendTestPush() }) }
}

/** Shown on the chat inbox until notifications are on for this device. */
export function NotificationPrompt() {
  const { t } = useTranslation()
  const { state, busy, error, enable } = usePushState()
  const [dismissed, setDismissed] = useState(() => {
    try { return sessionStorage.getItem('sweetie-push-prompt-dismissed') === '1' } catch { return false }
  })
  if (dismissed || (state !== 'off' && state !== 'needs-install')) return null
  const dismiss = () => {
    setDismissed(true)
    try { sessionStorage.setItem('sweetie-push-prompt-dismissed', '1') } catch { /* Shows again next time. */ }
  }
  return (
    <div className="push-prompt" role="note">
      <BellRing size={20} />
      <div className="push-prompt-text">
        <strong>{t('push.promptTitle')}</strong>
        <span>{state === 'needs-install' ? <>{t('push.installHint')} <Share size={13} className="inline align-[-2px]" /></> : t('push.promptHint')}</span>
        {error && <span className="push-error" role="alert">{t('push.error')}</span>}
      </div>
      {state === 'off' && <button type="button" className="btn btn-primary btn-sm" onClick={() => void enable()} disabled={busy}>{busy ? <LoaderCircle size={15} className="animate-spin" /> : null}{t('push.enable')}</button>}
      <button type="button" className="push-prompt-close" aria-label={t('push.dismiss')} onClick={dismiss}><X size={16} /></button>
    </div>
  )
}

/** Settings row: turn chat notifications on or off for this device and send a test. */
export function NotificationSettings() {
  const { t } = useTranslation()
  const { state, busy, error, enable, disable, test } = usePushState()
  const [tested, setTested] = useState(false)
  const statusText = state === null ? '…'
    : state === 'on' ? t('push.on')
      : state === 'off' ? t('push.off')
        : state === 'denied' ? t('push.denied')
          : state === 'needs-install' ? t('push.needsInstall')
            : t('push.unsupported')
  return (
    <div className="push-settings">
      <button type="button" className="info-bar" onClick={() => void (state === 'on' ? disable() : enable())} disabled={busy || (state !== 'on' && state !== 'off')} aria-pressed={state === 'on'}>
        {busy ? <LoaderCircle size={21} className="animate-spin" /> : state === 'on' ? <Bell size={21} /> : <BellOff size={21} />}
        <span className="info-bar-text"><strong>{t('push.settingTitle')}</strong></span>
        <span className={`info-bar-value${state === 'on' ? ' push-on' : ''}`}>{statusText}</span>
      </button>
      {state === 'needs-install' && <small className="backup-status">{t('push.installHint')}</small>}
      {state === 'denied' && <small className="backup-status">{t('push.deniedHint')}</small>}
      {state === 'on' && <button type="button" className="push-test-button" onClick={() => void test().then(() => setTested(true))} disabled={busy}>{t('push.test')}</button>}
      {tested && !error && <small className="backup-status" role="status">{t('push.testSent')}</small>}
      {error && <small className="backup-status" role="alert">{t('push.error')}</small>}
    </div>
  )
}
