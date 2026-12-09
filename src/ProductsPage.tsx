import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, ImagePlus, LoaderCircle, Package, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { imageToDataUrl } from './imageData'
import { useProducts, type ProductInput, type StockProduct } from './products'
import { BottomNavigation, ProductImage, ScreenHeader, SkeletonLine } from './ui/components'
import { useDialogAccessibility } from './ui/hooks'

function formatAmount(value: number, language: string) {
  return new Intl.NumberFormat(language === 'th' ? 'th-TH' : 'en-US', { maximumFractionDigits: 2 }).format(value)
}

type ProductDraft = { name: string; image: string; price: string; costRMB: string; stock: string; note: string }

function draftFrom(product?: StockProduct): ProductDraft {
  return product
    ? { name: product.name, image: product.image, price: String(product.price), costRMB: product.costRMB == null ? '' : String(product.costRMB), stock: String(product.stock), note: product.note }
    : { name: '', image: '', price: '', costRMB: '', stock: '0', note: '' }
}

function ProductDialog({ product, onClose, onSave, onDelete }: {
  product?: StockProduct
  onClose: () => void
  onSave: (input: ProductInput) => Promise<unknown>
  onDelete?: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => draftFrom(product))
  const initial = useRef(JSON.stringify(draft))
  const dialogRef = useRef<HTMLElement | null>(null)
  const [saving, setSaving] = useState(false)
  const [preparingImage, setPreparingImage] = useState(false)
  const [error, setError] = useState('')
  const update = (key: keyof ProductDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }))

  const requestClose = () => {
    if (saving) return
    if (JSON.stringify(draft) !== initial.current && !window.confirm(t('stock.discardUnsaved'))) return
    onClose()
  }
  useDialogAccessibility(dialogRef, requestClose)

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
    setSaving(true)
    setError('')
    try {
      await onSave({
        id: product?.id,
        name: draft.name.trim(),
        image: draft.image,
        price: Number(draft.price) || 0,
        costRMB: draft.costRMB.trim() === '' ? null : Number(draft.costRMB) || 0,
        stock: Math.max(0, Math.round(Number(draft.stock) || 0)),
        note: draft.note.trim(),
      })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('stock.saveError'))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!onDelete || !window.confirm(t('stock.confirmDelete', { name: product?.name ?? '' }))) return
    setSaving(true)
    try { await onDelete(); onClose() } catch { setError(t('stock.deleteError')) } finally { setSaving(false) }
  }

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <section className="create-order-modal stock-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="stock-dialog-heading">
        <header className="modal-header">
          <div><p>{t('stock.title')}</p><h2 id="stock-dialog-heading">{product ? t('stock.edit') : t('stock.add')}</h2></div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={requestClose} aria-label={t('stock.close')}><X size={20} /></button>
        </header>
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
          <div className="form-grid two-columns">
            <label><span className="field-label">{t('stock.price')} <span className="required-star">*</span></span><input inputMode="decimal" value={draft.price} onChange={(event) => update('price', event.target.value.replace(/[^\d.]/g, ''))} required /></label>
            <label><span className="field-label">{t('stock.quantity')} <span className="required-star">*</span></span><input inputMode="numeric" value={draft.stock} onChange={(event) => update('stock', event.target.value.replace(/\D/g, ''))} required /></label>
          </div>
          <label><span className="field-label">{t('stock.cost')}</span><input inputMode="decimal" value={draft.costRMB} onChange={(event) => update('costRMB', event.target.value.replace(/[^\d.]/g, ''))} /></label>
          <label><span className="field-label">{t('stock.note')}</span><textarea value={draft.note} onChange={(event) => update('note', event.target.value)} rows={2} maxLength={500} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <footer className="modal-actions stock-actions">
            {product && onDelete && <button type="button" className="btn btn-ghost stock-delete" onClick={() => void remove()} disabled={saving}><Trash2 size={16} />{t('stock.delete')}</button>}
            <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={saving}>{t('createOrder.cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={saving || preparingImage}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{t('stock.save')}</button>
          </footer>
        </form>
      </section>
    </div>
  )
}

export function ProductsPage() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const { products, loading, error, reload, save, remove } = useProducts()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all')
  const [editing, setEditing] = useState<StockProduct | 'new' | null>(null)

  const visible = useMemo(() => {
    const key = query.trim().toLocaleLowerCase()
    return products
      .filter((product) => (filter === 'all' || (filter === 'in' ? product.stock > 0 : product.stock <= 0)) && (!key || `${product.name} ${product.note}`.toLocaleLowerCase().includes(key)))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'))
  }, [products, query, filter])
  const totalUnits = products.reduce((sum, product) => sum + product.stock, 0)
  const outCount = products.filter((product) => product.stock <= 0).length

  return (
    <section className="app-screen stock-screen" aria-label={t('stock.title')}>
      <ScreenHeader />
      <div className="screen-surface has-dock">
        <div className="surface-scroll">
          <div className="sheet-context-heading display">{t('stock.title')}</div>
          <div className="stat-strip">
            <div className="stat-tile accent"><span>{t('stock.products')}</span><strong>{products.length}</strong></div>
            <div className="stat-tile"><span>{t('stock.units')}</span><strong>{formatAmount(totalUnits, language)}</strong></div>
            <div className={`stat-tile${outCount ? ' bad' : ''}`}><span>{t('stock.outOfStock')}</span><strong>{outCount}</strong></div>
          </div>
          <label className="search-field stock-search">
            <Search size={18} />
            <span className="sr-only">{t('stock.search')}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('stock.search')} />
          </label>
          <div className="pill-row stock-filter-row" role="group" aria-label={t('stock.filter')}>
            {(['all', 'in', 'out'] as const).map((key) => <button type="button" key={key} className="pill" aria-pressed={filter === key} onClick={() => setFilter(key)}>{t(`stock.filters.${key}`)}</button>)}
          </div>

          {error && <div className="sheet-error" role="alert">{t('stock.loadError')} <button type="button" onClick={() => void reload()}>{t('sheet.retry')}</button></div>}
          {loading && <div className="stock-grid" aria-busy="true">{Array.from({ length: 6 }, (_, index) => <SkeletonLine key={index} className="h-56 w-full rounded-3xl" />)}</div>}
          {!loading && !error && products.length === 0 && <div className="chat-empty"><Package size={34} /><p>{t('stock.empty')}</p></div>}
          {!loading && products.length > 0 && visible.length === 0 && <p className="sheet-message">{t('stock.noMatch')}</p>}

          <ul className="stock-grid">
            {visible.map((product) => (
              <li key={product.id}>
                <button type="button" className="stock-card" onClick={() => setEditing(product)} aria-label={`${t('stock.edit')} ${product.name}`}>
                  <span className="stock-card-photo"><ProductImage src={product.image} alt="" /></span>
                  <span className={`stock-count${product.stock <= 0 ? ' empty' : product.stock <= 2 ? ' low' : ''}`}>{product.stock <= 0 ? t('stock.soldOut') : t('stock.inStock', { count: product.stock })}</span>
                  <strong className="stock-card-name">{product.name}</strong>
                  <span className="stock-card-price">{formatAmount(product.price, language)} THB{product.costRMB != null && <small> · ¥{formatAmount(product.costRMB, language)}</small>}</span>
                  <Pencil size={14} className="stock-card-edit" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="action-dock"><button type="button" className="cta cta-icon-only" aria-label={t('stock.add')} title={t('stock.add')} onClick={() => setEditing('new')}><Plus size={24} aria-hidden="true" /></button></div>
      </div>
      <BottomNavigation />
      {editing && <ProductDialog
        product={editing === 'new' ? undefined : editing}
        onClose={() => setEditing(null)}
        onSave={save}
        onDelete={editing === 'new' ? undefined : () => remove(editing.id)}
      />}
    </section>
  )
}
