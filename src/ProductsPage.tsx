import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Check, ChevronRight, Clock3, History, ImagePlus, LayoutGrid, LoaderCircle, Minus, Package, PackagePlus, Plus, Search, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { imageToDataUrl } from './imageData'
import { nextLot, StockApiError, useProducts, type LotInput, type ProductInput, type StockLot, type StockProduct } from './products'
import { BottomNavigation, ProductImage, ScreenHeader, SkeletonLine } from './ui/components'
import { useDialogAccessibility } from './ui/hooks'
import { confirmDelete, confirmDiscard } from './ui/confirm'

type Tab = 'all' | 'preorder' | 'ready'
const TABS: Tab[] = ['all', 'preorder', 'ready']
const TAB_KEY = 'sweetie-stock-tab-v1'
const RATE_KEY = 'sweetie-cny-thb-rate-v1'
const REMOVE_REASONS = ['damaged', 'lost', 'miscount', 'personal'] as const

function formatAmount(value: number, language: string) {
  return new Intl.NumberFormat(language === 'th' ? 'th-TH' : 'en-US', { maximumFractionDigits: 2 }).format(value)
}

function savedRate() {
  try { const rate = Number(localStorage.getItem(RATE_KEY)); return rate > 0 ? rate : 5.02 } catch { return 5.02 }
}

function todayInput() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function formatDay(timestamp: number, language: string) {
  return new Date(timestamp).toLocaleDateString(language === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: '2-digit' })
}

const decimal = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
const toNumber = (value: string) => (value.trim() === '' ? null : Number(value) || 0)

/** A bottom-sheet dialog shared by the stock forms. */
function Sheet({ title, kicker, onClose, children, labelId }: { title: string; kicker: string; onClose: () => void; children: ReactNode; labelId: string }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLElement | null>(null)
  useDialogAccessibility(ref, onClose)
  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="create-order-modal stock-modal" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={labelId}>
        <header className="modal-header">
          <div><p>{kicker}</p><h2 id={labelId}>{title}</h2></div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={onClose} aria-label={t('stock.close')}><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}

export type ProductDraft = { name: string; image: string; note: string; isPreorder: boolean; isReady: boolean; preorderPrice: string; preorderEstCost: string; price: string }

function draftFrom(product: StockProduct | undefined, tab: Tab, initial?: Partial<ProductDraft>): ProductDraft {
  return product
    ? { name: product.name, image: product.image, note: product.note, isPreorder: product.isPreorder, isReady: product.isReady, preorderPrice: product.preorderPrice == null ? '' : String(product.preorderPrice), preorderEstCost: product.preorderEstCost == null ? '' : String(product.preorderEstCost), price: product.price ? String(product.price) : '' }
    : { name: '', image: '', note: '', isPreorder: tab !== 'ready', isReady: tab === 'ready', preorderPrice: '', preorderEstCost: '', price: '', ...initial }
}

/** Create or edit a product. Exported so the chat can create one from a customer's photo. */
export function ProductDialog({ product, tab, initial, onClose, onSave, onDelete, onAddLot, onRemoveStock, onDeleteLot }: {
  product?: StockProduct
  tab: Tab
  /** Prefill for a new product, such as a photo taken from the chat. */
  initial?: Partial<ProductDraft>
  onClose: () => void
  onSave: (input: ProductInput) => Promise<StockProduct>
  onDelete?: () => Promise<unknown>
  onAddLot?: () => void
  onRemoveStock?: () => void
  onDeleteLot?: (lot: StockLot) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const [draft, setDraft] = useState(() => draftFrom(product, tab, initial))
  const initialSnapshot = useRef(JSON.stringify(draftFrom(product, tab)))
  const [saving, setSaving] = useState(false)
  const [preparingImage, setPreparingImage] = useState(false)
  const [error, setError] = useState('')
  const update = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const estProfit = draft.preorderPrice && draft.preorderEstCost ? Number(draft.preorderPrice) - Number(draft.preorderEstCost) : null

  const requestClose = async () => {
    if (saving) return
    if (JSON.stringify(draft) !== initialSnapshot.current && !await confirmDiscard(t('stock.discardUnsaved'))) return
    onClose()
  }

  const choosePhoto = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setError(t('createOrder.imageTypeError')); return }
    setPreparingImage(true)
    setError('')
    try { update('image', await imageToDataUrl(file)) } catch { setError(t('createOrder.imageReadError')) } finally { setPreparingImage(false) }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    if (!draft.isPreorder && !draft.isReady) { setError(t('stock.tagRequired')); return }
    // A blank price would be sold at ฿0 and count as fully paid.
    if (draft.isReady && !(Number(draft.price) > 0)) { setError(t('stock.readyPriceRequired')); return }
    setSaving(true)
    setError('')
    try {
      await onSave({
        id: product?.id, name: draft.name.trim(), image: draft.image, note: draft.note.trim(),
        isPreorder: draft.isPreorder, isReady: draft.isReady,
        preorderPrice: draft.isPreorder ? toNumber(draft.preorderPrice) : product?.preorderPrice ?? null,
        preorderEstCost: draft.isPreorder ? toNumber(draft.preorderEstCost) : product?.preorderEstCost ?? null,
        price: toNumber(draft.price) ?? 0,
      })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('stock.saveError'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!onDelete || !await confirmDelete(t('stock.confirmDelete', { name: product?.name ?? '' }))) return
    setSaving(true)
    try { await onDelete(); onClose() } catch { setError(t('stock.deleteError')) } finally { setSaving(false) }
  }

  const removeLot = async (lot: StockLot) => {
    if (!await confirmDelete(t('lot.confirmDelete', { count: lot.qtyIn }))) return
    try { await onDeleteLot?.(lot) } catch (cause) { setError(cause instanceof StockApiError && cause.code === 'lot_in_use' ? t('lot.inUse') : t('stock.saveError')) }
  }

  return (
    <Sheet title={product ? t('stock.edit') : t('stock.add')} kicker={t('stock.title')} onClose={requestClose} labelId="stock-dialog-heading">
      <form className="order-form stock-form" onSubmit={submit}>
        <div className="stock-photo-row">
          <div className="draft-item-photo"><ProductImage src={draft.image} alt={draft.name} /></div>
          <div className="stock-photo-actions">
            <label className="upload-image-button btn btn-outline btn-sm">
              {preparingImage ? <LoaderCircle size={16} className="animate-spin" /> : <ImagePlus size={16} />} {preparingImage ? t('createOrder.preparingImage') : t('stock.photo')}
              <input type="file" accept="image/*" disabled={preparingImage} onChange={(event) => void choosePhoto(event.target.files?.[0])} />
            </label>
            {draft.image && <button type="button" className="remove-photo-button" onClick={() => update('image', '')}>{t('createOrder.removeImage')}</button>}
          </div>
        </div>
        <label><span className="field-label">{t('stock.name')} <span className="required-star">*</span></span><input value={draft.name} onChange={(event) => update('name', event.target.value)} required maxLength={200} /></label>

        <fieldset className="tag-toggle-group">
          <legend className="field-label">{t('stock.sellAs')} <span className="required-star">*</span></legend>
          <label className={`tag-toggle preorder${draft.isPreorder ? ' on' : ''}`}><input type="checkbox" checked={draft.isPreorder} onChange={(event) => update('isPreorder', event.target.checked)} /><Clock3 size={16} aria-hidden="true" />{t('fulfillment.preorder')}</label>
          <label className={`tag-toggle ready${draft.isReady ? ' on' : ''}`}><input type="checkbox" checked={draft.isReady} onChange={(event) => update('isReady', event.target.checked)} /><Package size={16} aria-hidden="true" />{t('fulfillment.ready')}</label>
        </fieldset>

        {draft.isPreorder && <section className="stock-section preorder">
          <h3><Clock3 size={16} aria-hidden="true" />{t('fulfillment.preorder')}</h3>
          <div className="form-grid two-columns">
            <label><span className="field-label">{t('stock.preorderPrice')} <span className="required-star">*</span></span><input inputMode="decimal" value={draft.preorderPrice} onChange={(event) => update('preorderPrice', decimal(event.target.value))} required /></label>
            <label><span className="field-label">{t('stock.estCost')}</span><input inputMode="decimal" value={draft.preorderEstCost} onChange={(event) => update('preorderEstCost', decimal(event.target.value))} /></label>
          </div>
          <p className="stock-hint">{estProfit === null ? t('stock.estProfitHint') : <>{t('stock.estProfit')} <strong className={estProfit < 0 ? 'negative-text' : 'positive-text'}>฿{formatAmount(estProfit, language)}</strong> · {t('stock.estOnly')}</>}</p>
        </section>}

        {draft.isReady && <section className="stock-section ready">
          <h3><Package size={16} aria-hidden="true" />{t('fulfillment.ready')}</h3>
          <label><span className="field-label">{t('stock.readyPrice')} <span className="required-star">*</span></span><input inputMode="decimal" value={draft.price} onChange={(event) => update('price', decimal(event.target.value))} required /></label>
          {product && <>
            <div className="lot-head"><strong>{t('lot.title')}</strong><span className="num">{t('stock.inStock', { count: product.stock })}</span></div>
            {product.lots.length === 0 ? <p className="stock-hint">{t('lot.empty')}</p> : <ul className="lot-list">
              {product.lots.slice().reverse().map((lot) => (
                <li key={lot.id} className={lot.qtyLeft === 0 ? 'spent' : ''}>
                  <span className="lot-main">
                    <strong>{formatDay(lot.receivedAt, language)}</strong>
                    <small>{lot.costRMB != null && lot.rate ? `¥${formatAmount(lot.costRMB, language)} × ${formatAmount(lot.rate, language)} · ` : ''}{t('lot.unitCost', { amount: formatAmount(lot.unitCost, language) })}{lot.note ? ` · ${lot.note}` : ''}</small>
                  </span>
                  <span className="lot-qty num">{lot.qtyLeft}/{lot.qtyIn}</span>
                  {!lot.used && <button type="button" className="icon-button lot-delete" onClick={() => void removeLot(lot)} aria-label={t('lot.delete')}><Trash2 size={16} /></button>}
                </li>
              ))}
            </ul>}
            <div className="lot-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={onAddLot}><PackagePlus size={16} />{t('lot.add')}</button>
              {product.stock > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={onRemoveStock}><Minus size={16} />{t('lot.remove')}</button>}
            </div>
          </>}
          {!product && <p className="stock-hint">{t('lot.afterCreate')}</p>}
        </section>}

        <label><span className="field-label">{t('stock.note')}</span><textarea value={draft.note} onChange={(event) => update('note', event.target.value)} rows={2} maxLength={500} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions stock-actions">
          {product && onDelete && <button type="button" className="btn btn-ghost btn-square stock-delete" onClick={() => void remove()} disabled={saving} aria-label={t('stock.delete')} title={t('stock.delete')}><Trash2 size={18} /></button>}
          <button type="submit" className="btn btn-primary" disabled={saving || preparingImage}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{t('stock.save')}</button>
        </footer>
      </form>
    </Sheet>
  )
}

function LotDialog({ products, productId, onClose, onSave, onNewProduct }: {
  products: StockProduct[]
  productId?: string
  onClose: () => void
  onSave: (lot: LotInput) => Promise<unknown>
  onNewProduct: () => void
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const [selected, setSelected] = useState(productId ?? '')
  const product = products.find((item) => item.id === selected)
  const [qty, setQty] = useState('')
  const [costRMB, setCostRMB] = useState('')
  const [initialRate] = useState(() => String(savedRate()))
  const [rate, setRate] = useState(initialRate)
  const [costTHB, setCostTHB] = useState('')
  const [thbEdited, setThbEdited] = useState(false)
  const [chinaShip, setChinaShip] = useState('')
  const [salePrice, setSalePrice] = useState(() => product?.price ? String(product.price) : '')
  const [initialDay] = useState(todayInput)
  const [day, setDay] = useState(initialDay)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const isDirty = Boolean(qty || costRMB || costTHB || chinaShip || note.trim())
    || rate !== initialRate || day !== initialDay || salePrice !== (product?.price ? String(product.price) : '')
  const requestClose = async () => {
    if (saving || (isDirty && !await confirmDiscard(t('stock.discardUnsaved')))) return
    onClose()
  }

  const autoTHB = costRMB && Number(rate) > 0 ? Math.round(Number(costRMB) * Number(rate) * 100) / 100 : null
  const thb = thbEdited ? toNumber(costTHB) : autoTHB
  const units = Math.max(0, Math.round(Number(qty) || 0))
  const unitCost = thb !== null && units > 0 ? thb + (Number(chinaShip) || 0) / units : null
  const unitProfit = unitCost !== null && salePrice ? Number(salePrice) - unitCost : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    if (!product) { setError(t('lot.pickProduct')); return }
    if (thb === null) { setError(t('lot.costRequired')); return }
    if (!(Number(salePrice) > 0)) { setError(t('stock.readyPriceRequired')); return }
    setSaving(true)
    setError('')
    const [year, month, date] = day.split('-').map(Number)
    try {
      await onSave({ productId: product.id, qty: units, costRMB: toNumber(costRMB), rate: toNumber(rate), costTHB: thb, chinaShip: Number(chinaShip) || 0, salePrice: toNumber(salePrice), receivedAt: new Date(year, month - 1, date, 12).getTime(), note: note.trim() })
      try { if (Number(rate) > 0) localStorage.setItem(RATE_KEY, rate) } catch { /* the rate is only a convenience */ }
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('stock.saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title={t('lot.add')} kicker={product?.name ?? t('stock.title')} onClose={() => void requestClose()} labelId="lot-dialog-heading">
      <form className="order-form stock-form" onSubmit={submit}>
        {!productId && <label><span className="field-label">{t('lot.product')} <span className="required-star">*</span></span>
          <select value={selected} onChange={(event) => { if (event.target.value === '__new') onNewProduct(); else { setSelected(event.target.value); const picked = products.find((item) => item.id === event.target.value); setSalePrice(picked?.price ? String(picked.price) : '') } }} required>
            <option value="" disabled>{t('lot.pickProduct')}</option>
            {products.slice().sort((a, b) => a.name.localeCompare(b.name, 'th')).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            <option value="__new">+ {t('lot.newProduct')}</option>
          </select>
        </label>}
        <div className="form-grid two-columns">
          <label><span className="field-label">{t('lot.qty')} <span className="required-star">*</span></span><input inputMode="numeric" value={qty} onChange={(event) => setQty(event.target.value.replace(/\D/g, ''))} required autoFocus={Boolean(productId)} /></label>
          <label><span className="field-label">{t('lot.costRMB')}</span><input inputMode="decimal" value={costRMB} onChange={(event) => setCostRMB(decimal(event.target.value))} /></label>
          <label><span className="field-label">{t('createOrder.exchangeRate')}</span><input inputMode="decimal" value={rate} onChange={(event) => setRate(decimal(event.target.value))} /></label>
          <label><span className="field-label">{t('lot.costTHB')} <span className="required-star">*</span></span><input inputMode="decimal" value={thbEdited ? costTHB : autoTHB === null ? '' : String(autoTHB)} placeholder={t('lot.autoHint')} onChange={(event) => { setThbEdited(true); setCostTHB(decimal(event.target.value)) }} /></label>
          <label><span className="field-label">{t('lot.chinaShip')}</span><input inputMode="decimal" value={chinaShip} onChange={(event) => setChinaShip(decimal(event.target.value))} /></label>
          <label><span className="field-label">{t('stock.readyPrice')} <span className="required-star">*</span></span><input inputMode="decimal" value={salePrice} onChange={(event) => setSalePrice(decimal(event.target.value))} required /></label>
          <label><span className="field-label">{t('lot.receivedAt')}</span><input type="date" value={day} onChange={(event) => setDay(event.target.value)} required /></label>
          <label><span className="field-label">{t('stock.note')}</span><input value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} /></label>
        </div>
        <div className="lot-preview" aria-live="polite">
          <span>{t('lot.unitCostLabel')}<strong className="num">{unitCost === null ? '—' : `฿${formatAmount(unitCost, language)}`}</strong></span>
          <span>{t('lot.unitProfit')}<strong className={`num ${unitProfit !== null && unitProfit < 0 ? 'negative-text' : 'positive-text'}`}>{unitProfit === null ? '—' : `฿${formatAmount(unitProfit, language)}`}</strong></span>
        </div>
        <p className="stock-hint">{t('lot.fifoHint')}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions stock-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{t('lot.save')}</button>
        </footer>
      </form>
    </Sheet>
  )
}

function RemoveStockDialog({ product, onClose, onSave }: { product: StockProduct; onClose: () => void; onSave: (qty: number, reason: string) => Promise<unknown> }) {
  const { t } = useTranslation()
  const [qty, setQty] = useState('1')
  const [reason, setReason] = useState<string>(REMOVE_REASONS[0])
  const [other, setOther] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const requestClose = async () => {
    if (saving || ((qty !== '1' || other.trim() || reason !== REMOVE_REASONS[0]) && !await confirmDiscard(t('stock.discardUnsaved')))) return
    onClose()
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const units = Math.round(Number(qty) || 0)
    if (saving || units < 1) return
    setSaving(true)
    setError('')
    try {
      await onSave(units, reason === 'other' ? other.trim() || t('lot.reasons.other') : t(`lot.reasons.${reason}`))
      onClose()
    } catch (cause) {
      setError(cause instanceof StockApiError && cause.code === 'insufficient_stock' ? t('lot.notEnough', { count: product.stock }) : t('stock.saveError'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Sheet title={t('lot.remove')} kicker={product.name} onClose={() => void requestClose()} labelId="remove-stock-heading">
      <form className="order-form stock-form" onSubmit={submit}>
        <label><span className="field-label">{t('lot.qty')} <span className="required-star">*</span></span><input inputMode="numeric" value={qty} onChange={(event) => setQty(event.target.value.replace(/\D/g, ''))} required /></label>
        <fieldset className="pill-row reason-row">
          <legend className="field-label">{t('lot.reason')}</legend>
          {[...REMOVE_REASONS, 'other'].map((key) => <button type="button" key={key} className="pill" aria-pressed={reason === key} onClick={() => setReason(key)}>{t(`lot.reasons.${key}`)}</button>)}
        </fieldset>
        {reason === 'other' && <label><span className="field-label">{t('lot.reasonOther')}</span><input value={other} maxLength={200} onChange={(event) => setOther(event.target.value)} required /></label>}
        <p className="stock-hint">{t('lot.removeHint')}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions stock-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{t('lot.removeConfirm')}</button>
        </footer>
      </form>
    </Sheet>
  )
}

type Dialog =
  | { kind: 'product'; product?: StockProduct; then?: 'lot' }
  | { kind: 'lot'; productId?: string }
  | { kind: 'remove'; productId: string }
  | { kind: 'history' }

/** Every stock-in (lot), newest first, grouped by month: what was bought, when, and for how much. */
function PurchaseHistory({ products, onClose, onOpenProduct }: { products: StockProduct[]; onClose: () => void; onOpenProduct: (product: StockProduct) => void }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const [query, setQuery] = useState('')
  const months = useMemo(() => {
    const key = query.trim().toLocaleLowerCase()
    const rows = products.flatMap((product) => product.lots.map((lot) => ({ product, lot })))
      .filter(({ product, lot }) => !key || `${product.name} ${lot.note}`.toLocaleLowerCase().includes(key))
      .sort((a, b) => b.lot.receivedAt - a.lot.receivedAt)
    const groups: { label: string; units: number; spent: number; rows: typeof rows }[] = []
    for (const row of rows) {
      const label = new Date(row.lot.receivedAt).toLocaleDateString(language === 'th' ? 'th-TH' : 'en-GB', { month: 'long', year: 'numeric' })
      let group = groups[groups.length - 1]
      if (!group || group.label !== label) { group = { label, units: 0, spent: 0, rows: [] }; groups.push(group) }
      group.units += row.lot.qtyIn
      group.spent += row.lot.qtyIn * row.lot.unitCost
      group.rows.push(row)
    }
    return groups
  }, [products, query, language])
  return (
    <Sheet title={t('history.title')} kicker={t('stock.title')} onClose={onClose} labelId="purchase-history-heading">
      <div className="order-form history-body">
        <label className="search-field history-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">{t('stock.search')}</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('stock.search')} />
        </label>
        {months.length === 0 && <p className="stock-hint history-empty">{query ? t('stock.noMatch') : t('history.empty')}</p>}
        {months.map((month) => (
          <section className="history-month" key={month.label}>
            <header><strong>{month.label}</strong><span className="num">{t('history.monthTotal', { units: formatAmount(month.units, language), amount: formatAmount(Math.round(month.spent), language) })}</span></header>
            <ul>
              {month.rows.map(({ product, lot }) => (
                <li key={lot.id}>
                  <button type="button" onClick={() => onOpenProduct(product)}>
                    <span className="stock-row-photo"><ProductImage src={product.image} alt="" /></span>
                    <span className="history-main">
                      <strong>{product.name}</strong>
                      <small>{formatDay(lot.receivedAt, language)} · {t('history.qty', { count: lot.qtyIn })}{lot.costRMB != null && lot.rate ? ` · ¥${formatAmount(lot.costRMB, language)} × ${formatAmount(lot.rate, language)}` : ''}{lot.chinaShip ? ` · ${t('history.ship', { amount: formatAmount(lot.chinaShip, language) })}` : ''}</small>
                      <small>{t('lot.unitCost', { amount: formatAmount(lot.unitCost, language) })} · {t('history.left', { left: lot.qtyLeft, total: lot.qtyIn })}{lot.note ? ` · ${lot.note}` : ''}</small>
                    </span>
                    <span className="history-total num">฿{formatAmount(Math.round(lot.qtyIn * lot.unitCost), language)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  )
}

export function ProductsPage() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const { products, loading, error, reload, save, remove, addLot, deleteLot, removeStock } = useProducts()
  const [tab, setTab] = useState<Tab>(() => { try { const saved = localStorage.getItem(TAB_KEY); return saved === 'preorder' || saved === 'ready' ? saved : 'all' } catch { return 'all' } })
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const chooseTab = (next: Tab) => { setTab(next); try { localStorage.setItem(TAB_KEY, next) } catch { /* remembered tab is optional */ } }

  const counts = useMemo(() => ({ all: products.length, preorder: products.filter((product) => product.isPreorder).length, ready: products.filter((product) => product.isReady).length }), [products])
  const visible = useMemo(() => {
    const key = query.trim().toLocaleLowerCase()
    return products
      .filter((product) => tab === 'all' || (tab === 'preorder' ? product.isPreorder : product.isReady))
      .filter((product) => tab !== 'ready' || filter === 'all' || (filter === 'in' ? product.stock > 0 : product.stock <= 0))
      .filter((product) => !key || `${product.name} ${product.note}`.toLocaleLowerCase().includes(key))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'))
  }, [products, query, filter, tab])
  const readyProducts = products.filter((product) => product.isReady)
  const totalUnits = readyProducts.reduce((sum, product) => sum + product.stock, 0)
  const outCount = readyProducts.filter((product) => product.stock <= 0).length
  const stockValue = readyProducts.reduce((sum, product) => sum + product.lots.reduce((lotSum, lot) => lotSum + lot.qtyLeft * lot.unitCost, 0), 0)
  const lotCount = products.reduce((sum, product) => sum + product.lots.length, 0)
  const current = (id?: string) => products.find((product) => product.id === id)
  const tabIcon = (key: Tab) => key === 'all' ? <LayoutGrid size={16} aria-hidden="true" /> : key === 'preorder' ? <Clock3 size={16} aria-hidden="true" /> : <Package size={16} aria-hidden="true" />

  return (
    <section className="app-screen stock-screen" aria-label={t('stock.title')}>
      <ScreenHeader title={t('stock.title')} />
      <div className="screen-surface has-dock">
        <div className="surface-scroll">
          <div className="segmented stock-tabs" role="tablist" aria-label={t('stock.tabs')}>
            {TABS.map((key) => (
              <button type="button" role="tab" key={key} aria-selected={tab === key} className={tab === key ? 'on' : ''} onClick={() => chooseTab(key)}>
                {tabIcon(key)}<b>{t(key === 'all' ? 'stock.allTab' : `fulfillment.${key}`)}</b><span className="num">{counts[key]}</span>
              </button>
            ))}
          </div>
          {tab !== 'preorder' && <div className="stat-strip">
            <div className="stat-tile accent"><span>{t('stock.units')}</span><strong>{formatAmount(totalUnits, language)}</strong></div>
            <div className="stat-tile"><span>{t('stock.value')}</span><strong>฿{formatAmount(Math.round(stockValue), language)}</strong></div>
            <div className={`stat-tile${outCount ? ' bad' : ''}`}><span>{t('stock.outOfStock')}</span><strong>{outCount}</strong></div>
          </div>}
          <button type="button" className="history-link" onClick={() => setDialog({ kind: 'history' })}>
            <History size={18} aria-hidden="true" /><span>{t('history.title')}</span><small className="num">{t('history.count', { count: lotCount })}</small><ChevronRight size={18} aria-hidden="true" />
          </button>
          <label className="search-field stock-search">
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">{t('stock.search')}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('stock.search')} />
          </label>
          {tab === 'ready' && <div className="pill-row stock-filter-row" role="group" aria-label={t('stock.filter')}>
            {(['all', 'in', 'out'] as const).map((key) => <button type="button" key={key} className="pill" aria-pressed={filter === key} onClick={() => setFilter(key)}>{t(`stock.filters.${key}`)}</button>)}
          </div>}

          {error && <div className="sheet-error" role="alert">{t('stock.loadError')} <button type="button" onClick={() => void reload()}>{t('sheet.retry')}</button></div>}
          {loading && <div className="stock-list" aria-busy="true">{Array.from({ length: 5 }, (_, index) => <SkeletonLine key={index} className="h-24 w-full rounded-2xl" />)}</div>}
          {!loading && !error && counts[tab] === 0 && <div className="chat-empty"><Package size={34} /><p>{t(tab === 'preorder' ? 'stock.emptyPreorder' : tab === 'ready' ? 'stock.emptyReady' : 'stock.empty')}</p></div>}
          {!loading && counts[tab] > 0 && visible.length === 0 && <p className="sheet-message">{t('stock.noMatch')}</p>}

          <ul className="stock-list">
            {visible.map((product) => {
              const lot = nextLot(product)
              const estProfit = product.preorderPrice != null && product.preorderEstCost != null ? product.preorderPrice - product.preorderEstCost : null
              const open = () => setDialog({ kind: 'product', product })
              return (
                <li key={product.id} className="stock-item">
                  <button type="button" className="stock-item-head" onClick={open} aria-label={`${t('stock.edit')} ${product.name}`}>
                    <span className="stock-row-photo"><ProductImage src={product.image} alt="" /></span>
                    <strong>{product.name}</strong>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  <div className="stock-variants">
                    {product.isPreorder && tab !== 'ready' && <button type="button" className="stock-variant preorder" onClick={open}>
                      <span className="variant-tag"><Clock3 size={14} aria-hidden="true" />{t('fulfillment.preorder')}</span>
                      <small>{estProfit === null ? t('stock.noEstimate') : t('stock.estProfitShort', { amount: formatAmount(estProfit, language) })}</small>
                      <strong className="num">฿{formatAmount(product.preorderPrice ?? 0, language)}</strong>
                    </button>}
                    {product.isReady && tab !== 'preorder' && <div className="stock-variant ready">
                      <button type="button" className="variant-open" onClick={open}>
                        <span className="variant-tag"><Package size={14} aria-hidden="true" />{t('fulfillment.ready')}</span>
                        <small><span className={`stock-count${product.stock <= 0 ? ' empty' : product.stock <= 2 ? ' low' : ''}`}>{product.stock <= 0 ? t('stock.soldOut') : t('stock.inStock', { count: product.stock })}</span>{lot && <span className="variant-cost">{t('lot.nextCost', { amount: formatAmount(lot.unitCost, language) })}</span>}</small>
                        <strong className="num">฿{formatAmount(product.price, language)}</strong>
                      </button>
                      <button type="button" className="icon-button variant-add" onClick={() => setDialog({ kind: 'lot', productId: product.id })} aria-label={`${t('lot.add')}: ${product.name}`}><PackagePlus size={18} /></button>
                    </div>}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="action-dock stock-dock">
          {tab !== 'preorder' && <button type="button" className={`cta${tab === 'all' ? ' cta-secondary' : ''}`} onClick={() => setDialog({ kind: 'lot' })}><PackagePlus size={20} aria-hidden="true" />{t('lot.add')}</button>}
          {tab !== 'ready' && <button type="button" className="cta" onClick={() => setDialog({ kind: 'product' })}><Plus size={20} aria-hidden="true" />{t('stock.add')}</button>}
        </div>
      </div>
      <BottomNavigation />
      {dialog?.kind === 'product' && <ProductDialog
        key={dialog.product?.id ?? 'new'}
        product={current(dialog.product?.id) ?? dialog.product}
        tab={dialog.then === 'lot' ? 'ready' : tab}
        onClose={() => setDialog(null)}
        onSave={async (input) => { const saved = await save(input); if (dialog.then === 'lot') window.setTimeout(() => setDialog({ kind: 'lot', productId: saved.id })); return saved }}
        onDelete={dialog.product ? () => remove(dialog.product!.id) : undefined}
        onAddLot={dialog.product ? () => setDialog({ kind: 'lot', productId: dialog.product!.id }) : undefined}
        onRemoveStock={dialog.product ? () => setDialog({ kind: 'remove', productId: dialog.product!.id }) : undefined}
        onDeleteLot={(lot) => deleteLot(lot.id)}
      />}
      {dialog?.kind === 'lot' && <LotDialog products={products} productId={dialog.productId} onClose={() => setDialog(null)} onSave={addLot} onNewProduct={() => setDialog({ kind: 'product', then: 'lot' })} />}
      {dialog?.kind === 'remove' && current(dialog.productId) && <RemoveStockDialog product={current(dialog.productId)!} onClose={() => setDialog(null)} onSave={(qty, reason) => removeStock(dialog.productId, qty, reason)} />}
      {dialog?.kind === 'history' && <PurchaseHistory products={products} onClose={() => setDialog(null)} onOpenProduct={(product) => setDialog({ kind: 'product', product })} />}
    </section>
  )
}
