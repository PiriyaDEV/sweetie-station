import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import {
  AlertTriangle, Box, Check, CheckCircle2, ChevronRight, Clock3, Copy, ExternalLink, ImagePlus, KeyRound, Link2, LoaderCircle, Minus,
  MessageCircle, PackageCheck, Pencil, Plug, Plus, QrCode, RefreshCw, Search, Send, Shield, ShoppingBag, Trash2, Truck, Unplug, Users, X,
} from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { BottomNavigation, ScreenHeader } from './ui/components'
import { readThaiSlip, THAI_BANKS, type SlipReading } from './slipReader'

/* ------------------------------------------------------------------ types */

type Category = { id: string; name: string; slug: string; description?: string; parentId?: string | null; displayOrder?: number; isActive?: boolean }
type Product = { id: string; sku: string; name: string; description: string; categoryId?: string | null; categoryName?: string; price: number; stockQuantity: number | null; imageUrl: string; attributes?: { key: string; value: string }[]; isActive?: boolean }
type Catalog = { categories: Category[]; products: Product[] }
type StoreOrder = {
  id: string; orderCode: string; customerName: string; customerPhone: string; customerEmail: string; shippingAddress: string
  subtotal: number; shippingFee: number; total: number; orderStatus: string; paymentStatus: string; shippingProvider: string
  trackingNumber: string; slipOcrText: string; slipOcrConfidence: number | null; slipReviewNote: string; createdAt: number
  slipTransRef: string; slipSendingBank: string; slipAmount: number | null; reviewedBy: string | null; reviewedAt: number | null
  lines: { sku: string; name: string; quantity: number; unitPrice: number; lineTotal: number }[]
}
type PublicOrder = {
  orderCode: string; orderStatus: string; paymentStatus: string; createdAt: number; updatedAt: number; itemCount: number
  shippingProvider: string; trackingNumber: string; trackingUrl: string; trackingNote: string
  trackingEvents: { status: string; location: string; eventAt: number }[]
}
type SocialConversation = { id: string; channel: string; customerName: string; avatarUrl: string; lastMessage: string; state: string; lastMessageAt: number; unreadCount: number }
type SocialMessage = { id: string; direction: string; body: string; deliveryState: string; createdAt: number }
type SocialChannel = { channel: string; label: string; accountName: string; connectionState: string; lastError: string }
type SocialPost = { id: string; caption: string; mediaUrl: string; kind: string; createdAt: number; targets: { channel: string; state: string; error: string }[] }
type ConnectionField = { key: string; label: string; secret: boolean; optional: boolean; hasValue: boolean; preview: string }
type Connection = SocialChannel & { connectedAt: number | null; source: string; fields: ConnectionField[] }
type AdminUser = { id: string; email: string; displayName: string; role: string; isActive: boolean; mustChangePassword: boolean }
type AuditLog = { id: string; actorLabel: string; action: string; entityType: string; entityId: string; beforeData: Record<string, unknown> | null; afterData: Record<string, unknown> | null; createdAt: number }

/* ---------------------------------------------------------------- helpers */

const thb = (amount: number) => new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB', maximumFractionDigits: 2 }).format(Number(amount || 0))
const dateTime = (value: number) => new Date(Number(value) || Date.now()).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
const errorText = (error: unknown) => error instanceof Error ? error.message : 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง'

async function api<T>(url: string, body?: object): Promise<T> {
  const response = await fetch(url, body
    ? { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { credentials: 'include', cache: 'no-store' })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `คำขอไม่สำเร็จ (${response.status})`)
  return data as T
}

function readFileAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'))
    reader.readAsDataURL(file)
  })
}

function useObjectUrl(file: Blob | null) {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : ''), [file])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_review: 'รอตรวจสลิป', confirmed: 'ยืนยันคำสั่งซื้อแล้ว', preparing: 'กำลังแพ็กสินค้า', shipped: 'จัดส่งแล้ว',
  delivered: 'ได้รับสินค้าแล้ว', rejected: 'สลิปไม่ผ่านการตรวจ', cancelled: 'ยกเลิกแล้ว', unpaid: 'ยังไม่ชำระ', deposit: 'ชำระมัดจำแล้ว',
  ordered_from_supplier: 'สั่งสินค้าจากร้านค้าแล้ว', inbound_to_thailand: 'สินค้ากำลังเดินทางเข้าไทย',
}
const statusTh = (status: string) => ORDER_STATUS_LABELS[status] || status

type SessionUser = { id: string; role: string }
let cachedUser: Promise<SessionUser> | null = null
function useAdminUser() {
  const [user, setUser] = useState<SessionUser>({ id: '', role: '' })
  useEffect(() => {
    cachedUser ??= fetch('/api/auth', { credentials: 'include', cache: 'no-store' }).then((response) => response.json())
      .then((data) => ({ id: String(data?.user?.id || ''), role: String(data?.user?.role || '') })).catch(() => ({ id: '', role: '' }))
    void cachedUser.then(setUser)
  }, [])
  return user
}
function useAdminRole() {
  return useAdminUser().role
}
const isManager = (role: string) => role === 'owner' || role === 'admin'

/* ------------------------------------------------------------ admin shell */

const ADMIN_TOOLS = [
  { path: '/admin/store-orders', label: 'ออเดอร์ร้าน', icon: <PackageCheck size={16} />, managerOnly: false },
  { path: '/admin/catalog', label: 'สินค้า', icon: <Box size={16} />, managerOnly: false },
  { path: '/admin/social', label: 'แชท & โพสต์', icon: <MessageCircle size={16} />, managerOnly: false },
  { path: '/admin/connections', label: 'การเชื่อมต่อ', icon: <Plug size={16} />, managerOnly: true },
  { path: '/admin/team', label: 'ทีมงาน', icon: <Users size={16} />, managerOnly: true },
  { path: '/admin/audit', label: 'ประวัติการแก้ไข', icon: <Shield size={16} />, managerOnly: true },
]


/** Shop tools list shown on the admin Settings page. */
export function StoreToolsSettingsGroup() {
  const navigate = useNavigate()
  const { id, role } = useAdminUser()
  return (
    <section className="settings-group">
      <h2 className="display">ร้านค้าออนไลน์</h2>
      {id === 'legacy' && <Notice tone="info">ตอนนี้ใช้บัญชีชั่วคราวจากไฟล์ .env — ออกจากระบบ แล้วกด “ลงทะเบียนเจ้าของร้านครั้งแรก” เพื่อสร้างบัญชีเจ้าของร้าน (ประวัติการแก้ไขจะบันทึกชื่อคุณ และเพิ่มทีมงานได้)</Notice>}
      <p>หน้าร้าน <a href="/shop" target="_blank" rel="noreferrer">/shop</a> · เช็กสถานะ <a href="/track" target="_blank" rel="noreferrer">/track</a></p>
      {ADMIN_TOOLS.filter((tool) => !tool.managerOnly || !role || isManager(role)).map((tool) => (
        <button key={tool.path} type="button" className="info-bar" onClick={() => navigate(tool.path)}>
          {tool.icon}<span className="info-bar-text"><strong>{tool.label}</strong></span><ChevronRight size={18} className="info-bar-end" />
        </button>
      ))}
    </section>
  )
}

function AdminToolScreen({ title, kicker, description, actions, children }: { title: string; kicker: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const role = useAdminRole()
  return (
    <section className="app-screen admin-tool-screen" aria-label={title}>
      <ScreenHeader onBack={() => navigate('/admin/settings')} backLabel="กลับไปหน้าตั้งค่า" subtitle={title} />
      <div className="screen-surface">
        <div className="surface-scroll admin-tool-scroll">
          <nav className="admin-tool-tabs" aria-label="เครื่องมือร้านค้า">
            {ADMIN_TOOLS.filter((tool) => !tool.managerOnly || !role || isManager(role)).map((tool) => (
              <button key={tool.path} type="button" className={location.pathname === tool.path ? 'active' : ''} aria-current={location.pathname === tool.path ? 'page' : undefined} onClick={() => navigate(tool.path)}>{tool.icon}{tool.label}</button>
            ))}
          </nav>
          <header className="admin-tool-heading">
            <div><p className="shop-eyebrow">{kicker}</p><h1 className="display">{title}</h1>{description && <p>{description}</p>}</div>
            {actions && <div className="admin-tool-actions">{actions}</div>}
          </header>
          {children}
        </div>
      </div>
      <BottomNavigation />
    </section>
  )
}

function Notice({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info'; children: ReactNode }) {
  return <p className={`shop-notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{tone === 'error' ? <AlertTriangle size={16} /> : tone === 'success' ? <CheckCircle2 size={16} /> : <Clock3 size={16} />}<span>{children}</span></p>
}

function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="shop-empty">{icon}<h3>{title}</h3>{children && <p>{children}</p>}</div>
}

/* ---------------------------------------------------------- storefront */

const CART_KEY = 'sweetie-shop-cart-v1'
type PaymentInfo = { promptPayId: string; accountName: string; bankLabel: string }

function loadCart(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(CART_KEY) || '{}') as Record<string, number> } catch { return {} }
}

function ShopHeader() {
  return (
    <header className="shop-header">
      <a className="shop-brand" href="/shop"><strong className="display">Sweetie Station</strong><span>ร้านของน่ารัก ส่งทั่วไทย</span></a>
      <nav><a href="/track"><Truck size={16} /> เช็กสถานะออเดอร์</a></nav>
    </header>
  )
}

function PromptPayQr({ promptPayId, amount }: { promptPayId: string; amount: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let cancelled = false
    void Promise.all([import('promptparse/generate'), import('qrcode')]).then(async ([generate, qrcode]) => {
      const target = promptPayId.replace(/\D/g, '')
      const payload = generate.anyId({ type: target.length === 13 ? 'NATID' : target.length === 15 ? 'EWALLETID' : 'MSISDN', target, amount: Math.round(amount * 100) / 100 })
      const url = await qrcode.toDataURL(payload, { margin: 1, width: 320, color: { dark: '#1f3f73', light: '#ffffff' } })
      if (!cancelled) setSrc(url)
    }).catch(() => setSrc(''))
    return () => { cancelled = true }
  }, [promptPayId, amount])
  if (!src) return null
  return <img className="shop-promptpay-qr" src={src} alt={`QR PromptPay สำหรับชำระ ${thb(amount)}`} />
}

export function StorefrontPage() {
  const [catalog, setCatalog] = useState<Catalog>({ categories: [], products: [] })
  const [payment, setPayment] = useState<PaymentInfo>({ promptPayId: '', accountName: '', bankLabel: '' })
  const [shippingFee, setShippingFee] = useState(0)
  const [loading, setLoading] = useState(true)
  const [categoryId, setCategoryId] = useState('all')
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<Record<string, number>>(loadCart)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '' })
  const [slipFile, setSlipFile] = useState<File | null>(null)
  const [slipData, setSlipData] = useState('')
  const [slip, setSlip] = useState<SlipReading | null>(null)
  const [slipProgress, setSlipProgress] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState<{ code: string; amountMatches: boolean | null } | null>(null)
  const slipPreview = useObjectUrl(slipFile)

  useEffect(() => {
    api<Catalog & { payment: PaymentInfo; shippingFee: number }>('/api/store')
      .then((data) => { setCatalog({ categories: data.categories, products: data.products }); setPayment(data.payment); setShippingFee(data.shippingFee || 0) })
      .catch((reason) => setError(errorText(reason)))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)) } catch { /* private mode */ } }, [cart])

  const topCategories = catalog.categories.filter((category) => !category.parentId)
  const childIds = useCallback((id: string) => [id, ...catalog.categories.filter((category) => category.parentId === id).map((category) => category.id)], [catalog.categories])
  const products = useMemo(() => {
    const ids = categoryId === 'all' ? null : childIds(categoryId)
    const text = query.trim().toLocaleLowerCase()
    return catalog.products.filter((product) => (!ids || ids.includes(product.categoryId || '')) && (!text || `${product.name} ${product.sku} ${product.description}`.toLocaleLowerCase().includes(text)))
  }, [catalog.products, categoryId, childIds, query])
  const cartLines = useMemo(() => Object.entries(cart)
    .map(([productId, quantity]) => ({ product: catalog.products.find((entry) => entry.id === productId), quantity }))
    .filter((line): line is { product: Product; quantity: number } => Boolean(line.product) && line.quantity > 0), [cart, catalog.products])
  const subtotal = cartLines.reduce((sum, line) => sum + line.product.price * line.quantity, 0)
  const total = subtotal + shippingFee
  const itemCount = cartLines.reduce((sum, line) => sum + line.quantity, 0)

  const setQuantity = (product: Product, quantity: number) => {
    const limit = product.stockQuantity == null ? 99 : Math.min(99, product.stockQuantity)
    setCart((current) => {
      const next = { ...current }
      if (quantity <= 0) delete next[product.id]
      else next[product.id] = Math.min(limit, quantity)
      return next
    })
  }

  const chooseSlip = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setError(''); setSlip(null); setSlipData(''); setSlipFile(null)
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('กรุณาใช้ไฟล์สลิป PNG, JPG หรือ WebP ขนาดไม่เกิน 5 MB'); event.target.value = ''; return
    }
    setSlipFile(file)
    setSlipData(await readFileAsDataUrl(file))
    try {
      setSlip(await readThaiSlip(file, total, setSlipProgress))
    } finally {
      setSlipProgress('')
    }
  }

  const submitOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError('')
    if (!slipData) { setError('กรุณาแนบสลิปการโอนเงินก่อนส่งคำสั่งซื้อ'); return }
    if (slipProgress) { setError('กำลังอ่านสลิป กรุณารอสักครู่'); return }
    setSubmitting(true)
    try {
      const result = await api<{ orderCode: string; amountMatches: boolean | null }>('/api/store', {
        customerName: form.name, customerPhone: form.phone, customerEmail: form.email, shippingAddress: form.address,
        lines: cartLines.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        slipDataUrl: slipData, slipOcrText: slip?.ocrText ?? '', slipOcrConfidence: slip?.ocrConfidence ?? null,
        slipTransRef: slip?.transRef ?? '', slipSendingBank: slip?.sendingBank ?? '', slipAmount: slip?.amount ?? null,
      })
      setSuccess({ code: result.orderCode, amountMatches: result.amountMatches })
      setCart({}); setCheckoutOpen(false); setSlipFile(null); setSlipData(''); setSlip(null)
    } catch (reason) { setError(errorText(reason)) } finally { setSubmitting(false) }
  }

  if (success) {
    return (
      <main className="shop-page">
        <ShopHeader />
        <section className="shop-card shop-success">
          <span className="shop-icon"><Check /></span>
          <p className="shop-eyebrow">รับคำสั่งซื้อแล้ว</p>
          <h1 className="display">ขอบคุณที่สั่งซื้อ 💗</h1>
          <p>แอดมินจะตรวจสลิปและยืนยันคำสั่งซื้อให้เร็วที่สุด</p>
          <div className="shop-order-code"><span>เลขออเดอร์ของคุณ</span><strong>{success.code}</strong><button type="button" onClick={() => void navigator.clipboard?.writeText(success.code)}><Copy size={15} /> คัดลอก</button></div>
          {success.amountMatches === false && <Notice tone="info">ยอดเงินที่อ่านได้จากสลิปไม่ตรงกับยอดออเดอร์ แอดมินจะตรวจสอบและติดต่อกลับ</Notice>}
          <p className="shop-muted">เก็บเลขนี้ไว้ใช้เช็กสถานะและเลขพัสดุ</p>
          <a className="shop-primary" href={`/track?order=${encodeURIComponent(success.code)}`}><Truck size={18} /> ติดตามออเดอร์</a>
          <button type="button" className="shop-quiet" onClick={() => setSuccess(null)}>กลับไปเลือกสินค้าต่อ</button>
        </section>
      </main>
    )
  }

  return (
    <main className="shop-page">
      <ShopHeader />
      <section className="shop-hero">
        <div>
          <p className="shop-eyebrow">SWEETIE STATION · ONLINE STORE</p>
          <h1 className="display">ของที่ชอบ<br />ส่งตรงถึงคุณ ♡</h1>
          <p>เลือกสินค้า ใส่ตะกร้า โอนเงินผ่าน PromptPay แล้วแนบสลิปได้เลย</p>
        </div>
      </section>

      <section className="shop-catalog" aria-label="สินค้า">
        <div className="shop-toolbar">
          <label className="shop-search"><Search size={17} /><input type="search" placeholder="ค้นหาสินค้า…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="ค้นหาสินค้า" /></label>
          <div className="shop-chips" role="tablist" aria-label="หมวดหมู่">
            <button type="button" role="tab" aria-selected={categoryId === 'all'} className={categoryId === 'all' ? 'active' : ''} onClick={() => setCategoryId('all')}>ทั้งหมด</button>
            {topCategories.map((category) => <button type="button" role="tab" key={category.id} aria-selected={categoryId === category.id} className={categoryId === category.id ? 'active' : ''} onClick={() => setCategoryId(category.id)}>{category.name}</button>)}
          </div>
        </div>
        {error && !checkoutOpen && <Notice>{error}</Notice>}
        {loading ? <div className="shop-grid">{Array.from({ length: 6 }, (_, index) => <div key={index} className="shop-product skeleton-card" />)}</div>
          : products.length ? <div className="shop-grid">{products.map((product) => {
            const inCart = cart[product.id] || 0
            const soldOut = product.stockQuantity != null && product.stockQuantity <= 0
            return (
              <article className="shop-product" key={product.id}>
                <div className="shop-product-image">{product.imageUrl ? <img src={product.imageUrl} alt={product.name} loading="lazy" /> : <ShoppingBag size={30} aria-hidden="true" />}</div>
                <div className="shop-product-body">
                  <small>{product.categoryName || 'สินค้า'}</small>
                  <h3>{product.name}</h3>
                  {product.description && <p>{product.description}</p>}
                  {product.stockQuantity != null && product.stockQuantity <= 5 && product.stockQuantity > 0 && <span className="shop-stock-low">เหลือ {product.stockQuantity} ชิ้น</span>}
                  <div className="shop-product-footer">
                    <strong>{thb(product.price)}</strong>
                    {inCart ? <Stepper value={inCart} onChange={(value) => setQuantity(product, value)} label={product.name} />
                      : <button type="button" className="shop-add" disabled={soldOut} onClick={() => setQuantity(product, 1)} aria-label={`เพิ่ม ${product.name} ลงตะกร้า`}><Plus size={17} /> {soldOut ? 'หมด' : 'ใส่ตะกร้า'}</button>}
                  </div>
                </div>
              </article>
            )
          })}</div>
          : <EmptyState icon={<ShoppingBag />} title={query ? 'ไม่พบสินค้าที่ค้นหา' : 'ยังไม่มีสินค้าในหมวดนี้'}>ลองเปลี่ยนหมวดหรือคำค้นหา</EmptyState>}
      </section>

      <footer className="shop-footer"><span>Sweetie Station · Made with love</span><a href="/admin">สำหรับแอดมิน</a></footer>

      {itemCount > 0 && !checkoutOpen && <button type="button" className="shop-cart-bar" onClick={() => { setError(''); setCheckoutOpen(true) }}><ShoppingBag size={18} /><span>ตะกร้า {itemCount} ชิ้น</span><strong>{thb(subtotal)}</strong><ChevronRight size={18} /></button>}

      {checkoutOpen && (
        <div className="shop-modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget && !submitting) setCheckoutOpen(false) }}>
          <section className="shop-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
            <header><div><p className="shop-eyebrow">CHECKOUT</p><h2 id="checkout-title" className="display">สั่งซื้อและชำระเงิน</h2></div><button type="button" className="shop-icon-button" onClick={() => setCheckoutOpen(false)} aria-label="ปิด"><X /></button></header>
            <form className="shop-form" onSubmit={submitOrder}>
              <fieldset><legend><span>1</span> รายการสินค้า</legend>
                <div className="shop-checkout-lines">
                  {cartLines.map(({ product, quantity }) => <div key={product.id}><span>{product.name}</span><Stepper value={quantity} onChange={(value) => setQuantity(product, value)} label={product.name} /><strong>{thb(product.price * quantity)}</strong></div>)}
                  {shippingFee > 0 && <div className="muted"><span>ค่าจัดส่ง</span><span /><strong>{thb(shippingFee)}</strong></div>}
                  <div className="total"><span>ยอดชำระ</span><span /><strong>{thb(total)}</strong></div>
                </div>
              </fieldset>
              <fieldset><legend><span>2</span> ที่อยู่จัดส่ง</legend>
                <label>ชื่อผู้รับ<input required maxLength={120} autoComplete="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
                <div className="shop-form-row">
                  <label>เบอร์โทร<input required type="tel" inputMode="tel" pattern="[0-9+\-\s()]{9,20}" maxLength={20} autoComplete="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
                  <label>อีเมล (ไม่บังคับ)<input type="email" maxLength={180} autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
                </div>
                <label>ที่อยู่ (บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)<textarea required maxLength={1500} rows={3} autoComplete="street-address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
              </fieldset>
              <fieldset><legend><span>3</span> ชำระเงินและแนบสลิป</legend>
                {payment.promptPayId ? (
                  <div className="shop-pay-box">
                    <PromptPayQr promptPayId={payment.promptPayId} amount={total} />
                    <div><strong>สแกนจ่ายด้วย PromptPay</strong><span>{payment.accountName}{payment.bankLabel && ` · ${payment.bankLabel}`}</span><span className="shop-pay-amount">{thb(total)}</span><small>QR ใส่ยอดเงินให้แล้ว โอนเสร็จแล้วแนบสลิปด้านล่าง</small></div>
                  </div>
                ) : <Notice tone="info">โอนเงินตามช่องทางที่ร้านแจ้งไว้ จำนวน {thb(total)} แล้วแนบสลิปด้านล่าง</Notice>}
                <label className="shop-slip-upload"><ImagePlus size={20} /><span><strong>{slipFile ? 'เปลี่ยนสลิป' : 'แนบสลิปการโอนเงิน'}</strong><small>PNG/JPG/WebP · ไม่เกิน 5 MB</small></span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void chooseSlip(event)} /></label>
                {slipFile && (
                  <div className="shop-slip-result">
                    <img src={slipPreview} alt="ตัวอย่างสลิป" />
                    <div>
                      {slipProgress ? <p className="shop-muted"><LoaderCircle size={15} className="spin" /> {slipProgress}</p> : slip && <>
                        <SlipFact ok={slip.qrFound} label="QR บนสลิป">{slip.qrFound ? `${slip.bankName} · อ้างอิง ${slip.transRef}` : 'ไม่พบ QR — แอดมินจะตรวจด้วยตนเอง'}</SlipFact>
                        <SlipFact ok={slip.amount != null && Math.abs(slip.amount - total) < 0.01} label="ยอดเงินบนสลิป">{slip.amount != null ? `${thb(slip.amount)}${Math.abs(slip.amount - total) < 0.01 ? ' ตรงกับยอดชำระ' : ` (ยอดชำระ ${thb(total)})`}` : 'อ่านยอดเงินไม่ได้'}</SlipFact>
                      </>}
                    </div>
                  </div>
                )}
              </fieldset>
              {error && <Notice>{error}</Notice>}
              <p className="shop-muted small">ระบบอ่านสลิปช่วยตรวจเบื้องต้นเท่านั้น คำสั่งซื้อจะยืนยันหลังแอดมินตรวจสอบยอดเงินเข้าบัญชีแล้ว</p>
              <button className="shop-primary wide" disabled={submitting || Boolean(slipProgress)}>{submitting ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}{submitting ? 'กำลังส่งคำสั่งซื้อ…' : `ส่งคำสั่งซื้อ ${thb(total)}`}</button>
            </form>
          </section>
        </div>
      )}
    </main>
  )
}

function SlipFact({ ok, label, children }: { ok: boolean; label: string; children: ReactNode }) {
  return <p className={`shop-slip-fact ${ok ? 'ok' : 'warn'}`}>{ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}<span><small>{label}</small>{children}</span></p>
}

function Stepper({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  return (
    <span className="shop-stepper">
      <button type="button" onClick={() => onChange(value - 1)} aria-label={`ลด ${label}`}>{value === 1 ? <Trash2 size={14} /> : <Minus size={14} />}</button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={`เพิ่ม ${label}`}><Plus size={14} /></button>
    </span>
  )
}

/* ------------------------------------------------------------- tracking */

const STORE_STEPS = ['pending_review', 'confirmed', 'preparing', 'shipped', 'delivered']
const ADMIN_STEPS = ['confirmed', 'ordered_from_supplier', 'inbound_to_thailand', 'shipped']

export function OrderTrackingPage() {
  const [params, setParams] = useSearchParams()
  const [code, setCode] = useState(params.get('order') || '')
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const check = useCallback(async (value: string) => {
    if (!value.trim()) return
    setLoading(true); setError(''); setOrder(null)
    try {
      const data = await api<{ order: PublicOrder }>(`/api/store?order=${encodeURIComponent(value.trim())}`)
      setOrder(data.order)
      setParams({ order: data.order.orderCode }, { replace: true })
    } catch (reason) { setError(errorText(reason)) } finally { setLoading(false) }
  }, [setParams])
  const initial = useRef(params.get('order'))
  useEffect(() => { if (initial.current) void check(initial.current) }, [check])

  const steps = order ? (STORE_STEPS.includes(order.orderStatus) || order.orderStatus === 'pending_review' ? STORE_STEPS : ADMIN_STEPS) : []
  const terminal = order && ['rejected', 'cancelled'].includes(order.orderStatus)
  const currentIndex = order ? steps.indexOf(order.orderStatus) : -1

  return (
    <main className="shop-page">
      <ShopHeader />
      <section className="shop-card shop-track">
        <span className="shop-icon"><Truck /></span>
        <p className="shop-eyebrow">ORDER TRACKING</p>
        <h1 className="display">เช็กสถานะคำสั่งซื้อ</h1>
        <p className="shop-muted">กรอกเลขออเดอร์ที่ได้รับหลังสั่งซื้อ เช่น SS-7K3M-9QX2</p>
        <form onSubmit={(event) => { event.preventDefault(); void check(code) }} className="shop-track-form">
          <input autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="SS-XXXX-XXXX" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} aria-label="เลขออเดอร์" required />
          <button className="shop-primary" disabled={loading}>{loading ? <LoaderCircle className="spin" size={18} /> : <Search size={18} />} ตรวจสอบ</button>
        </form>
        {error && <Notice>{error}</Notice>}
        {order && (
          <section className="shop-track-result" aria-live="polite">
            <div className="shop-order-code"><span>เลขออเดอร์</span><strong>{order.orderCode}</strong><small>สั่งเมื่อ {dateTime(order.createdAt)} · {order.itemCount} ชิ้น</small></div>
            {terminal ? <Notice>{statusTh(order.orderStatus)} — หากมีข้อสงสัยกรุณาติดต่อร้าน</Notice> : (
              <ol className="shop-steps">
                {steps.map((step, index) => <li key={step} className={index < currentIndex ? 'done' : index === currentIndex ? 'current' : ''}><i>{index < currentIndex ? <Check size={13} /> : index + 1}</i><span>{statusTh(step)}</span></li>)}
              </ol>
            )}
            <div className="shop-track-facts"><div><small>การชำระเงิน</small><strong>{statusTh(order.paymentStatus)}</strong></div><div><small>อัปเดตล่าสุด</small><strong>{dateTime(order.updatedAt)}</strong></div></div>
            {order.trackingNumber && (
              <div className="shop-parcel">
                <div><small>เลขพัสดุ · {order.shippingProvider || 'ขนส่ง'}</small><strong>{order.trackingNumber}</strong></div>
                <button type="button" className="shop-quiet" onClick={() => void navigator.clipboard?.writeText(order.trackingNumber)}><Copy size={15} /> คัดลอก</button>
                {order.trackingUrl && <a className="shop-secondary" href={order.trackingUrl} target="_blank" rel="noreferrer">ดูที่ไปรษณีย์ไทย <ExternalLink size={14} /></a>}
              </div>
            )}
            {order.trackingEvents.length > 0 && <ol className="shop-events">{order.trackingEvents.map((event, index) => <li key={`${event.eventAt}-${index}`}><i /><div><strong>{event.status}</strong><span>{event.location && `${event.location} · `}{dateTime(event.eventAt)}</span></div></li>)}</ol>}
            {order.trackingNumber && order.trackingNote === 'unavailable' && <p className="shop-muted small">ดึงสถานะจากไปรษณีย์ไทยไม่ได้ชั่วคราว กดปุ่ม “ดูที่ไปรษณีย์ไทย” เพื่อเช็กโดยตรง</p>}
          </section>
        )}
      </section>
    </main>
  )
}

/* ---------------------------------------------------------- store orders */

const ORDER_TABS = [
  { key: 'pending_review', label: 'รอตรวจสลิป' }, { key: 'confirmed', label: 'ยืนยันแล้ว' }, { key: 'preparing', label: 'กำลังแพ็ก' },
  { key: 'shipped', label: 'จัดส่งแล้ว' }, { key: 'delivered', label: 'สำเร็จ' }, { key: 'closed', label: 'ไม่ผ่าน/ยกเลิก' }, { key: 'all', label: 'ทั้งหมด' },
]

export function AdminStoreOrdersPage() {
  const role = useAdminRole()
  const [orders, setOrders] = useState<StoreOrder[]>([])
  const [tab, setTab] = useState('pending_review')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [tracking, setTracking] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setOrders((await api<{ orders: StoreOrder[] }>('/api/store-orders?limit=250')).orders) } catch (reason) { setError(errorText(reason)) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])
  const act = async (id: string, body: { action: string; orderId?: string; decision?: string; status?: string; note?: string; provider?: string; trackingNumber?: string }) => {
    setBusy(id); setError('')
    try {
      await api('/api/store-orders', { orderId: id, ...body })
      await load()
      const nextTab = body.action === 'review' ? (body.decision === 'confirm' ? 'confirmed' : 'closed') : body.action === 'shipping' ? 'shipped' : body.status === 'cancelled' ? 'closed' : body.status
      if (nextTab) setTab(nextTab)
    } catch (reason) { setError(errorText(reason)) } finally { setBusy('') }
  }
  const counts = useMemo(() => orders.reduce<Record<string, number>>((acc, order) => {
    const key = ['rejected', 'cancelled'].includes(order.orderStatus) ? 'closed' : order.orderStatus
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {}), [orders])
  const visible = orders.filter((order) => {
    const inTab = tab === 'all' || (tab === 'closed' ? ['rejected', 'cancelled'].includes(order.orderStatus) : order.orderStatus === tab)
    const text = query.trim().toLocaleLowerCase()
    return inTab && (!text || `${order.orderCode} ${order.customerName} ${order.customerPhone} ${order.trackingNumber}`.toLocaleLowerCase().includes(text))
  })

  return (
    <AdminToolScreen kicker="STORE ORDERS" title="ออเดอร์จากหน้าร้าน" description="ตรวจสลิปกับยอดเงินเข้าบัญชีก่อนกดยืนยันทุกครั้ง" actions={<><a className="shop-secondary" href="/shop" target="_blank" rel="noreferrer"><ExternalLink size={15} /> เปิดหน้าร้าน</a><button type="button" className="shop-secondary" onClick={() => void load()}><RefreshCw size={15} /> รีเฟรช</button></>}>
      <div className="admin-filter-row">
        <div className="shop-chips">{ORDER_TABS.map((item) => <button type="button" key={item.key} className={tab === item.key ? 'active' : ''} onClick={() => setTab(item.key)}>{item.label}{item.key !== 'all' && counts[item.key] ? <b>{counts[item.key]}</b> : null}</button>)}</div>
        <label className="shop-search"><Search size={16} /><input type="search" placeholder="เลขออเดอร์ ชื่อ เบอร์ เลขพัสดุ" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="ค้นหาออเดอร์" /></label>
      </div>
      {error && <Notice>{error}</Notice>}
      {loading ? <p className="shop-muted"><LoaderCircle size={16} className="spin" /> กำลังโหลด…</p> : visible.length ? (
        <div className="admin-order-list">{visible.map((order) => {
          const amountOk = order.slipAmount != null && Math.abs(order.slipAmount - order.total) < 0.01
          return (
            <article key={order.id} className="admin-card admin-order">
              <header>
                <div><span className="shop-code-chip">{order.orderCode}</span><h2>{order.customerName} · {thb(order.total)}</h2><small>{dateTime(order.createdAt)}{order.reviewedBy && ` · ตรวจโดย ${order.reviewedBy}`}</small></div>
                <span className={`admin-state state-${order.orderStatus}`}>{statusTh(order.orderStatus)}</span>
              </header>
              <div className="admin-order-body">
                <div className="admin-order-info">
                  <h3>สินค้า</h3>
                  <ul>{order.lines.map((line, index) => <li key={index}><span>{line.name} <small>{line.sku}</small></span><span>× {line.quantity}</span><strong>{thb(line.lineTotal)}</strong></li>)}</ul>
                  <h3>ผู้รับ</h3>
                  <p><a href={`tel:${order.customerPhone}`}>{order.customerPhone}</a>{order.customerEmail && ` · ${order.customerEmail}`}</p>
                  <p className="admin-address">{order.shippingAddress}</p>
                </div>
                <div className="admin-slip">
                  <a href={`/api/order-slip?id=${encodeURIComponent(order.id)}`} target="_blank" rel="noreferrer" title="เปิดสลิปขนาดเต็ม"><img src={`/api/order-slip?id=${encodeURIComponent(order.id)}`} alt={`สลิปของ ${order.orderCode}`} loading="lazy" /></a>
                  <div>
                    <SlipFact ok={Boolean(order.slipTransRef)} label="QR สลิป">{order.slipTransRef ? `${THAI_BANKS[order.slipSendingBank] ?? order.slipSendingBank} · ${order.slipTransRef}` : 'ไม่พบ QR บนสลิป'}</SlipFact>
                    <SlipFact ok={amountOk} label="ยอดเงิน (OCR)">{order.slipAmount != null ? `${thb(order.slipAmount)} ${amountOk ? '= ยอดออเดอร์' : `≠ ${thb(order.total)}`}` : 'อ่านยอดไม่ได้ — ตรวจจากรูป'}</SlipFact>
                    {order.slipOcrText && <details><summary>ข้อความ OCR{order.slipOcrConfidence != null && ` (${order.slipOcrConfidence.toFixed(0)}%)`}</summary><pre>{order.slipOcrText}</pre></details>}
                    {order.slipReviewNote && <p className="shop-muted small">หมายเหตุ: {order.slipReviewNote}</p>}
                  </div>
                </div>
              </div>
              <footer className="admin-order-actions">
                {order.orderStatus === 'pending_review' && (isManager(role) ? <>
                  <button type="button" className="shop-primary" disabled={busy === order.id} onClick={() => void act(order.id, { action: 'review', orderId: order.id, decision: 'confirm' })}><Check size={16} /> ยืนยันว่าได้รับเงิน</button>
                  <button type="button" className="shop-danger" disabled={busy === order.id} onClick={() => { const note = window.prompt('เหตุผลที่สลิปไม่ผ่าน (ลูกค้าจะไม่เห็นข้อความนี้)'); if (note !== null) void act(order.id, { action: 'review', orderId: order.id, decision: 'reject', note }) }}><X size={16} /> สลิปไม่ผ่าน</button>
                </> : <p className="shop-muted small">รอ owner/admin ยืนยันการชำระเงิน</p>)}
                {order.orderStatus === 'confirmed' && <button type="button" className="shop-secondary" disabled={busy === order.id} onClick={() => void act(order.id, { action: 'status', orderId: order.id, status: 'preparing' })}><Box size={16} /> เริ่มแพ็กสินค้า</button>}
                {['confirmed', 'preparing', 'shipped'].includes(order.orderStatus) && (
                  <div className="admin-tracking-entry">
                    <input placeholder="เลขพัสดุ EMS / ลงทะเบียน เช่น EF123456789TH" value={tracking[order.id] ?? order.trackingNumber ?? ''} onChange={(event) => setTracking((current) => ({ ...current, [order.id]: event.target.value.toUpperCase() }))} aria-label={`เลขพัสดุของ ${order.orderCode}`} />
                    <button type="button" className="shop-secondary" disabled={!(tracking[order.id] ?? '').trim() || busy === order.id} onClick={() => void act(order.id, { action: 'shipping', orderId: order.id, provider: 'Thailand Post', trackingNumber: tracking[order.id] })}><Truck size={16} /> บันทึกเลขพัสดุ</button>
                  </div>
                )}
                {order.orderStatus === 'shipped' && <button type="button" className="shop-secondary" disabled={busy === order.id} onClick={() => void act(order.id, { action: 'status', orderId: order.id, status: 'delivered' })}><PackageCheck size={16} /> ลูกค้าได้รับแล้ว</button>}
                {['pending_review', 'confirmed', 'preparing'].includes(order.orderStatus) && isManager(role) && <button type="button" className="shop-quiet" disabled={busy === order.id} onClick={() => { if (window.confirm(`ยกเลิกออเดอร์ ${order.orderCode}? สต็อกจะถูกคืน`)) void act(order.id, { action: 'status', orderId: order.id, status: 'cancelled' }) }}>ยกเลิกออเดอร์</button>}
                <a className="shop-quiet" href={`/track?order=${encodeURIComponent(order.orderCode)}`} target="_blank" rel="noreferrer">หน้าติดตามของลูกค้า <ExternalLink size={13} /></a>
              </footer>
            </article>
          )
        })}</div>
      ) : <EmptyState icon={<PackageCheck />} title="ไม่มีออเดอร์ในสถานะนี้">ออเดอร์ที่ลูกค้าสั่งจากหน้าร้าน /shop จะแสดงที่นี่</EmptyState>}
    </AdminToolScreen>
  )
}

/* -------------------------------------------------------------- catalog */

const emptyProduct = { id: '', sku: '', name: '', description: '', price: '', stockQuantity: '', imageUrl: '', categoryId: '', isActive: true }

export function AdminCatalogPage() {
  const role = useAdminRole()
  const canEdit = !role || isManager(role)
  const [catalog, setCatalog] = useState<Catalog>({ categories: [], products: [] })
  const [form, setForm] = useState(emptyProduct)
  const [category, setCategory] = useState({ id: '', name: '', parentId: '' })
  const [filter, setFilter] = useState({ query: '', categoryId: '' })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const formRef = useRef<HTMLFormElement | null>(null)
  const load = useCallback(async () => setCatalog(await api<Catalog>('/api/catalog')), [])
  useEffect(() => { void load().catch((reason) => setError(errorText(reason))) }, [load])

  const categoryLabel = (id?: string | null) => {
    const found = catalog.categories.find((entry) => entry.id === id)
    if (!found) return 'ไม่ระบุหมวด'
    const parent = catalog.categories.find((entry) => entry.id === found.parentId)
    return parent ? `${parent.name} › ${found.name}` : found.name
  }
  const orderedCategories = [...catalog.categories].sort((a, b) => categoryLabel(a.id).localeCompare(categoryLabel(b.id), 'th'))
  const visibleProducts = catalog.products.filter((product) => {
    const text = filter.query.trim().toLocaleLowerCase()
    const inCategory = !filter.categoryId || product.categoryId === filter.categoryId || catalog.categories.find((entry) => entry.id === product.categoryId)?.parentId === filter.categoryId
    return inCategory && (!text || `${product.name} ${product.sku}`.toLocaleLowerCase().includes(text))
  })

  const run = async (task: () => Promise<void>, success: string) => {
    setSaving(true); setError(''); setNotice('')
    try { await task(); await load(); setNotice(success); window.setTimeout(() => setNotice(''), 3500) } catch (reason) { setError(errorText(reason)) } finally { setSaving(false) }
  }
  const submitProduct = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await api('/api/catalog', { type: 'product', product: { ...form, id: form.id || undefined, price: Number(form.price), stockQuantity: form.stockQuantity === '' ? null : Number(form.stockQuantity) } })
      setForm(emptyProduct)
    }, form.id ? 'บันทึกการแก้ไขสินค้าแล้ว' : 'เพิ่มสินค้าแล้ว')
  }
  const submitCategory = (event: FormEvent) => {
    event.preventDefault()
    const existing = catalog.categories.find((entry) => entry.id === category.id)
    void run(async () => {
      await api('/api/catalog', { type: 'category', category: { ...existing, id: category.id || undefined, name: category.name, parentId: category.parentId || null, slug: existing?.slug } })
      setCategory({ id: '', name: '', parentId: '' })
    }, 'บันทึกหมวดหมู่แล้ว')
  }
  const editProduct = (product: Product) => {
    setForm({ id: product.id, sku: product.sku, name: product.name, description: product.description, price: String(product.price), stockQuantity: product.stockQuantity == null ? '' : String(product.stockQuantity), imageUrl: product.imageUrl, categoryId: product.categoryId || '', isActive: product.isActive !== false })
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const toggleProduct = (product: Product) => void run(() => api('/api/catalog', { type: 'product', product: { ...product, isActive: product.isActive === false } }).then(() => undefined), product.isActive === false ? 'เปิดขายสินค้าแล้ว' : 'ซ่อนสินค้าแล้ว')
  const uploadImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(true); setError('')
    try { setForm((current) => ({ ...current, imageUrl: '' })); const { url } = await api<{ url: string }>('/api/catalog', { type: 'image', dataUrl: await readFileAsDataUrl(file) }); setForm((current) => ({ ...current, imageUrl: url })) }
    catch (reason) { setError(errorText(reason)) } finally { setUploading(false) }
  }

  return (
    <AdminToolScreen kicker="PRODUCT CATALOG" title="สินค้าและหมวดหมู่" description="จัดสินค้าเป็นหมวดและหมวดย่อย พร้อม SKU ราคา และสต็อก — หน้าร้านแสดงเฉพาะสินค้าที่เปิดขาย">
      {!canEdit && <Notice tone="info">บัญชี Staff ดูรายการสินค้าได้ แต่แก้ไขได้เฉพาะ owner/admin</Notice>}
      <div className="admin-two-col">
        <section className="admin-card">
          <h2>{form.id ? 'แก้ไขสินค้า' : 'เพิ่มสินค้าใหม่'}</h2>
          <form ref={formRef} className="shop-form" onSubmit={submitProduct}>
            <fieldset disabled={!canEdit || saving}>
              <div className="shop-form-row">
                <label>SKU<input required maxLength={80} placeholder="BAG-001" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value.toUpperCase() })} /></label>
                <label>หมวดหมู่<select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}><option value="">ไม่ระบุหมวด</option>{orderedCategories.map((entry) => <option key={entry.id} value={entry.id}>{categoryLabel(entry.id)}</option>)}</select></label>
              </div>
              <label>ชื่อสินค้า<input required maxLength={180} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label>รายละเอียด<textarea rows={2} maxLength={4000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              <div className="shop-form-row">
                <label>ราคา (บาท)<input required type="number" inputMode="decimal" min="0" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
                <label>สต็อก (ว่าง = ไม่จำกัด)<input type="number" inputMode="numeric" min="0" step="1" value={form.stockQuantity} onChange={(event) => setForm({ ...form, stockQuantity: event.target.value })} /></label>
              </div>
              <div className="admin-image-field">
                {form.imageUrl ? <img src={form.imageUrl} alt="" /> : <span className="admin-thumb">{uploading ? <LoaderCircle className="spin" size={18} /> : <ImagePlus size={18} />}</span>}
                <label className="shop-secondary"><ImagePlus size={15} /> {uploading ? 'กำลังอัปโหลด…' : 'อัปโหลดรูป'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void uploadImage(event)} /></label>
                <input type="text" placeholder="หรือวาง URL รูป https://…" value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} aria-label="URL รูปสินค้า" />
              </div>
              <label className="shop-check"><input type="checkbox" checked={form.isActive} onChange={(event) => setForm({ ...form, isActive: event.target.checked })} /> เปิดขายบนหน้าร้าน</label>
              <div className="admin-form-actions">
                <button className="shop-primary" disabled={saving || uploading}>{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} {form.id ? 'บันทึกการแก้ไข' : 'เพิ่มสินค้า'}</button>
                {form.id && <button type="button" className="shop-quiet" onClick={() => setForm(emptyProduct)}>ยกเลิกการแก้ไข</button>}
                {notice && <span className="admin-inline-notice" role="status"><CheckCircle2 size={15} /> {notice}</span>}
                {error && <span className="admin-inline-notice error" role="alert"><AlertTriangle size={15} /> {error}</span>}
              </div>
            </fieldset>
          </form>

          <h2 className="admin-subheading">หมวดหมู่</h2>
          <form className="admin-inline-form" onSubmit={submitCategory}>
            <fieldset disabled={!canEdit || saving}>
              <input required placeholder="ชื่อหมวด เช่น กระเป๋า" value={category.name} onChange={(event) => setCategory({ ...category, name: event.target.value })} aria-label="ชื่อหมวด" />
              <select value={category.parentId} onChange={(event) => setCategory({ ...category, parentId: event.target.value })} aria-label="หมวดหลัก"><option value="">เป็นหมวดหลัก</option>{catalog.categories.filter((entry) => !entry.parentId && entry.id !== category.id).map((entry) => <option key={entry.id} value={entry.id}>ย่อยของ {entry.name}</option>)}</select>
              <button className="shop-primary"><Plus size={16} /> {category.id ? 'บันทึก' : 'เพิ่ม'}</button>
              {category.id && <button type="button" className="shop-quiet" onClick={() => setCategory({ id: '', name: '', parentId: '' })}>ยกเลิก</button>}
            </fieldset>
          </form>
          <ul className="admin-category-tree">
            {catalog.categories.filter((entry) => !entry.parentId).map((parent) => (
              <li key={parent.id}>
                <button type="button" disabled={!canEdit} onClick={() => setCategory({ id: parent.id, name: parent.name, parentId: '' })}><Pencil size={13} /> {parent.name} <small>{catalog.products.filter((product) => product.categoryId === parent.id).length}</small></button>
                <ul>{catalog.categories.filter((entry) => entry.parentId === parent.id).map((child) => <li key={child.id}><button type="button" disabled={!canEdit} onClick={() => setCategory({ id: child.id, name: child.name, parentId: parent.id })}><Pencil size={12} /> {child.name} <small>{catalog.products.filter((product) => product.categoryId === child.id).length}</small></button></li>)}</ul>
              </li>
            ))}
            {!catalog.categories.length && <li className="shop-muted small">ยังไม่มีหมวดหมู่</li>}
          </ul>
        </section>

        <section className="admin-card">
          <div className="admin-card-heading"><h2>สินค้าทั้งหมด <small>{catalog.products.length}</small></h2></div>
          <div className="admin-inline-form">
            <label className="shop-search"><Search size={16} /><input type="search" placeholder="ค้นหาชื่อหรือ SKU" value={filter.query} onChange={(event) => setFilter({ ...filter, query: event.target.value })} aria-label="ค้นหาสินค้า" /></label>
            <select value={filter.categoryId} onChange={(event) => setFilter({ ...filter, categoryId: event.target.value })} aria-label="กรองตามหมวด"><option value="">ทุกหมวด</option>{orderedCategories.map((entry) => <option key={entry.id} value={entry.id}>{categoryLabel(entry.id)}</option>)}</select>
          </div>
          <div className="admin-product-list">
            {visibleProducts.map((product) => (
              <article key={product.id} className={product.isActive === false ? 'inactive' : ''}>
                {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span className="admin-thumb"><Box size={17} /></span>}
                <div><strong>{product.name}</strong><small>{product.sku} · {categoryLabel(product.categoryId)} · {product.stockQuantity == null ? 'ไม่จำกัดสต็อก' : `สต็อก ${product.stockQuantity}`}{product.isActive === false && ' · ซ่อนอยู่'}</small></div>
                <strong>{thb(product.price)}</strong>
                {canEdit && <span className="admin-row-actions"><button type="button" className="shop-icon-button" onClick={() => editProduct(product)} aria-label={`แก้ไข ${product.name}`}><Pencil size={15} /></button><button type="button" className="shop-quiet" onClick={() => toggleProduct(product)}>{product.isActive === false ? 'เปิดขาย' : 'ซ่อน'}</button></span>}
              </article>
            ))}
            {!visibleProducts.length && <EmptyState icon={<Box />} title="ไม่พบสินค้า">เพิ่มสินค้าจากฟอร์ม “เพิ่มสินค้าใหม่”</EmptyState>}
          </div>
        </section>
      </div>
    </AdminToolScreen>
  )
}

/* ----------------------------------------------------------------- team */

const ROLE_LABELS: Record<string, string> = { owner: 'Owner — เจ้าของร้าน', admin: 'Admin — สินค้า ยืนยันสลิป ทีมงาน', staff: 'Staff — ดูออเดอร์ แพ็ก และส่งของ' }

export function AdminTeamPage() {
  const role = useAdminRole()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [form, setForm] = useState({ displayName: '', email: '', role: 'staff' })
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => setUsers((await api<{ users: AdminUser[] }>('/api/admin-users')).users), [])
  useEffect(() => { void load().catch((reason) => setError(errorText(reason))) }, [load])
  const post = async (body: object) => { setError(''); try { const data = await api<{ temporaryPassword?: string }>('/api/admin-users', body); await load(); return data } catch (reason) { setError(errorText(reason)); return null } }
  const create = async (event: FormEvent) => {
    event.preventDefault()
    const data = await post({ action: 'create', ...form })
    if (data?.temporaryPassword) { setSecret({ email: form.email, password: data.temporaryPassword }); setForm({ displayName: '', email: '', role: 'staff' }) }
  }
  const reset = async (member: AdminUser) => {
    if (!window.confirm(`รีเซ็ตรหัสผ่านของ ${member.displayName}?`)) return
    const data = await post({ action: 'reset_password', userId: member.id })
    if (data?.temporaryPassword) setSecret({ email: member.email, password: data.temporaryPassword })
  }
  return (
    <AdminToolScreen kicker="TEAM ACCESS" title="บัญชีทีมงาน" description="ทุกคนมีบัญชีของตัวเอง ทุกการแก้ไขจะบันทึกชื่อผู้ทำไว้ในประวัติ">
      {error && <Notice>{error}</Notice>}
      <div className="admin-two-col">
        <section className="admin-card">
          <h2>เพิ่มสมาชิก</h2>
          <form className="shop-form" onSubmit={(event) => void create(event)}>
            <label>ชื่อที่แสดง<input required maxLength={120} value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /></label>
            <label>อีเมลสำหรับเข้าสู่ระบบ<input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
            <label>สิทธิ์<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}><option value="staff">{ROLE_LABELS.staff}</option>{role === 'owner' && <option value="admin">{ROLE_LABELS.admin}</option>}</select></label>
            <button className="shop-primary"><Plus size={16} /> สร้างบัญชี</button>
          </form>
          {secret && (
            <div className="admin-secret-box">
              <strong><KeyRound size={16} /> รหัสผ่านชั่วคราวของ {secret.email}</strong>
              <code>{secret.password}</code>
              <p>แสดงครั้งเดียว ส่งให้สมาชิกทางช่องทางที่ปลอดภัย ระบบจะบังคับให้ตั้งรหัสใหม่เมื่อเข้าสู่ระบบครั้งแรก</p>
              <div><button type="button" className="shop-secondary" onClick={() => void navigator.clipboard?.writeText(secret.password)}><Copy size={14} /> คัดลอก</button><button type="button" className="shop-quiet" onClick={() => setSecret(null)}>ซ่อน</button></div>
            </div>
          )}
          <h3 className="admin-subheading">สิทธิ์แต่ละระดับ</h3>
          <ul className="admin-role-list">{Object.entries(ROLE_LABELS).map(([key, label]) => <li key={key}><b>{key}</b> {label.split('—')[1]}</li>)}</ul>
        </section>
        <section className="admin-card">
          <h2>สมาชิกทั้งหมด <small>{users.length}</small></h2>
          <div className="admin-team-list">{users.map((member) => (
            <article key={member.id} className={member.isActive ? '' : 'inactive'}>
              <span className="admin-avatar">{member.displayName.slice(0, 1).toUpperCase()}</span>
              <div><strong>{member.displayName}</strong><small>{member.email}{member.mustChangePassword && ' · รอเปลี่ยนรหัสผ่าน'}{!member.isActive && ' · ปิดสิทธิ์'}</small></div>
              {member.role === 'owner' || role !== 'owner'
                ? <span className={`admin-role role-${member.role}`}>{member.role}</span>
                : <select value={member.role} onChange={(event) => void post({ action: 'set_role', userId: member.id, role: event.target.value })} aria-label={`สิทธิ์ของ ${member.displayName}`}><option value="staff">staff</option><option value="admin">admin</option></select>}
              {member.role !== 'owner' && (role === 'owner' || member.role === 'staff') && (
                <span className="admin-row-actions">
                  <button type="button" className="shop-quiet" onClick={() => void reset(member)}><KeyRound size={14} /> รีเซ็ตรหัส</button>
                  {role === 'owner' && <button type="button" className="shop-quiet" onClick={() => void post({ action: 'set_active', userId: member.id, isActive: !member.isActive })}>{member.isActive ? 'ปิดสิทธิ์' : 'เปิดสิทธิ์'}</button>}
                </span>
              )}
            </article>
          ))}</div>
        </section>
      </div>
    </AdminToolScreen>
  )
}

/* ---------------------------------------------------------------- audit */

const ACTION_LABELS: Record<string, string> = {
  create: 'สร้าง', update: 'แก้ไข', login: 'เข้าสู่ระบบ', register_owner: 'ลงทะเบียนเจ้าของร้าน', change_password: 'เปลี่ยนรหัสผ่าน', reset_password: 'รีเซ็ตรหัสผ่าน',
  change_role: 'เปลี่ยนสิทธิ์', activate: 'เปิดสิทธิ์', deactivate: 'ปิดสิทธิ์', confirm_payment: 'ยืนยันการชำระเงิน', reject_payment: 'ปฏิเสธสลิป',
  update_shipping: 'บันทึกเลขพัสดุ', update_status: 'เปลี่ยนสถานะ', customer_checkout: 'ลูกค้าสั่งซื้อ', publish: 'โพสต์โซเชียล', send_message: 'ตอบแชท',
  set_state: 'เปลี่ยนสถานะแชท', update_credentials: 'แก้ไขการเชื่อมต่อ', disconnect: 'ยกเลิกการเชื่อมต่อ', upload_image: 'อัปโหลดรูปสินค้า',
}
const ENTITY_LABELS: Record<string, string> = { order: 'ออเดอร์ (แอดมิน)', store_order: 'ออเดอร์หน้าร้าน', product: 'สินค้า', product_category: 'หมวดสินค้า', product_image: 'รูปสินค้า', admin_user: 'บัญชีทีมงาน', social_post: 'โพสต์', social_conversation: 'แชท', channel_connection: 'การเชื่อมต่อ' }

function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  if (!after) return []
  const skip = new Set(['updated_at', 'updatedAt', 'created_at', 'password_hash'])
  return Object.keys(after).filter((key) => !skip.has(key) && (!before || JSON.stringify(before[key]) !== JSON.stringify(after[key])))
    .map((key) => ({ key, before: before?.[key], after: after[key] }))
}
const show = (value: unknown) => value == null || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)

export function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const load = useCallback(async (before?: number) => {
    setLoading(true); setError('')
    try {
      const params = new URLSearchParams({ limit: '100', ...(type ? { type } : {}), ...(query.trim() ? { q: query.trim() } : {}), ...(before ? { before: String(before) } : {}) })
      const data = await api<{ logs: AuditLog[] }>(`/api/audit?${params}`)
      setLogs((current) => before ? [...current, ...data.logs] : data.logs)
      setHasMore(data.logs.length === 100)
    } catch (reason) { setError(errorText(reason)) } finally { setLoading(false) }
  }, [type, query])
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer) }, [load])
  return (
    <AdminToolScreen kicker="AUDIT LOG" title="ประวัติการแก้ไข" description="ใคร · ทำอะไร · กับรายการไหน · เมื่อไร พร้อมค่าก่อนและหลังแก้ไข">
      <div className="admin-filter-row">
        <select value={type} onChange={(event) => setType(event.target.value)} aria-label="ประเภทรายการ"><option value="">ทุกประเภท</option>{Object.entries(ENTITY_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <label className="shop-search"><Search size={16} /><input type="search" placeholder="ค้นหาชื่อผู้ทำ เลขออเดอร์ หรือการกระทำ" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="ค้นหาประวัติ" /></label>
      </div>
      {error && <Notice>{error}</Notice>}
      <ol className="admin-audit-list">
        {logs.map((log) => {
          const changes = changedFields(log.beforeData, log.afterData)
          const subject = log.afterData ?? log.beforeData ?? {}
          const code = String(subject.orderCode ?? subject.order_code ?? subject.sku ?? subject.email ?? subject.name ?? subject.displayName ?? (log.entityType === 'channel_connection' ? log.entityId : ''))
          return (
            <li key={log.id} className="admin-card">
              <span className="admin-avatar">{log.actorLabel.slice(0, 1).toUpperCase()}</span>
              <div>
                <p><strong>{log.actorLabel}</strong> {ACTION_LABELS[log.action] ?? log.action} <span className="shop-code-chip subtle">{ENTITY_LABELS[log.entityType] ?? log.entityType}{code && ` · ${code}`}</span></p>
                {changes.length > 0 && log.beforeData && <ul className="admin-diff">{changes.slice(0, 8).map((change) => <li key={change.key}><code>{change.key}</code> <del>{show(change.before)}</del> → <ins>{show(change.after)}</ins></li>)}</ul>}
                <details><summary>ข้อมูลทั้งหมด</summary><pre>{JSON.stringify({ id: log.entityId, before: log.beforeData, after: log.afterData }, null, 2)}</pre></details>
              </div>
              <time dateTime={new Date(Number(log.createdAt)).toISOString()}>{dateTime(log.createdAt)}</time>
            </li>
          )
        })}
      </ol>
      {!loading && !logs.length && !error && <EmptyState icon={<Shield />} title="ยังไม่มีประวัติ">การแก้ไขออเดอร์ สินค้า ทีมงาน และการเชื่อมต่อจะถูกบันทึกที่นี่</EmptyState>}
      {loading && <p className="shop-muted"><LoaderCircle size={16} className="spin" /> กำลังโหลด…</p>}
      {hasMore && !loading && <button type="button" className="shop-secondary center" onClick={() => void load(Number(logs[logs.length - 1]?.createdAt))}>โหลดเพิ่ม</button>}
    </AdminToolScreen>
  )
}

/* --------------------------------------------------------------- social */

const CHANNEL_META: Record<string, { label: string; short: string }> = {
  line: { label: 'LINE OA', short: 'LINE' }, facebook: { label: 'Facebook', short: 'FB' }, instagram: { label: 'Instagram', short: 'IG' }, x: { label: 'X (Twitter)', short: 'X' },
}

function ChannelBadge({ channel }: { channel: string }) {
  return <span className={`channel-badge channel-${channel}`}>{CHANNEL_META[channel]?.short ?? channel}</span>
}

export function AdminSocialPage() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'inbox' | 'publish'>('inbox')
  const [channels, setChannels] = useState<SocialChannel[]>([])
  const [conversations, setConversations] = useState<SocialConversation[]>([])
  const [posts, setPosts] = useState<SocialPost[]>([])
  const [channelFilter, setChannelFilter] = useState('all')
  const [selectedId, setSelectedId] = useState('')
  const [messages, setMessages] = useState<SocialMessage[]>([])
  const [replyText, setReplyText] = useState('')
  const [compose, setCompose] = useState({ caption: '', mediaUrl: '', kind: 'feed' as 'feed' | 'story', channels: [] as string[] })
  const [results, setResults] = useState<{ channel: string; state: string; error?: string }[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const messagesRef = useRef<HTMLDivElement | null>(null)

  const load = useCallback(async (conversationId: string) => {
    const data = await api<{ channels: SocialChannel[]; conversations: SocialConversation[]; messages: SocialMessage[]; posts: SocialPost[] }>(`/api/social${conversationId ? `?conversation=${encodeURIComponent(conversationId)}` : ''}`)
    setChannels(data.channels); setConversations(data.conversations); setMessages(data.messages); setPosts(data.posts)
  }, [])
  useEffect(() => { void load(selectedId).catch((reason) => setError(errorText(reason))) }, [load, selectedId])
  useEffect(() => {
    if (tab !== 'inbox') return
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(selectedId).catch(() => undefined) }, 15000)
    return () => window.clearInterval(timer)
  }, [load, selectedId, tab])
  useEffect(() => { messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight }) }, [messages])

  const selected = conversations.find((conversation) => conversation.id === selectedId)
  const visibleConversations = conversations.filter((conversation) => channelFilter === 'all' || conversation.channel === channelFilter)
  const connected = (channel: string) => channels.find((entry) => entry.channel === channel)?.connectionState === 'connected'

  const sendReply = async (event: FormEvent) => {
    event.preventDefault()
    if (!selectedId || !replyText.trim()) return
    setBusy(true); setError('')
    try { await api('/api/social', { action: 'reply', conversationId: selectedId, text: replyText }); setReplyText(''); await load(selectedId) } catch (reason) { setError(errorText(reason)) } finally { setBusy(false) }
  }
  const setState = async (state: string) => {
    try { await api('/api/social', { action: 'set_state', conversationId: selectedId, state }); await load(selectedId) } catch (reason) { setError(errorText(reason)) }
  }
  const publish = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true); setError(''); setResults([])
    try {
      const data = await api<{ results: { channel: string; state: string; error?: string }[] }>('/api/social', { action: 'publish', ...compose })
      setResults(data.results)
      if (data.results.every((result) => result.state === 'published')) setCompose({ caption: '', mediaUrl: '', kind: compose.kind, channels: compose.channels })
      await load(selectedId)
    } catch (reason) { setError(errorText(reason)) } finally { setBusy(false) }
  }
  const toggleChannel = (channel: string, checked: boolean) => setCompose((current) => ({ ...current, channels: checked ? [...current.channels, channel] : current.channels.filter((entry) => entry !== channel) }))
  const unread = conversations.reduce((sum, conversation) => sum + (conversation.unreadCount || 0), 0)

  return (
    <AdminToolScreen kicker="OMNICHANNEL" title="แชทรวม & โพสต์รวม" description="ตอบแชท LINE · Facebook · Instagram ในที่เดียว และโพสต์/ลงสตอรี่หลายช่องทางพร้อมกัน" actions={<button type="button" className="shop-secondary" onClick={() => navigate('/admin/connections')}><Plug size={15} /> ตั้งค่าการเชื่อมต่อ</button>}>
      <div className="social-channel-strip">{channels.map((channel) => <span key={channel.channel} className={`social-channel ${channel.connectionState}`}><ChannelBadge channel={channel.channel} /><span><strong>{CHANNEL_META[channel.channel]?.label}</strong><small>{channel.connectionState === 'connected' ? channel.accountName || 'เชื่อมแล้ว' : channel.connectionState === 'error' ? 'เชื่อมต่อมีปัญหา' : 'ยังไม่ได้เชื่อม'}</small></span></span>)}</div>
      <div className="shop-chips social-tabs">
        <button type="button" className={tab === 'inbox' ? 'active' : ''} onClick={() => setTab('inbox')}><MessageCircle size={15} /> แชทรวม{unread > 0 && <b>{unread}</b>}</button>
        <button type="button" className={tab === 'publish' ? 'active' : ''} onClick={() => setTab('publish')}><Send size={15} /> โพสต์ / สตอรี่</button>
      </div>
      {error && <Notice>{error}</Notice>}

      {tab === 'inbox' ? (
        <div className={`social-inbox${selectedId ? ' has-selection' : ''}`}>
          <aside className="social-list">
            <div className="shop-chips compact">{['all', 'line', 'facebook', 'instagram'].map((channel) => <button type="button" key={channel} className={channelFilter === channel ? 'active' : ''} onClick={() => setChannelFilter(channel)}>{channel === 'all' ? 'ทั้งหมด' : CHANNEL_META[channel].short}</button>)}</div>
            {visibleConversations.map((conversation) => (
              <button type="button" key={conversation.id} className={`social-row${selectedId === conversation.id ? ' active' : ''}${conversation.state === 'closed' ? ' closed' : ''}`} onClick={() => setSelectedId(conversation.id)}>
                {conversation.avatarUrl ? <img src={conversation.avatarUrl} alt="" /> : <span className="admin-avatar">{(conversation.customerName || '?').slice(0, 1)}</span>}
                <span className="social-row-body"><strong>{conversation.customerName || 'ลูกค้า'} <ChannelBadge channel={conversation.channel} /></strong><span>{conversation.lastMessage || '—'}</span></span>
                <span className="social-row-meta"><time>{new Date(Number(conversation.lastMessageAt)).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</time>{conversation.unreadCount > 0 && <b>{conversation.unreadCount}</b>}</span>
              </button>
            ))}
            {!visibleConversations.length && <EmptyState icon={<MessageCircle />} title="ยังไม่มีแชท">เชื่อม LINE / Facebook / Instagram ที่หน้า “การเชื่อมต่อ” แล้วข้อความใหม่จะเข้ามาที่นี่</EmptyState>}
          </aside>
          <section className="social-chat">
            {selected ? <>
              <header><button type="button" className="shop-icon-button social-back" onClick={() => setSelectedId('')} aria-label="กลับไปรายการแชท"><X size={16} /></button><div><strong>{selected.customerName || 'ลูกค้า'}</strong><small>{CHANNEL_META[selected.channel]?.label}</small></div>
                <button type="button" className="shop-quiet" onClick={() => void setState(selected.state === 'closed' ? 'open' : 'closed')}>{selected.state === 'closed' ? 'เปิดแชทอีกครั้ง' : 'ปิดเคส'}</button></header>
              <div className="social-messages" ref={messagesRef}>{messages.map((message) => <div key={message.id} className={`social-bubble ${message.direction}`}><p>{message.body || '(ไฟล์แนบ)'}</p><small>{dateTime(message.createdAt)}</small></div>)}</div>
              <form className="social-reply" onSubmit={(event) => void sendReply(event)}>
                <textarea rows={1} placeholder={connected(selected.channel) ? 'พิมพ์ข้อความตอบกลับ…' : 'ช่องทางนี้ยังไม่ได้เชื่อมต่อ'} value={replyText} onChange={(event) => setReplyText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} aria-label="ข้อความตอบกลับ" />
                <button className="shop-primary" disabled={busy || !replyText.trim()} aria-label="ส่ง">{busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}</button>
              </form>
              {selected.channel !== 'line' && <p className="shop-muted small">Facebook/Instagram ตอบกลับได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุดตามนโยบาย Meta</p>}
            </> : <EmptyState icon={<MessageCircle />} title="เลือกแชททางซ้าย" />}
          </section>
        </div>
      ) : (
        <div className="admin-two-col">
          <form className="admin-card shop-form" onSubmit={(event) => void publish(event)}>
            <h2>สร้างโพสต์</h2>
            <div className="shop-chips compact">{(['feed', 'story'] as const).map((kind) => <button type="button" key={kind} className={compose.kind === kind ? 'active' : ''} onClick={() => setCompose({ ...compose, kind })}>{kind === 'feed' ? 'โพสต์ฟีด' : 'สตอรี่'}</button>)}</div>
            {compose.kind === 'feed' && <label>แคปชัน<textarea rows={5} maxLength={2200} value={compose.caption} onChange={(event) => setCompose({ ...compose, caption: event.target.value })} placeholder="เขียนแคปชัน…" /><small className="shop-muted">{compose.caption.length}/2200 · X ตัดที่ 280 ตัวอักษร</small></label>}
            <label>URL รูปหรือวิดีโอ (HTTPS ที่เปิดได้สาธารณะ){compose.kind === 'story' && ' — จำเป็นสำหรับสตอรี่'}<input type="url" value={compose.mediaUrl} onChange={(event) => setCompose({ ...compose, mediaUrl: event.target.value })} placeholder="https://…" /></label>
            <fieldset className="social-targets"><legend>ส่งไปที่</legend>
              {(['instagram', 'facebook', 'x'] as const).map((channel) => {
                const disabled = compose.kind === 'story' && channel === 'x'
                return <label key={channel} className={disabled ? 'disabled' : ''}><input type="checkbox" disabled={disabled} checked={compose.channels.includes(channel) && !disabled} onChange={(event) => toggleChannel(channel, event.target.checked)} /><ChannelBadge channel={channel} /><span>{CHANNEL_META[channel].label}</span><small>{disabled ? 'ไม่รองรับสตอรี่' : connected(channel) ? 'เชื่อมแล้ว' : 'ยังไม่ได้เชื่อม'}</small></label>
              })}
            </fieldset>
            <p className="shop-muted small">โพสต์ทันทีหลังกดปุ่ม · Instagram ต้องมีรูปหรือวิดีโอเสมอ · X รองรับข้อความอย่างเดียวในเวอร์ชันนี้</p>
            {results.length > 0 && <ul className="social-results">{results.map((result) => <li key={result.channel} className={result.state}><ChannelBadge channel={result.channel} />{result.state === 'published' ? 'โพสต์สำเร็จ' : result.state === 'unsupported' ? 'ไม่รองรับ' : 'ไม่สำเร็จ'}{result.error && <small>{result.error}</small>}</li>)}</ul>}
            <button className="shop-primary" disabled={busy || !compose.channels.length}>{busy ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />} โพสต์ไปยัง {compose.channels.length || 0} ช่องทาง</button>
          </form>
          <section className="admin-card">
            <h2>โพสต์ล่าสุด</h2>
            <ul className="social-post-list">{posts.map((post) => <li key={post.id}><div><strong>{post.kind === 'story' ? 'สตอรี่' : 'โพสต์'} · {dateTime(post.createdAt)}</strong><p>{post.caption || post.mediaUrl}</p></div><span>{post.targets.map((target) => <span key={target.channel} className={`social-target-state ${target.state}`} title={target.error}><ChannelBadge channel={target.channel} />{target.state === 'published' ? '✓' : '✕'}</span>)}</span></li>)}</ul>
            {!posts.length && <p className="shop-muted small">ยังไม่มีโพสต์</p>}
          </section>
        </div>
      )}
    </AdminToolScreen>
  )
}

/* ---------------------------------------------------------- connections */

const SETUP_GUIDES: Record<string, { steps: string[]; link: string; linkLabel: string }> = {
  line: { steps: ['LINE Developers → Messaging API channel ของ OA', 'คัดลอก Channel secret และออก Channel access token (long-lived)', 'ตั้ง Webhook URL ด้านล่าง แล้วเปิด “Use webhook”'], link: 'https://developers.line.biz/console/', linkLabel: 'LINE Developers Console' },
  facebook: { steps: ['สร้าง Meta App (Business) และเพิ่ม Messenger + Pages API', 'ออก Page access token ที่มีสิทธิ์ pages_messaging, pages_manage_posts', 'ตั้ง Webhook URL + Verify token ด้านล่าง แล้ว subscribe ฟิลด์ messages'], link: 'https://developers.facebook.com/apps/', linkLabel: 'Meta for Developers' },
  instagram: { steps: ['บัญชี IG ต้องเป็น Business/Creator', 'ในแอป Meta เดียวกัน เพิ่ม Instagram API with Instagram Login', 'ออก access token ที่มี instagram_business_content_publish, instagram_business_manage_messages'], link: 'https://developers.facebook.com/docs/instagram-platform', linkLabel: 'Instagram Platform docs' },
  x: { steps: ['สร้าง Project/App ใน X Developer Portal (แพ็กที่อนุญาตการโพสต์)', 'ใช้ OAuth 2.0 ออก user access token ที่มี tweet.write, users.read', 'วาง token ที่นี่ (token มีอายุจำกัด ต้องต่ออายุตามที่ X กำหนด)'], link: 'https://developer.x.com/en/portal/dashboard', linkLabel: 'X Developer Portal' },
}

export function AdminConnectionsPage() {
  const [connections, setConnections] = useState<Connection[]>([])
  const [webhooks, setWebhooks] = useState<{ meta: string; line: string }>({ meta: '', line: '' })
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({})
  const [busy, setBusy] = useState('')
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({})
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ connections: Connection[]; webhooks: { meta: string; line: string } }>('/api/social?view=connections')
      .then((data) => { setConnections(data.connections); setWebhooks(data.webhooks) })
      .catch((reason) => setError(errorText(reason)))
  }, [])
  const run = async (channel: string, body: object) => {
    setBusy(channel); setError('')
    try {
      const data = await api<{ connections: Connection[]; test?: { ok: boolean; accountName?: string; error?: string } }>('/api/social', { channel, ...body })
      setConnections(data.connections)
      if (data.test) setResults((current) => ({ ...current, [channel]: { ok: data.test!.ok, message: data.test!.ok ? `เชื่อมต่อสำเร็จ: ${data.test!.accountName}` : data.test!.error || 'เชื่อมต่อไม่สำเร็จ' } }))
      setDrafts((current) => ({ ...current, [channel]: {} }))
    } catch (reason) { setError(errorText(reason)) } finally { setBusy('') }
  }
  return (
    <AdminToolScreen kicker="CONNECTIONS" title="การเชื่อมต่อช่องทาง" description="เชื่อม LINE, Facebook, Instagram และ X เพื่อใช้แชทรวมและโพสต์รวม · token ถูกเข้ารหัสก่อนเก็บและจะไม่แสดงกลับมาเต็ม ๆ">
      {error && <Notice>{error}</Notice>}
      <div className="connection-grid">
        {connections.map((connection) => {
          const guide = SETUP_GUIDES[connection.channel]
          const draft = drafts[connection.channel] ?? {}
          const webhook = connection.channel === 'line' ? webhooks.line : connection.channel === 'facebook' || connection.channel === 'instagram' ? webhooks.meta : ''
          const result = results[connection.channel]
          return (
            <section key={connection.channel} className={`admin-card connection-card state-${connection.connectionState}`}>
              <header>
                <ChannelBadge channel={connection.channel} />
                <div><h2>{connection.label}</h2><small>{connection.connectionState === 'connected' ? `เชื่อมแล้ว · ${connection.accountName}` : connection.connectionState === 'error' ? 'เชื่อมต่อไม่สำเร็จ' : connection.connectionState === 'needs_setup' ? 'บันทึกแล้ว — กดทดสอบ' : 'ยังไม่ได้เชื่อมต่อ'}{connection.source === 'environment' && ' · ใช้ค่าจาก Netlify env'}</small></div>
                <span className={`connection-dot ${connection.connectionState}`} aria-hidden="true" />
              </header>
              {connection.lastError && connection.connectionState === 'error' && <Notice>{connection.lastError}</Notice>}
              {result && <Notice tone={result.ok ? 'success' : 'error'}>{result.message}</Notice>}
              <form className="shop-form" onSubmit={(event) => { event.preventDefault(); void run(connection.channel, { action: 'save_connection', credentials: draft }) }}>
                {connection.fields.map((field) => (
                  <label key={field.key}>{field.label}{field.optional && ' (ไม่บังคับ)'}
                    <input type={field.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false}
                      placeholder={field.hasValue ? (field.secret ? `บันทึกแล้ว ${field.preview} — เว้นว่างเพื่อใช้ค่าเดิม` : field.preview) : ''}
                      value={draft[field.key] ?? ''} onChange={(event) => setDrafts((current) => ({ ...current, [connection.channel]: { ...draft, [field.key]: event.target.value } }))} />
                  </label>
                ))}
                {webhook && <div className="connection-webhook"><small>Webhook URL</small><code>{webhook}</code><button type="button" className="shop-icon-button" onClick={() => void navigator.clipboard?.writeText(webhook)} aria-label="คัดลอก Webhook URL"><Copy size={14} /></button></div>}
                <div className="admin-form-actions">
                  <button className="shop-primary" disabled={busy === connection.channel || !Object.values(draft).some((value) => value.trim())}>{busy === connection.channel ? <LoaderCircle size={16} className="spin" /> : <Link2 size={16} />} บันทึกและทดสอบ</button>
                  <button type="button" className="shop-secondary" disabled={busy === connection.channel || connection.connectionState === 'not_connected'} onClick={() => void run(connection.channel, { action: 'test_connection' })}><RefreshCw size={15} /> ทดสอบ</button>
                  {connection.source === 'settings' && <button type="button" className="shop-quiet" disabled={busy === connection.channel} onClick={() => { if (window.confirm(`ยกเลิกการเชื่อมต่อ ${connection.label}? token ที่บันทึกไว้จะถูกลบ`)) void run(connection.channel, { action: 'disconnect' }) }}><Unplug size={14} /> ยกเลิกการเชื่อมต่อ</button>}
                </div>
              </form>
              {guide && <details className="connection-guide"><summary><QrCode size={14} /> วิธีขอ token</summary><ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol><a href={guide.link} target="_blank" rel="noreferrer">{guide.linkLabel} <ExternalLink size={12} /></a></details>}
            </section>
          )
        })}
      </div>
    </AdminToolScreen>
  )
}

/* ------------------------------------------------------- password change */

export function AdminChangePasswordPage({ onComplete }: { onComplete: () => void }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError('')
    if (password.length < 12) { setError('รหัสผ่านต้องยาวอย่างน้อย 12 ตัวอักษร'); return }
    if (password !== confirm) { setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน'); return }
    setBusy(true)
    try { await api('/api/admin-users', { action: 'change_own_password', newPassword: password }); onComplete() } catch (reason) { setError(errorText(reason)) } finally { setBusy(false) }
  }
  return (
    <main className="shop-page">
      <section className="shop-card">
        <span className="shop-icon"><Shield /></span>
        <p className="shop-eyebrow">SECURITY CHECK</p>
        <h1 className="display">ตั้งรหัสผ่านใหม่</h1>
        <p className="shop-muted">กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนเริ่มใช้งาน</p>
        <form className="shop-form" onSubmit={(event) => void submit(event)}>
          <label>รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)<input type="password" minLength={12} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <label>ยืนยันรหัสผ่าน<input type="password" minLength={12} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></label>
          {error && <Notice>{error}</Notice>}
          <button className="shop-primary wide" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึกรหัสผ่าน'}</button>
        </form>
      </section>
    </main>
  )
}
