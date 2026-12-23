import { useCallback, useEffect, useState } from 'react'
import { Copy, ExternalLink, LoaderCircle, PackageCheck, RefreshCw, Truck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { thaiPostUrl } from './customerMessages'

type ParcelEvent = { status: string; description: string; location: string; at: string; receiver: string }
type Parcel = { barcode: string; description: string; location: string; eventAt: string; delivered: boolean; events: ParcelEvent[]; checkedAt: number }
type ParcelResult = { configured: boolean; parcel: Parcel | null; invalid?: boolean; failed?: boolean }

/** "19/07/2562 18:12:26+07:00" → "19/07/2562 18:12" */
function eventTime(value: string) {
  return value.replace(/[+-]\d{2}:\d{2}$/, '').replace(/(\d{2}:\d{2}):\d{2}$/, '$1')
}

/** Tracking number of a sent order and where Thailand Post says the parcel is. */
export function ParcelStatus({ trackingNo }: { trackingNo: string }) {
  const { t } = useTranslation()
  const [result, setResult] = useState<ParcelResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const url = thaiPostUrl(trackingNo)

  const load = useCallback(async (refresh: boolean, signal?: AbortSignal) => {
    setLoading(true)
    try {
      const response = await fetch(`/api/tracking?barcode=${encodeURIComponent(trackingNo)}${refresh ? '&refresh=1' : ''}`, { credentials: 'include', cache: 'no-store', signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const next = await response.json() as ParcelResult
      if (!signal?.aborted) setResult(next)
    } catch {
      if (!signal?.aborted) setResult((current) => ({ configured: true, parcel: current?.parcel ?? null, failed: true }))
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [trackingNo])

  useEffect(() => {
    // Only Thailand Post numbers can be looked up; other couriers just show their number.
    if (!url) return
    const controller = new AbortController()
    void load(false, controller.signal)
    return () => controller.abort()
  }, [load, url])

  const parcel = result?.parcel
  const latest = parcel?.events[0]
  const status = !url ? t('parcel.otherCourier')
    : !result ? t('parcel.loading')
      : latest ? parcel.description
        : result.failed ? t('parcel.failed')
          : !result.configured ? t('parcel.notConfigured')
            : t('parcel.noEvents')
  return (
    <section className={`parcel-card${parcel?.delivered ? ' delivered' : ''}`} aria-label={t('parcel.title')}>
      <span className="parcel-icon" aria-hidden="true">{parcel?.delivered ? <PackageCheck size={20} /> : <Truck size={20} />}</span>
      <div className="parcel-main">
        <strong>{status}</strong>
        {latest && <small>{[parcel.location, eventTime(parcel.eventAt)].filter(Boolean).join(' · ')}</small>}
        {latest && result?.failed && <small className="parcel-stale">{t('parcel.failed')}</small>}
        <span className="parcel-number">{trackingNo}
          <button type="button" className="progress-undo" onClick={() => { void navigator.clipboard?.writeText(trackingNo).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }) }}><Copy size={12} />{t(copied ? 'steps.copied' : 'progress.copy')}</button>
          {url && <a className="progress-undo" href={url} target="_blank" rel="noreferrer"><ExternalLink size={12} />{t('parcel.openSite')}</a>}
        </span>
        {parcel && parcel.events.length > 1 && <button type="button" className="progress-undo" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{t(open ? 'parcel.hideHistory' : 'parcel.showHistory', { count: parcel.events.length })}</button>}
        {open && parcel && <ol className="parcel-events">
          {parcel.events.map((event, index) => <li key={`${event.at}-${index}`}><strong>{event.description}</strong><small>{[event.location, eventTime(event.at), event.receiver].filter(Boolean).join(' · ')}</small></li>)}
        </ol>}
      </div>
      {url && result?.configured !== false && <button type="button" className="icon-button" aria-label={t('parcel.refresh')} disabled={loading} onClick={() => void load(true)}>{loading ? <LoaderCircle size={18} className="animate-spin" /> : <RefreshCw size={18} />}</button>}
    </section>
  )
}
