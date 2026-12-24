import { useRef, useState, type ReactNode } from 'react'
import { Ban, BarChart3, Check, ChevronLeft, CircleHelp, ClipboardCheck, ClipboardList, Clock3, Coins, Home, House, ImagePlus, LayoutGrid, List, MessageCircle, Package, PackageCheck, Plane, Send, Settings, ShoppingBag, Truck, X, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import sweetieLogo from '../assets/sweetie-logo.webp'
import { useChat } from '../chat'
import { useDialogAccessibility } from './hooks'
import { paymentBadgeClass, paymentStatusLabel, shippingBadgeClass, shippingStatusLabel } from './status'

const productPlaceholder = new URL('../assets/0065ab6781eed4ec716c07294dbb3933.PNG', import.meta.url).href

/** Four-point sparkle used as a decorative accent. */
export function Sparkle({ className = '', size = 28 }: { className?: string; size?: number }) {
  return (
    <svg className={`sparkle ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12 0c.8 6.2 5.8 11.2 12 12-6.2.8-11.2 5.8-12 12-.8-6.2-5.8-11.2-12-12C6.2 11.2 11.2 6.2 12 0Z" />
    </svg>
  )
}

/** Page header: the page's own title (the shop name when none is given) with optional back navigation and page actions. */
export function ScreenHeader({ title = 'Sweetie', onBack, backLabel, actions, subtitle, children }: {
  title?: string
  onBack?: () => void
  backLabel?: string
  actions?: ReactNode
  subtitle?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="screen-header">
      <div className="screen-header-row">
        {onBack && <button type="button" className="icon-button screen-back" onClick={onBack} aria-label={backLabel}><ChevronLeft size={24} strokeWidth={2.4} /></button>}
        <div className="screen-heading"><h1 className="screen-title display">{title}</h1>{subtitle && <p className="screen-context">{subtitle}</p>}</div>
        {actions && <div className="screen-header-actions">{actions}</div>}
      </div>
      {children}
    </header>
  )
}

export function SkeletonLine({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} />
}

export function StatusBadge({ status = '', type, label }: { status?: string; type: 'payment' | 'shipping' | 'quantity'; label?: string }) {
  const { t } = useTranslation()
  if (type === 'quantity') return <span className="status-badge quantity">{label}</span>
  const text = label ?? (type === 'payment' ? paymentStatusLabel(status, t) : shippingStatusLabel(status, t))
  const className = type === 'payment' ? paymentBadgeClass(status) : shippingBadgeClass(status)
  const Icon = statusIcon(type === 'payment' ? className : `ship-${className}`)
  return <span className={`status-badge ${type} ${className}`}><Icon className="status-badge-icon" size={13} strokeWidth={2.4} aria-hidden="true" />{text}</span>
}

const STATUS_ICONS: Record<string, LucideIcon> = {
  all: List, owing: Coins, 'to-buy': ShoppingBag, incoming: Plane, 'to-ship': Package, sent: Truck, paid: Check, unpaid: Clock3, deposit: Coins, unlisted: CircleHelp, neutral: CircleHelp,
  'not-ordered': Clock3, ordered: ShoppingBag, inbound: Plane, arrived: House, ready: Package, packed: PackageCheck, shipped: Truck, closed: ClipboardCheck, cancelled: Ban,
}

/** Icon for a status filter key, or a shipping badge class prefixed with `ship-`. */
export function statusIcon(key: string): LucideIcon {
  return STATUS_ICONS[key.replace(/^ship-/, '')] ?? CircleHelp
}

export function StatusFilterIcon({ filter }: { filter: string }) {
  const Icon = statusIcon(filter)
  return <Icon size={14} strokeWidth={2.4} aria-hidden="true" />
}

/** Product photo that falls back to the shop placeholder when missing or broken. */
export function ProductImage({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null)
  const showFallback = !src || failedSource === src
  return <img
    className={`${className}${showFallback ? ' product-image-fallback' : ''}`.trim()}
    src={showFallback ? productPlaceholder : src}
    alt={showFallback ? '' : alt}
    loading="lazy"
    onError={() => { if (src && !showFallback) setFailedSource(src) }}
  />
}

export function ImagePreviewDialog({ src, alt, onClose }: { src?: string; alt: string; onClose: () => void }) {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLElement | null>(null)
  useDialogAccessibility(dialogRef, onClose)
  return (
    <div className="modal-backdrop image-preview-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="image-preview-dialog" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={alt || t('detail.imagePreview')}>
        <button type="button" className="modal-close image-preview-close" data-dialog-initial-focus aria-label={t('detail.closeImagePreview')} onClick={onClose}><X size={20} /></button>
        <ProductImage className="image-preview-full" src={src} alt={alt} />
        {alt && <p className="image-preview-caption display">{alt}</p>}
      </section>
    </div>
  )
}

export function BottomNavigation({ desktop = false }: { desktop?: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const isHome = location.pathname === '/admin/home' || location.pathname.startsWith('/admin/tasks/')
  const isAnalytics = location.pathname === '/admin/analytics'
  const isSettings = location.pathname === '/admin/settings'
  const isImage = location.pathname === '/admin/image'
  const isPostX = location.pathname === '/admin/post-x'
  const isChat = location.pathname === '/admin/chat' || location.pathname.startsWith('/admin/chat/')
  const isStock = location.pathname === '/admin/stock'
  const { totalUnread } = useChat()
  const isOrders = location.pathname === '/admin/orders' || location.pathname.startsWith('/admin/sheets/')
  const isManage = location.pathname === '/admin/manage' || isAnalytics || isImage || isPostX || isSettings
  const allItems = [
    { key: 'home', path: '/admin/home', active: isHome, icon: <Home size={23} fill={isHome ? 'currentColor' : 'none'} /> },
    { key: 'orders', path: '/admin/orders', active: isOrders, icon: <ClipboardList size={23} /> },
    { key: 'stock', path: '/admin/stock', active: isStock, icon: <Package size={23} /> },
    { key: 'chat', path: '/admin/chat', active: isChat, icon: <MessageCircle size={23} fill={isChat ? 'currentColor' : 'none'} />, badge: totalUnread },
    { key: 'analytics', path: '/admin/analytics', active: isAnalytics, icon: <BarChart3 size={23} /> },
    { key: 'image', path: '/admin/image', active: isImage, icon: <ImagePlus size={23} /> },
    { key: 'postX', path: '/admin/post-x', active: isPostX, icon: <Send size={23} /> },
    { key: 'settings', path: '/admin/settings', active: isSettings, icon: <Settings size={23} /> },
  ]
  // The phone bar keeps five tabs; analytics, image and settings live under "Manage". The desktop sidebar has room for all.
  const items = desktop ? allItems : [...allItems.slice(0, 4), { key: 'manage', path: '/admin/manage', active: isManage, icon: <LayoutGrid size={23} /> }]

  return (
    <nav className={desktop ? 'desktop-sidebar' : 'bottom-nav'} aria-label={t('nav.label')}>
      {desktop && <div className="sidebar-brand" aria-hidden="true"><img src={sweetieLogo} alt="" /><span className="display">Sweetie Station</span></div>}
      {items.map((item) => (
        <button key={item.key} type="button" className={`nav-item${item.active ? ' active' : ''}`} aria-current={item.active ? 'page' : undefined} onClick={() => navigate(item.path)}>
          <span className="nav-icon">{item.icon}{'badge' in item && item.badge ? <span className="nav-badge" aria-label={t('chat.unreadCustomers', { count: item.badge })}>{item.badge > 99 ? '99+' : item.badge}</span> : null}</span><span>{t(`nav.${item.key}`)}</span>
        </button>
      ))}
    </nav>
  )
}
