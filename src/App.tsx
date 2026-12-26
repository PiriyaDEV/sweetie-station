import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import {
  CalendarDays,
  Clock3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Coins,
  Download,
  Eye,
  EyeOff,
  ImagePlus,
  LayoutList,
  Languages,
  LoaderCircle,
  LogOut,
  Minus,
  Package,
  Pencil,
  Plane,
  Plus,
  Receipt,
  RefreshCw,
  Rows3,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  Settings,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import sweetieLogo from './assets/sweetie-logo.webp'
import { LineAvatar, LineContactsProvider, LineNameField } from './lineContacts'
import ImagePage from './ImagePage'
import ManagePage from './ManagePage'
import { imageToDataUrl } from './imageData'
import { useProducts, type StockProduct } from './products'
import PostToXPage from './PostToXPage'
import { ProductsPage } from './ProductsPage'
import { NotificationSettings } from './PushSettings'
import { buildOrderSummaryMessage, ChatProvider, sendLineText, type ChatContact } from './chat'
import { ChatInboxPage, ChatThreadPage, type ChatOrderRef } from './ChatPage'
import { AddressFields, ChannelPicker, formatShipOn, OrderSteps, ShipMethodPicker } from './OrderSteps'
import { estimatedProfit, flowOf, newPaymentId, orderMoney, receivedByChannel, shippingCosts, stepRank } from './orderFlow'
import { saveContactAddress, useLineContacts } from './lineContacts'
import { CustomerActions, type CustomerMessage } from './CustomerActions'
import { ParcelStatus } from './ParcelStatus'
import { isTaskKey, orderMatchesQuery, owedOn, TASK_KEYS, tasksOf, type TaskKey } from './orderTasks'
import { BottomNavigation, ImagePreviewDialog, ProductImage, ScreenHeader, SkeletonLine, Sparkle, StatusBadge, StatusFilterIcon } from './ui/components'
import { Dropdown } from './ui/Dropdown'
import { useDialogAccessibility } from './ui/hooks'
import { confirmDiscard } from './ui/confirm'
import { ConfirmHost } from './ui/ConfirmHost'
import { isOwing, ORDER_FILTERS, orderMatchesStatus, paymentStatusLabel, shippingStatusLabel, statusFilterLabel } from './ui/status'

const AnalyticsChart = lazy(() => import('./AnalyticsChart'))
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import {
  fetchAllSheets,
  fetchSheetOrders,
  fetchSheetOrdersPage,
  clearSheetPageCache,
  formatOrderDate,
  SHEETS,
  type SheetDataState,
  type SheetDefinition,
  type SheetOrder,
  type SheetOrderLine,
  type MonthlyExpense,
  type OrderAddress,
  type OrderFlow,
  type PaymentChannel,
} from './sheet'

type DraftLine = {
  itemName: string
  quantity: string
  salePrice: string
  bankAmount: string
  depositAmount: string
  image: string
  images: string[]
  imageName: string
  imageIsNew: boolean
  attributes: SheetOrderLine['attributes']
  originalSalePrice?: number
  originalProfitAmount?: number | null
  originalProfitPercent?: number | null
  costRMB: string
  originalCostRMB?: number | null
  originalExchangeRate?: number
  /** Unit price of a product picked from stock; the sale total follows the quantity. */
  unitPrice?: number
  /** Stock product this item was picked from; saving the order takes it out of stock. */
  productId?: string
  fulfillment: 'ready' | 'preorder'
  /** Rough preorder cost per unit from the product, for an estimated profit until the real cost is known. */
  unitEstCost?: number | null
  /** True once the admin chose to type in an item that is not in stock. */
  manual?: boolean
}

type OrderDraft = {
  lineName: string
  lineUserId: string
  customerName: string
  day: string
  exchangeRate: string
  isCampaign: boolean
  campaignDiscount: string
  paymentStatus: string
  shippingStatus: string
  trackingNo: string
  lines: DraftLine[]
  flow: OrderFlow
  /** Money already received when a new order is created; becomes its first payment. */
  firstPayment: string
  firstPaymentChannel: PaymentChannel | ''
}

const LOCAL_ORDERS_KEY = 'sweetie-local-orders-v1'
const LOCAL_SHEETS_KEY = 'sweetie-local-sheets-v1'
const MONTHLY_EXPENSES_KEY = 'sweetie-monthly-expenses-v1'
const MONTHLY_EXPENSE_REVISIONS_KEY = 'sweetie-monthly-expense-revisions-v1'
const EXCHANGE_RATE_KEY = 'sweetie-cny-thb-rate-v1'
const DEFAULT_CNY_TO_THB = 5.02
const EMPTY_ORDERS: SheetOrder[] = []
const HOME_SHEET_BATCH_SIZE = 1000
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'june', 'july', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_INDEX: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, june: 5, july: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }
type ImageChoice = { url: string; label: string; itemName: string; salePrice: number }


type NumericInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'inputMode' | 'pattern'> & {
  value: string
  onValueChange: (value: string) => void
  integer?: boolean
  minValue?: number
  maxValue?: number
}

function NumericInput({ value, onValueChange, integer = false, minValue, maxValue, onBlur, ...props }: NumericInputProps) {
  const { t } = useTranslation()
  const number = Number(value)
  const outOfRange = value !== '' && (!Number.isFinite(number) || (minValue !== undefined && number < minValue) || (maxValue !== undefined && number > maxValue))
  return <input
    {...props}
    type="text"
    inputMode={integer ? 'numeric' : 'decimal'}
    pattern={integer ? '\\d*' : '\\d*(?:[.,]\\d*)?'}
    value={value}
    aria-invalid={outOfRange || undefined}
    onChange={(event) => {
      const normalized = event.target.value.replace(',', '.')
      if ((integer ? /^\d*$/ : /^\d*(?:\.\d*)?$/).test(normalized)) onValueChange(normalized)
      event.currentTarget.setCustomValidity('')
    }}
    onBlur={(event) => {
      if (outOfRange) event.currentTarget.setCustomValidity(t('createOrder.outOfRange'))
      else event.currentTarget.setCustomValidity('')
      onBlur?.(event)
    }}
  />
}

function usePullToRefresh(rootRef: { current: HTMLDivElement | null }, refreshing: boolean, onRefresh: () => void) {
  const [pullDistance, setPullDistance] = useState(0)
  const distanceRef = useRef(0)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let startY: number | null = null

    const resetPull = () => {
      startY = null
      distanceRef.current = 0
      setPullDistance(0)
    }
    const onTouchStart = (event: TouchEvent) => {
      if (refreshing || root.scrollTop > 0) return
      startY = event.touches[0]?.clientY ?? null
    }
    const onTouchMove = (event: TouchEvent) => {
      if (startY === null || refreshing) return
      const currentY = event.touches[0]?.clientY
      if (currentY === undefined) return
      const delta = currentY - startY
      if (delta <= 0 || root.scrollTop > 0) {
        resetPull()
        return
      }
      event.preventDefault()
      const nextDistance = Math.min(88, delta * 0.55)
      distanceRef.current = nextDistance
      setPullDistance(nextDistance)
    }
    const onTouchEnd = () => {
      if (startY === null) return
      const shouldRefresh = distanceRef.current >= 58 && !refreshing
      resetPull()
      if (shouldRefresh) onRefresh()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || refreshing || root.scrollTop > 0) return
      startY = event.clientY
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || startY === null || refreshing || event.buttons === 0) return
      const delta = event.clientY - startY
      if (delta <= 0 || root.scrollTop > 0) {
        resetPull()
        return
      }
      event.preventDefault()
      // Capture only once a real drag starts, so plain clicks still reach buttons in the list.
      if (delta > 6 && !root.hasPointerCapture(event.pointerId)) {
        try { root.setPointerCapture(event.pointerId) } catch { /* Pointer capture is optional. */ }
      }
      const nextDistance = Math.min(88, delta * 0.55)
      distanceRef.current = nextDistance
      setPullDistance(nextDistance)
    }

    root.addEventListener('touchstart', onTouchStart, { passive: true })
    root.addEventListener('touchmove', onTouchMove, { passive: false })
    root.addEventListener('touchend', onTouchEnd)
    root.addEventListener('touchcancel', onTouchEnd)
    root.addEventListener('pointerdown', onPointerDown)
    root.addEventListener('pointermove', onPointerMove, { passive: false })
    root.addEventListener('pointerup', onTouchEnd)
    root.addEventListener('pointercancel', onTouchEnd)
    return () => {
      root.removeEventListener('touchstart', onTouchStart)
      root.removeEventListener('touchmove', onTouchMove)
      root.removeEventListener('touchend', onTouchEnd)
      root.removeEventListener('touchcancel', onTouchEnd)
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerup', onTouchEnd)
      root.removeEventListener('pointercancel', onTouchEnd)
    }
  }, [onRefresh, refreshing, rootRef])

  return pullDistance
}

function PullToRefreshIndicator({ distance, refreshing }: { distance: number; refreshing: boolean }) {
  const { t } = useTranslation()
  const armed = distance >= 58
  const height = refreshing ? 44 : Math.min(48, distance)
  return (
    <div
      className="pull-indicator flex shrink-0 items-center justify-center gap-2 overflow-hidden text-xs font-semibold transition-[height] duration-150"
      style={{ height }}
      role="status"
      aria-live="polite"
      aria-hidden={!refreshing && distance === 0}
    >
      <RefreshCw size={16} className={refreshing ? 'animate-spin' : armed ? 'rotate-180 transition-transform' : 'transition-transform'} />
      <span>{refreshing ? t('orders.refreshing') : armed ? t('orders.releaseToRefresh') : t('orders.pullToRefresh')}</span>
    </div>
  )
}

function formatMoney(value: number, language: string) {
  return new Intl.NumberFormat(language === 'th' ? 'th-TH' : 'en-US', {
    maximumFractionDigits: 2,
  }).format(value)
}

/** An amount as shown on screen: ฿1,200 or −฿50. */
function baht(value: number, language: string) {
  return `${value < 0 ? '−' : ''}฿${formatMoney(Math.abs(value), language)}`
}

function csvCell(value: string | number | null | undefined) {
  let text = value == null ? '' : String(value)
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

function downloadFile(fileName: string, contents: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatProfitPercent(value: number, language: string) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatMoney(Math.abs(value), language)}%`
}

function loadLocalOrders(): Record<string, SheetOrder[]> {
  try {
    const saved = localStorage.getItem(LOCAL_ORDERS_KEY)
    return saved ? JSON.parse(saved) as Record<string, SheetOrder[]> : {}
  } catch {
    return {}
  }
}

function loadLocalSheets(): SheetDefinition[] {
  try {
    const saved = localStorage.getItem(LOCAL_SHEETS_KEY)
    return saved ? JSON.parse(saved) as SheetDefinition[] : []
  } catch {
    return []
  }
}

function loadMonthlyExpenses(): Record<string, MonthlyExpense[]> {
  try {
    const saved = localStorage.getItem(MONTHLY_EXPENSES_KEY)
    return saved ? JSON.parse(saved) as Record<string, MonthlyExpense[]> : {}
  } catch {
    return {}
  }
}

function loadMonthlyExpenseRevisions(): Record<string, number> {
  try {
    const saved = localStorage.getItem(MONTHLY_EXPENSE_REVISIONS_KEY)
    return saved ? JSON.parse(saved) as Record<string, number> : {}
  } catch {
    return {}
  }
}

function mergeMonthlyExpensesByRevision(
  server: Record<string, MonthlyExpense[]>,
  serverRevisions: Record<string, number>,
  device: Record<string, MonthlyExpense[]>,
  deviceRevisions: Record<string, number>,
) {
  const sheetIds = new Set([...Object.keys(server), ...Object.keys(device)])
  return Object.fromEntries([...sheetIds].map((sheetId) => {
    const useDevice = (deviceRevisions[sheetId] ?? 0) > (serverRevisions[sheetId] ?? 0)
    return [sheetId, useDevice ? device[sheetId] ?? [] : server[sheetId] ?? device[sheetId] ?? []]
  }))
}

function loadExchangeRate() {
  try {
    const saved = Number(localStorage.getItem(EXCHANGE_RATE_KEY))
    return Number.isFinite(saved) && saved > 0 ? saved : DEFAULT_CNY_TO_THB
  } catch {
    return DEFAULT_CNY_TO_THB
  }
}

function getOrderSortTimestamp(order: SheetOrder, sheet: SheetDefinition) {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.day)
  if (isoMatch) return Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
  const numericDay = Number(order.day)
  if (numericDay >= 30000) return Date.UTC(1899, 11, 30) + numericDay * 86_400_000
  if (numericDay > 0 && numericDay <= 31) return Date.UTC(sheet.year, MONTH_INDEX[sheet.monthKey], numericDay)
  const parsed = new Date(order.day)
  return Number.isNaN(parsed.getTime()) ? order.sheetRow : parsed.getTime()
}

function getCurrentDate() {
  return new Date()
}

function formatDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
const AUTO_SHEET_PREFIX = 'auto-'

/** This month's sales sheet, before it exists in the database. It is created when its first order is saved. */
function pendingMonthSheet(date = getCurrentDate()): SheetDefinition {
  const monthKey = MONTH_KEYS[date.getMonth()]
  return { id: `${AUTO_SHEET_PREFIX}${date.getFullYear()}-${monthKey}`, gid: '', titleKey: '', kind: 'sales', monthKey, year: date.getFullYear(), customName: `${THAI_MONTHS[date.getMonth()]} ${date.getFullYear()}` }
}

function getCurrentMonthSheet(dataBySheet: Record<string, SheetDataState>, sheets: SheetDefinition[] = SHEETS): SheetDefinition {
  const now = getCurrentDate()
  const monthKey = MONTH_KEYS[now.getMonth()]
  const thisMonth = sheets.find((sheet) => sheet.monthKey === monthKey && sheet.year === now.getFullYear())
  if (thisMonth) return thisMonth
  return [...sheets].sort((a, b) => a.year - b.year || MONTH_INDEX[a.monthKey] - MONTH_INDEX[b.monthKey]).reverse().find((sheet) => (dataBySheet[sheet.id]?.orders.length ?? 0) > 0) ?? pendingMonthSheet(now)
}

function sheetTitle(sheet: SheetDefinition, t: (key: string) => string) {
  return sheet.customName || t(sheet.titleKey)
}

/** Sheet name with its year, without repeating a year the name already has. */
function sheetTitleWithYear(sheet: SheetDefinition, t: (key: string) => string) {
  const title = sheetTitle(sheet, t)
  return title.includes(String(sheet.year)) ? title : `${title} · ${sheet.year}`
}

const translatedFieldLabels: Record<string, string> = {
  'ส่วนลด': 'detailFields.discount',
  'ราคาจีน': 'detailFields.chinaPrice',
  'ต้นทุน(บาท)': 'detailFields.costTHB',
  'กำไร': 'detailFields.profit',
  'ค่าส่ง': 'detailFields.shipping',
  'ค่าส่งเก็บเพิ่มเติม': 'detailFields.extraShipping',
  'ค่าส่งเก็บเพิ่ม': 'detailFields.extraShipping',
  'ค่าสินค้า (Y)': 'detailFields.productCostY',
  'ค่าสินค้า (B)': 'detailFields.productCostB',
  'ต้นทุน(RMB)': 'detailFields.costRMB',
  'ต้นทุน(THB)': 'detailFields.costTHB',
  'ต้นทุน(หยวน)': 'detailFields.costRMB',
  'ค่าส่งจีน': 'detailFields.chinaShipping',
  'กำไรสุทธิ': 'detailFields.netProfit',
}

function fieldLabel(key: string, t: (key: string) => string) {
  const translationKey = translatedFieldLabels[key]
  return translationKey ? t(translationKey) : key
}


function SettingsPage({ onExportBackup, backupLoading, backupMessage, onExportDateRange, rangeExportLoading, rangeExportMessage, onLogout }: {
  onExportBackup: () => void
  backupLoading: boolean
  backupMessage: string
  onExportDateRange: (fromDate: string, toDate: string) => void
  rangeExportLoading: boolean
  rangeExportMessage: string
  onLogout: () => void
}) {
  const { i18n, t } = useTranslation()
  const navigate = useNavigate()
  const language = i18n.resolvedLanguage ?? 'en'
  const today = getCurrentDate()
  const [rangeTo, setRangeTo] = useState(() => formatDateInputValue(today))
  const [rangeFrom, setRangeFrom] = useState(() => {
    const yearAgo = new Date(today)
    yearAgo.setFullYear(yearAgo.getFullYear() - 1)
    return formatDateInputValue(yearAgo)
  })
  const canExportRange = Boolean(rangeFrom && rangeTo && rangeFrom <= rangeTo)

  const changeLanguage = (nextLanguage: string) => {
    void i18n.changeLanguage(nextLanguage)
    document.documentElement.lang = nextLanguage
    try {
      localStorage.setItem('sweetie-language', nextLanguage)
      localStorage.setItem('sweetie-language-user-selected', '1')
    } catch {
      // Language remains active for this app session if storage is unavailable.
    }
  }

  return (
    <section className="app-screen settings-screen" aria-label={t('settings.title')}>
      <ScreenHeader onBack={() => navigate('/admin/manage')} backLabel={t('nav.backToManage')} title={t('nav.settings')} />
      <div className="screen-surface">
        <div className="surface-scroll">
          <div className="settings-brand"><img src={sweetieLogo} alt="" /><div><strong>Sweetie Station</strong><span>{t('settings.subtitle')}</span></div></div>
          <section className="settings-group">
            <h2 className="display">{t('settings.preferences')}</h2>
            <Dropdown variant="bar" className="info-bar" aria-label={t('settings.displayLanguage')} value={language} onChange={(event) => changeLanguage(event.target.value)} align="end"
              triggerContent={<><Languages size={21} /><span className="info-bar-text"><strong>{t('settings.displayLanguage')}</strong></span><span className="info-bar-value">{language === 'th' ? 'ไทย' : 'English'}</span><ChevronDown size={16} className="info-bar-end" /></>}>
              <option value="en">English</option>
              <option value="th">ไทย</option>
            </Dropdown>
            <NotificationSettings />
          </section>
          <section className="settings-group">
            <h2 className="display">{t('settings.data')}</h2>
            <p>{t('settings.backupHint')}</p>
            <button type="button" className="info-bar" onClick={onExportBackup} disabled={backupLoading}>
              {backupLoading ? <LoaderCircle size={21} className="animate-spin" /> : <Download size={21} />}
              <span className="info-bar-text"><strong>{backupLoading ? t('backup.preparing') : t('backup.download')}</strong></span>
              <ChevronRight size={18} className="info-bar-end" />
            </button>
            {backupMessage && <small className="backup-status" role="status">{backupMessage}</small>}
            <div className="settings-range-export">
              <h3 className="display">{t('backup.rangeTitle')}</h3>
              <p>{t('backup.rangeHint')}</p>
              <div className="settings-date-range">
                <label className="field"><span>{t('backup.dateFrom')}</span><input className="input input-bordered" type="date" value={rangeFrom} max={rangeTo || undefined} onChange={(event) => setRangeFrom(event.target.value)} /></label>
                <label className="field"><span>{t('backup.dateTo')}</span><input className="input input-bordered" type="date" value={rangeTo} min={rangeFrom || undefined} max={formatDateInputValue(today)} onChange={(event) => setRangeTo(event.target.value)} /></label>
              </div>
              <button type="button" className="cta cta-small" onClick={() => onExportDateRange(rangeFrom, rangeTo)} disabled={rangeExportLoading || !canExportRange}>
                {rangeExportLoading ? <LoaderCircle size={19} className="animate-spin" /> : <Download size={19} />}
                {rangeExportLoading ? t('backup.rangePreparing') : t('backup.exportRange')}
              </button>
              {!canExportRange && <small className="backup-status" role="alert">{t('backup.invalidRange')}</small>}
              {rangeExportMessage && <small className="backup-status" role="status">{rangeExportMessage}</small>}
            </div>
          </section>
          <section className="settings-group">
            <h2 className="display">{t('settings.account')}</h2>
            <button type="button" className="info-bar danger" onClick={() => void onLogout()}>
              <LogOut size={21} />
              <span className="info-bar-text"><strong>{t('auth.logout')}</strong></span>
              <ChevronRight size={18} className="info-bar-end" />
            </button>
          </section>
        </div>
      </div>
      <BottomNavigation />
    </section>
  )
}

function SplashScreen() {
  const { t } = useTranslation()

  return (
    <section className="app-screen splash-screen" aria-label={t('screen.splash')} aria-busy="true">
      <Sparkle className="sparkle-a" size={34} />
      <Sparkle className="sparkle-b" size={22} />
      <div className="splash-content">
        <img className="sweetie-mark-image" src={sweetieLogo} alt={t('splash.logoAlt')} />
        <p className="splash-tagline display">{t('splash.tagline')}</p>
      </div>
      <div className="splash-loading" role="status"><span className="splash-dots" aria-hidden="true"><span /><span /><span /></span><span>{t('splash.loading')}</span></div>
    </section>
  )
}

function sheetTotal(orders: SheetOrder[]) {
  return orders.reduce((sum, order) => sum + order.totalSales, 0)
}

function getPreviewImages(orders: SheetOrder[], limit = 4) {
  const images = new Set<string>()
  for (const order of orders) {
    for (const line of order.lines) {
      for (const image of line.images) {
        if (image) images.add(image)
        if (images.size === limit) return [...images]
      }
    }
  }
  return [...images]
}

function mergeOrderOverrides(remoteOrders: SheetOrder[], localOrders: SheetOrder[]) {
  const localById = new Map(localOrders.map((order) => [order.id, order]))
  const remoteIds = new Set(remoteOrders.map((order) => order.id))
  return [
    ...localOrders.filter((order) => !remoteIds.has(order.id)),
    ...remoteOrders.map((order) => localById.get(order.id) ?? order),
  ]
}

function mergeSyncedOrderMaps(serverOrders: Record<string, SheetOrder[]>, deviceOrders: Record<string, SheetOrder[]>) {
  const sheetIds = new Set([...Object.keys(serverOrders), ...Object.keys(deviceOrders)])
  return Object.fromEntries([...sheetIds].map((sheetId) => {
    const merged = new Map((serverOrders[sheetId] ?? []).map((order) => [order.id, order]))
    for (const order of deviceOrders[sheetId] ?? []) {
      const existing = merged.get(order.id)
      if (!existing || (order.updatedAt ?? 0) > (existing.updatedAt ?? 0)) merged.set(order.id, order)
    }
    return [sheetId, [...merged.values()]]
  }))
}

function mergeLocalSheets(serverSheets: SheetDefinition[], deviceSheets: SheetDefinition[]) {
  const merged = new Map(serverSheets.map((sheet) => [sheet.id, sheet]))
  for (const sheet of deviceSheets) if (!merged.has(sheet.id)) merged.set(sheet.id, sheet)
  return [...merged.values()]
}

function getOrderDayNumber(order: SheetOrder) {
  const numericDay = Number(order.day)
  if (Number.isFinite(numericDay) && numericDay >= 30000) {
    return new Date(Date.UTC(1899, 11, 30) + numericDay * 86_400_000).getUTCDate()
  }
  if (Number.isFinite(numericDay) && numericDay > 0 && numericDay <= 31) return numericDay
  const parsedDate = new Date(order.day)
  if (!Number.isNaN(parsedDate.getTime())) return parsedDate.getUTCDate()
  return undefined
}

function sheetSalesThroughDay(orders: SheetOrder[], day: number) {
  return sheetTotal(orders.filter((order) => {
    const orderDay = getOrderDayNumber(order)
    return orderDay !== undefined && orderDay <= day
  }))
}

function getPaidTotal(order: SheetOrder) {
  return order.grossSales !== undefined ? order.bankTotal : order.bankTotal + order.depositTotal
}

function getDepositDue(order: SheetOrder, sales: number) {
  if (order.paymentStatus === 'จ่ายเต็ม') return 0
  const paid = getPaidTotal(order)
  if (paid > 0) return Math.max(0, sales - paid)
  if (!order.paymentStatus || order.paymentStatus === 'ยังไม่ได้ชำระ') return sales
  return null
}

function getProfitSummary(orders: SheetOrder[], monthlyExpenses = 0) {
  const lines = orders.flatMap((order) => order.lines)
  const knownProfitLines = lines.filter((line) => line.profitAmount !== null)
  const complete = lines.length > 0 && knownProfitLines.length === lines.length
  const orderCostsForKnownOrders = orders.reduce((sum, order) => {
    const allLinesKnown = order.lines.length > 0 && order.lines.every((line) => line.profitAmount !== null)
    if (!allLinesKnown) return sum
    // A cancelled order already carries its whole result on its first line.
    return sum + (order.campaignDiscount ?? 0) + (flowOf(order).cancelled ? 0 : shippingCosts(order))
  }, 0)
  const knownProfit = knownProfitLines.reduce((sum, line) => sum + (line.profitAmount ?? 0), 0) - orderCostsForKnownOrders
  return {
    amount: knownProfitLines.length ? knownProfit - (complete ? monthlyExpenses : 0) : null,
    knownLines: knownProfitLines.length,
    totalLines: lines.length,
    complete,
  }
}

function getPercentChange(current: number, previous: number | undefined) {
  if (previous === undefined || previous <= 0) return null
  return ((current - previous) / previous) * 100
}

function formatSignedPercent(value: number | null, language: string) {
  if (value === null) return '—'
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatMoney(Math.abs(value), language)}%`
}

function CreateSheetDialog({ onClose, onCreate }: {
  onClose: () => void
  onCreate: (sheet: Omit<SheetDefinition, 'id' | 'gid' | 'titleKey'>) => Promise<void>
}) {
  const { t } = useTranslation()
  const now = getCurrentDate()
  const [name, setName] = useState('')
  const kind: SheetDefinition['kind'] = 'sales'
  const [monthKey, setMonthKey] = useState(Object.keys(MONTH_INDEX)[now.getMonth()])
  const [year, setYear] = useState(String(now.getFullYear()))
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const dialogRef = useRef<HTMLElement | null>(null)
  const initialDraftSnapshot = useRef(JSON.stringify({ name, kind, monthKey, year }))
  const requestClose = async () => {
    if (creating) return
    if (JSON.stringify({ name, kind, monthKey, year }) !== initialDraftSnapshot.current && !await confirmDiscard(t('createSheet.discardUnsaved'))) return
    onClose()
  }
  useDialogAccessibility(dialogRef, requestClose)
  const previewName = name.trim() || t('createSheet.namePlaceholder')

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const yearValue = Number(year)
    if (!name.trim() || !Number.isInteger(yearValue) || yearValue < 2000 || yearValue > 2100) {
      setError(t('createSheet.validation'))
      return
    }
    setCreating(true)
    setError('')
    try {
      await onCreate({ customName: name.trim(), kind, monthKey, year: yearValue })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('createSheet.createError'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <section className="create-order-modal create-sheet-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="create-sheet-heading">
        <header className="modal-header">
          <div><p>{t('sheets.kicker')}</p><h2 id="create-sheet-heading" tabIndex={-1}>{t('createSheet.title')}</h2></div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={requestClose} aria-label={t('createSheet.close')} disabled={creating}><X size={20} /></button>
        </header>
        <form className="order-form" onSubmit={submit}>
          <label><span className="field-label">{t('createSheet.name')} <span className="required-star">*</span></span><input value={name} onChange={(event) => { setName(event.target.value); setError('') }} required autoFocus placeholder={t('createSheet.namePlaceholder')} /></label>
          <div className="form-grid">
            <label>{t('createSheet.month')}<Dropdown className="field-trigger" value={monthKey} onChange={(event) => setMonthKey(event.target.value)}>{Object.keys(MONTH_INDEX).map((key) => <option key={key} value={key}>{t(`sheets.${key}`)}</option>)}</Dropdown></label>
          </div>
          <label className="year-field"><span className="field-label">{t('createSheet.year')} <span className="required-star">*</span></span><NumericInput integer minValue={2000} maxValue={2100} value={year} onValueChange={setYear} required /></label>
          <section className="create-sheet-preview" aria-live="polite">
            <span className={`create-sheet-preview-thumb ${kind}`} aria-hidden="true"><ShoppingBag size={26} /></span>
            <span>{t('createSheet.preview')}</span>
            <strong>{previewName}</strong>
            <small>{t(`sheets.${monthKey}`)} {year || now.getFullYear()}</small>
          </section>
          {error && <p className="form-error" role="alert">{error}</p>}
          <footer className="modal-actions">
            <button type="submit" className="save-order-button btn btn-primary" disabled={creating}>{creating ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />} {creating ? t('createSheet.creating') : t('createSheet.create')}</button>
          </footer>
        </form>
      </section>
    </div>
  )
}

const SEARCH_LIMIT = 30

/** What was typed on the home screen, by history entry, so going back from a found order returns to the results. */
const homeSearches = new Map<string, string>()

/** Returns a scroll area to where it was when this history entry was left. */
function useKeptScroll(rootRef: { current: HTMLDivElement | null }) {
  const location = useLocation()
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const scrollTop = orderListScroll.get(location.key)
    if (scrollTop) root.scrollTop = scrollTop
    const onScroll = () => { orderListScroll.set(location.key, root.scrollTop) }
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => root.removeEventListener('scroll', onScroll)
  }, [location.key, rootRef])
}

type SheetOrderRef = { sheet: SheetDefinition; order: SheetOrder }

function allOrderRefs(sheets: SheetDefinition[], dataBySheet: Record<string, SheetDataState>): SheetOrderRef[] {
  return sheets.flatMap((sheet) => (dataBySheet[sheet.id]?.orders ?? EMPTY_ORDERS).map((order) => ({ sheet, order })))
}

/** True until every month's orders have arrived, so counts over all months are not final yet. */
function isLoadingMonths(sheets: SheetDefinition[], dataBySheet: Record<string, SheetDataState>) {
  return sheets.some((sheet) => { const state = dataBySheet[sheet.id]; return Boolean(state?.hasMore && !state.error && !state.loadMoreError) })
}

const TASK_ICONS: Record<TaskKey, LucideIcon> = { sendToday: CalendarDays, collect: Coins, buy: ShoppingBag, arrive: Plane, pack: Package, ship: Truck, close: ClipboardCheck }

/** Orders from every month waiting for the same thing. */
function TaskPage({ dataBySheet, sheets }: { dataBySheet: Record<string, SheetDataState>; sheets: SheetDefinition[] }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const { task } = useParams()
  const scrollRootRef = useRef<HTMLDivElement>(null)
  useKeptScroll(scrollRootRef)
  const refs = useMemo(() => {
    if (!isTaskKey(task)) return []
    const today = formatDateInputValue(getCurrentDate())
    // The order that has waited longest comes first; for a requested send date, the earliest date.
    const waitingSince = ({ sheet, order }: SheetOrderRef) => task === 'sendToday' ? Date.parse(flowOf(order).shipOn) : getOrderSortTimestamp(order, sheet)
    return allOrderRefs(sheets, dataBySheet).filter(({ order }) => tasksOf(order, today).includes(task)).sort((a, b) => waitingSince(a) - waitingSince(b))
  }, [dataBySheet, sheets, task])
  if (!isTaskKey(task)) return <Navigate to="/admin/home" replace />
  const loadingMonths = isLoadingMonths(sheets, dataBySheet)
  const cameFromHome = (location.state as { from?: string } | null)?.from === 'home'
  return (
    <section className="app-screen orders-screen" aria-label={t(`tasks.${task}`)}>
      <ScreenHeader title={t(`tasks.${task}`)} subtitle={`${refs.length} ${t('orders.orders')}`} onBack={() => { if (cameFromHome) navigate(-1); else navigate('/admin/home') }} backLabel={t('tasks.title')} />
      <div className="screen-surface">
        <div className="surface-scroll" ref={scrollRootRef}>
          <p className="task-hint">{t(`tasks.hint.${task}`)}</p>
          {loadingMonths && <p className="task-loading" role="status"><LoaderCircle size={14} className="animate-spin" />{t('tasks.loading')}</p>}
          {!loadingMonths && refs.length === 0 && <p className="sheet-message">{t('tasks.empty')}</p>}
          <div className="cart-list">{refs.map(({ sheet, order }) => <OrderListRow key={`${sheet.id}-${order.id}`} order={order} sheet={sheet} compact />)}</div>
        </div>
      </div>
      <BottomNavigation />
    </section>
  )
}

function HomePage({
  dataBySheet,
  monthlyExpensesBySheet,
  sheets,
  loading,
  refreshing,
  onRefresh,
  onCreateSheet,
  onCreateOrder,
  exchangeRate,
  onExchangeRateChange,
}: {
  dataBySheet: Record<string, SheetDataState>
  monthlyExpensesBySheet: Record<string, MonthlyExpense[]>
  sheets: SheetDefinition[]
  loading: boolean
  refreshing: boolean
  onRefresh: () => void
  onCreateSheet: (sheet: Omit<SheetDefinition, 'id' | 'gid' | 'titleKey'>) => Promise<SheetDefinition>
  onCreateOrder: (sheetId: string, draft: OrderDraft) => Promise<{ sheetId: string; order: SheetOrder }>
  exchangeRate: number
  onExchangeRateChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const language = i18n.resolvedLanguage ?? 'en'
  const location = useLocation()
  const [query, setQuery] = useState(() => homeSearches.get(location.key) ?? '')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sortBy, setSortBy] = useState('month')
  const [sheetControlsOpen, setSheetControlsOpen] = useState(false)
  const [createSheetOpen, setCreateSheetOpen] = useState(false)
  const [createOrderOpen, setCreateOrderOpen] = useState(false)
  useEffect(() => { homeSearches.set(location.key, query) }, [location.key, query])
  const scrollRootRef = useRef<HTMLDivElement>(null)
  useKeptScroll(scrollRootRef)
  const pullDistance = usePullToRefresh(scrollRootRef, refreshing, onRefresh)

  const sheetRows = sheets.map((sheet, index) => {
    const orders = dataBySheet[sheet.id]?.orders ?? EMPTY_ORDERS
    const expenses = monthlyExpensesBySheet[sheet.id] ?? []
    const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0)
    return { sheet, index, orders, error: dataBySheet[sheet.id]?.error, profit: getProfitSummary(orders, expenseTotal) }
  })
  const visibleSheets = sheetRows
    .filter(({ sheet }) => sheetTitle(sheet, t).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
    .filter(({ orders }) => statusFilter === 'all' || orders.some((order) => orderMatchesStatus(order, statusFilter)))
    .sort((a, b) => {
      if (sortBy === 'sales-desc') return sheetTotal(b.orders) - sheetTotal(a.orders)
      if (sortBy === 'sales-asc') return sheetTotal(a.orders) - sheetTotal(b.orders)
      if (sortBy === 'orders-desc') return b.orders.length - a.orders.length
      if (sortBy === 'name') return sheetTitle(a.sheet, t).localeCompare(sheetTitle(b.sheet, t))
      return b.sheet.year - a.sheet.year || MONTH_INDEX[b.sheet.monthKey] - MONTH_INDEX[a.sheet.monthKey] || a.index - b.index
    })
  const activeFilterCount = [statusFilter !== 'all', sortBy !== 'month'].filter(Boolean).length

  const currentSheet = getCurrentMonthSheet(dataBySheet, sheets)
  const currentSheetId = currentSheet.id
  const currentOrders = dataBySheet[currentSheetId]?.orders ?? EMPTY_ORDERS
  const imageChoices = useMemo(() => getImageChoices(currentOrders, t), [currentOrders, t])
  const saveNewOrder = async (draft: OrderDraft) => {
    const saved = await onCreateOrder(currentSheet.id, draft)
    setCreateOrderOpen(false)
    navigate(`/admin/sheets/${saved.sheetId}/orders/${saved.order.id}`, { state: { from: 'home' } })
  }
  const loadingMonths = isLoadingMonths(sheets, dataBySheet)
  const orderRefs = useMemo(() => allOrderRefs(sheets, dataBySheet), [sheets, dataBySheet])
  const taskCounts = useMemo(() => {
    const today = formatDateInputValue(getCurrentDate())
    const counts = new Map<TaskKey, number>()
    for (const { order } of orderRefs) for (const task of tasksOf(order, today)) counts.set(task, (counts.get(task) ?? 0) + 1)
    return counts
  }, [orderRefs])
  const visibleTasks = TASK_KEYS.filter((task) => taskCounts.get(task))
  const searching = Boolean(query.trim())
  const foundOrders = useMemo(() => query.trim()
    ? orderRefs.filter(({ order }) => orderMatchesQuery(order, query)).sort((a, b) => getOrderSortTimestamp(b.order, b.sheet) - getOrderSortTimestamp(a.order, a.sheet))
    : [], [orderRefs, query])
  const sortOptions = [
    { value: 'month', label: t('filters.monthOrder') },
    { value: 'sales-desc', label: t('filters.salesHighShort') },
    { value: 'orders-desc', label: t('filters.ordersHigh') },
    { value: 'name', label: t('filters.nameAZShort') },
  ]

  return (
    <section className="app-screen home-screen sheets-home-screen" aria-label={t('screen.home')}>
      <ScreenHeader actions={<button type="button" className="icon-button" aria-label={t('nav.settings')} onClick={() => navigate('/admin/settings')}><Settings size={24} /></button>} />

      <div className="screen-surface has-dock">
        <div className="surface-scroll overscroll-y-contain" ref={scrollRootRef}>
          <PullToRefreshIndicator distance={pullDistance} refreshing={refreshing} />
          <label className="search-field home-search">
            <Search size={18} />
            <span className="sr-only">{t('search.orders')}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('search.orders')} />
            {query && <button type="button" className="chat-search-clear" aria-label={t('search.clear')} onClick={() => setQuery('')}><X size={16} /></button>}
          </label>

          {searching ? <section className="home-block" aria-label={t('search.results')}>
            <div className="section-head"><h2 className="display">{t('search.results')}</h2><span>{t('sheets.orderCount', { count: foundOrders.length })}</span></div>
            {loadingMonths && <p className="task-loading" role="status"><LoaderCircle size={14} className="animate-spin" />{t('tasks.loading')}</p>}
            {!loadingMonths && foundOrders.length === 0 && <p className="sheet-message">{t('search.noOrders')}</p>}
            <div className="cart-list">{foundOrders.slice(0, SEARCH_LIMIT).map(({ sheet, order }) => <OrderListRow key={`${sheet.id}-${order.id}`} order={order} sheet={sheet} compact />)}</div>
            {foundOrders.length > SEARCH_LIMIT && <p className="list-end-note">{t('search.more', { count: SEARCH_LIMIT })}</p>}
          </section> : <section className="home-block" aria-label={t('tasks.title')}>
            <div className="section-head"><h2 className="display">{t('tasks.title')}</h2></div>
            {visibleTasks.length > 0 && <div className="task-grid">
              {visibleTasks.map((task) => {
                const Icon = TASK_ICONS[task]
                return <button type="button" key={task} className={`task-tile ${task}`} onClick={() => navigate(`/admin/tasks/${task}`, { state: { from: 'home' } })}>
                  <span className="task-icon" aria-hidden="true"><Icon size={18} /></span><strong className="display">{taskCounts.get(task)}</strong><span>{t(`tasks.${task}`)}</span>
                </button>
              })}
            </div>}
            {loadingMonths || (loading && orderRefs.length === 0) ? <p className="task-loading" role="status"><LoaderCircle size={14} className="animate-spin" />{t('tasks.loading')}</p>
              : visibleTasks.length === 0 && <p className="sheet-message">{t('tasks.none')}</p>}
          </section>}

          {(!searching || visibleSheets.length > 0) && <>
          <div className="section-head">
            <h2 className="display">{t('tasks.months')}</h2>
            <span className="section-tools">{t('sheets.sheetCountShort', { count: visibleSheets.length })}
              <button type="button" className="pill create-sheet-pill" onClick={() => setCreateSheetOpen(true)}><Plus size={15} aria-hidden="true" />{t('createSheet.open')}</button>
              <button type="button" className={`icon-button${sheetControlsOpen ? ' is-active' : ''}`} aria-expanded={sheetControlsOpen} aria-controls="sheet-list-controls" aria-label={t('search.sortMonths')} onClick={() => setSheetControlsOpen((open) => !open)}>
                <SlidersHorizontal size={20} />
                {!sheetControlsOpen && activeFilterCount > 0 && <span className="icon-badge" aria-label={t('filters.activeCount', { count: activeFilterCount })}>{activeFilterCount}</span>}
              </button>
            </span>
          </div>
          {sheetControlsOpen && <div className="search-panel" id="sheet-list-controls" aria-label={t('filters.sheetControls')}>
            <div className="pill-row" role="group" aria-label={t('filters.sortSheets')}>
              {sortOptions.map((option) => <button type="button" className="pill" key={option.value} aria-pressed={sortBy === option.value} onClick={() => setSortBy(option.value)}>{option.label}</button>)}
              <Dropdown variant="pill" align="end" aria-label={t('filters.status')} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  {ORDER_FILTERS.map((filter) => <option key={filter} value={filter}>{statusFilterLabel(filter, t)}</option>)}
                </Dropdown>
              {activeFilterCount > 0 && <button type="button" className="pill" onClick={() => { setStatusFilter('all'); setSortBy('month') }}>{t('filters.clear')}</button>}
            </div>
          </div>}

          {loading && Object.keys(dataBySheet).length === 0 ? <div className="product-grid" aria-label={t('sheet.loading')} aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => <div className="grid gap-2" key={index} aria-hidden="true"><SkeletonLine className="aspect-square w-full rounded-[28px]" /><SkeletonLine className="h-5 w-3/4" /><SkeletonLine className="h-3 w-1/2" /><SkeletonLine className="h-5 w-2/3" /></div>)}
          </div> : <div className="product-grid">
            {visibleSheets.map(({ sheet, orders, error, profit }) => {
              const sheetState = dataBySheet[sheet.id]
              const images = getPreviewImages(orders, 3)
              const unpaid = orders.filter(isOwing).length
              const sheetLoadError = error || sheetState?.error || sheetState?.loadMoreError
              const isSheetIncomplete = Boolean(!sheetLoadError && sheetState?.hasMore)
              const profitUnavailable = Boolean(sheetLoadError || isSheetIncomplete)
              const orderCountLabel = error || sheetState?.error ? t('sheet.errorShort') : sheetState?.loadMoreError ? `${t('sheets.partialOrderCount', { count: orders.length })} · ${t('sheets.loadMoreFailed')}` : isSheetIncomplete ? `${t('sheets.partialOrderCount', { count: orders.length })} · ${t('sheets.loadingMore')}` : t('sheets.orderCount', { count: orders.length })
              const profitTone = profit.amount === null ? ' unavailable' : profit.amount < 0 ? ' negative' : ''
              return (
                <button
                  type="button"
                  className="product-card"
                  key={sheet.id}
                  onClick={() => navigate(`/admin/sheets/${sheet.id}`, { state: { from: 'home' } })}
                  disabled={isSheetIncomplete}
                  aria-label={`${sheetTitle(sheet, t)} · ${orders.length} ${t('orders.orders')}`}
                  aria-busy={isSheetIncomplete}
                >
                  <span className="product-media sales">
                    <span className={`product-collage count-${Math.max(1, images.length)}`} aria-hidden="true">{images.length > 0 ? images.map((image, index) => <ProductImage key={`${sheet.id}-${index}`} src={image} alt="" />) : <ProductImage alt="" />}</span>
                    {sheet.id === currentSheetId && <span className="month-now">{t('sheets.thisMonth')}</span>}
                  </span>
                  <span className="product-title display">{sheetTitle(sheet, t)}</span>
                  <span className="product-meta">
                    {orderCountLabel}
                    {unpaid > 0 && <> · <b>{t('sheets.unpaidCount', { count: unpaid })}</b></>}
                  </span>
                  <span className="product-price display">{profitUnavailable && isSheetIncomplete ? <SkeletonLine className="h-6 w-28 rounded-md" /> : profitUnavailable ? '—' : `${baht(sheetTotal(orders), language)}`}</span>
                  <span className={`profit-chip${profitUnavailable ? ' unavailable' : profitTone}`} aria-busy={isSheetIncomplete}>
                    {profitUnavailable && isSheetIncomplete ? <SkeletonLine className="h-3 w-32 rounded-full" /> : profitUnavailable ? <>{t('sheets.profit')} —</> : <>{t(profit.amount !== null && !profit.complete ? 'sheets.partialProfit' : 'sheets.profit')} {profit.amount === null ? '—' : `${profit.amount > 0 ? '+' : ''}${baht(profit.amount, language)}`}</>}
                  </span>
                </button>
              )
            })}
            {visibleSheets.length === 0 && <p className="sheet-message">{t(sheets.length === 0 ? 'sheets.empty' : 'sheets.noMatch')}</p>}
          </div>}
          </>}
        </div>
        <div className="action-dock">
          <button type="button" className="cta cta-icon-only" aria-label={t('createOrder.open')} title={t('createOrder.open')} onClick={() => setCreateOrderOpen(true)}><Plus size={24} aria-hidden="true" /></button>
        </div>
      </div>
      <BottomNavigation />
      {createOrderOpen && <CreateOrderDialog sheet={currentSheet} imageChoices={imageChoices} defaultExchangeRate={exchangeRate} onExchangeRateChange={onExchangeRateChange} onClose={() => setCreateOrderOpen(false)} onSave={saveNewOrder} />}
      {createSheetOpen && <CreateSheetDialog onClose={() => setCreateSheetOpen(false)} onCreate={async (sheet) => { const created = await onCreateSheet(sheet); setCreateSheetOpen(false); navigate(`/admin/sheets/${created.id}`, { state: { from: 'home' } }) }} />}
    </section>
  )
}

function OrderListRow({ order, sheet, compact = false }: { order: SheetOrder; sheet: SheetDefinition; compact?: boolean }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const language = i18n.resolvedLanguage ?? 'en'
  const [previewImage, setPreviewImage] = useState<{ src?: string; alt: string } | null>(null)
  const profitTone = order.profitAmount === null ? ' unavailable' : order.profitAmount < 0 ? ' negative' : ''
  const flow = flowOf(order)
  const name = order.customerName || order.lineName
  const owed = isOwing(order) ? owedOn(order) : 0
  const openOrder = () => navigate(`/admin/sheets/${sheet.id}/orders/${order.id}`, { state: { from: 'orders' } })
  return <>
    <article className={`order-card${compact ? ' compact' : ''}`}>
      <button
        type="button"
        className="order-card-head"
        onClick={openOrder}
        aria-label={`${t('orders.open')} ${order.customerName || order.lineName} · ${t('orders.profit')}: ${order.profitAmount === null ? '—' : `${baht(order.profitAmount, language)}`}`}
      >
        <span className="order-avatar" aria-hidden="true"><LineAvatar lineName={order.lineName || order.customerName} lineUserId={order.lineUserId} size={compact ? 17 : 21} initials /></span>
        <span className="order-card-main">
          <span className="cart-title display">{name}</span>
          <span className="cart-sub">{order.lineName && order.lineName !== name && `${order.lineName} · `}{formatOrderDate(order.day, sheet, language)} · {t('detail.quantity', { count: order.quantity, unit: order.quantity === 1 ? t('detail.piece') : t('detail.pieces') })}</span>
        </span>
        <span className="order-card-total">
          <span className="cart-price display">{baht(flow.cancelled ? order.totalSales : orderMoney(order, flow).due, language)}</span>
          {order.profitAmount !== null && <span className={`profit-chip${profitTone}`}>{t('orders.profit')} {order.profitAmount > 0 ? '+' : ''}{baht(order.profitAmount, language)}</span>}
        </span>
        <span className="cart-badges order-card-badges">
          <StatusBadge type="payment" status={order.paymentStatus} label={owed > 0 ? t('pay.owes', { amount: formatMoney(owed, language) }) : undefined} />
          <StatusBadge type="shipping" status={order.shippingStatus} />
          {flow.shipOn && !flow.cancelled && stepRank(flow.step) < stepRank('shipped') && <span className="status-badge">{t('extras.sendOn', { date: formatShipOn(flow.shipOn, language) })}</span>}
        </span>
      </button>
      {!compact && order.lines.length > 0 && <ul className="order-item-list" aria-label={t('detail.items')}>
        {order.lines.map((line, index) => {
          const itemName = line.itemName || t('detail.itemNumber', { number: index + 1 })
          const unitProfit = line.profitAmount === null ? null : line.profitAmount / Math.max(1, line.quantity)
          return <li className="order-item" key={`${order.id}-${line.row || index}`}>
            <button type="button" className="order-item-photo image-preview-trigger" aria-label={`${t('detail.previewImage')}: ${itemName}`} onClick={() => setPreviewImage({ src: line.images[0], alt: itemName })}>
              <ProductImage src={line.images[0]} alt="" />
            </button>
            <button type="button" className="order-item-text" onClick={openOrder}>
              <strong>{itemName}</strong>
              <small>{t('detail.quantity', { count: line.quantity, unit: line.quantity === 1 ? t('detail.piece') : t('detail.pieces') })}</small>
              {unitProfit !== null && <small className={`order-item-profit${unitProfit < 0 ? ' negative-text' : ''}`}>{t('detail.itemProfitPerUnit')} {unitProfit > 0 ? '+' : ''}{baht(unitProfit, language)}</small>}
            </button>
            <button type="button" className="order-item-price" onClick={openOrder}>{baht(line.salePrice, language)}</button>
          </li>
        })}
      </ul>}
    </article>
    {previewImage && <ImagePreviewDialog src={previewImage.src} alt={previewImage.alt} onClose={() => setPreviewImage(null)} />}
  </>
}

type PersistOrder = (sheetId: string, order: SheetOrder, originalOrder?: SheetOrder) => Promise<{ sheetId: string; order: SheetOrder }>

function getDefaultDay(_sheet: SheetDefinition) {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function emptyDraftLine(): DraftLine {
  return {
    itemName: '', quantity: '1', salePrice: '', bankAmount: '', depositAmount: '', image: '', images: [],
    imageName: '', imageIsNew: false, attributes: [], costRMB: '', fulfillment: 'preorder',
  }
}

/** True while no item was picked or typed on a line yet. */
function isEmptyDraftLine(line: DraftLine) {
  return !line.productId && !line.manual && !line.itemName.trim() && !line.image
}

function emptyDraft(sheet: SheetDefinition, exchangeRate: number): OrderDraft {
  return {
    lineName: '', lineUserId: '', customerName: '', day: getDefaultDay(sheet), exchangeRate: String(exchangeRate),
    isCampaign: false, campaignDiscount: '', paymentStatus: '', shippingStatus: '', trackingNo: '', lines: [emptyDraftLine()],
    flow: { v: 2, step: 'ordered', depositRequired: 0, payments: [], shipMethod: 'registered', shipFee: 0, giftWrap: false, chinaShip: null, intlShip: null, postCost: null, note: '', shipOn: '', address: null, cancelled: null },
    firstPayment: '',
    firstPaymentChannel: '',
  }
}

function getDateInputValue(day: string, sheet: SheetDefinition) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day
  const numericDay = Number(day)
  if (Number.isFinite(numericDay) && numericDay >= 30000) {
    return new Date(Date.UTC(1899, 11, 30) + numericDay * 86_400_000).toISOString().slice(0, 10)
  }
  if (Number.isFinite(numericDay) && numericDay > 0 && numericDay <= 31) {
    return `${sheet.year}-${String(MONTH_INDEX[sheet.monthKey] + 1).padStart(2, '0')}-${String(numericDay).padStart(2, '0')}`
  }
  const parsed = new Date(day)
  return Number.isNaN(parsed.getTime()) ? getDefaultDay(sheet) : parsed.toISOString().slice(0, 10)
}

function draftFromOrder(order: SheetOrder, defaultExchangeRate: number, sheet: SheetDefinition): OrderDraft {
  return {
    lineName: order.lineName,
    lineUserId: order.lineUserId ?? '',
    customerName: order.customerName,
    day: getDateInputValue(order.day, sheet),
    exchangeRate: String(order.exchangeRate ?? defaultExchangeRate),
    isCampaign: order.isCampaign ?? false,
    campaignDiscount: order.campaignDiscount ? String(order.campaignDiscount) : '',
    paymentStatus: order.paymentStatus,
    shippingStatus: order.shippingStatus,
    trackingNo: order.trackingNo ?? '',
    flow: flowOf(order),
    firstPayment: '',
    firstPaymentChannel: '',
    lines: order.lines.map((line) => ({
      itemName: line.itemName,
      quantity: String(line.quantity || 1),
      salePrice: line.salePrice ? String(line.salePrice) : '',
      bankAmount: line.bankAmount ? String(line.bankAmount) : '',
      depositAmount: line.depositAmount ? String(line.depositAmount) : '',
      image: line.images[0] ?? '',
      images: [...line.images],
      imageName: line.imageName ?? '',
      imageIsNew: false,
      attributes: line.attributes,
      originalSalePrice: line.salePrice,
      originalProfitAmount: line.profitAmount,
      originalProfitPercent: line.profitPercent,
      costRMB: line.costRMB == null ? '' : String(line.costRMB),
      originalCostRMB: line.costRMB,
      originalExchangeRate: order.exchangeRate ?? defaultExchangeRate,
      productId: line.productId,
      fulfillment: line.fulfillment === 'ready' ? 'ready' : 'preorder',
      unitEstCost: line.estCost == null ? null : line.estCost / Math.max(1, line.quantity || 1),
      unitPrice: line.productId ? line.salePrice / Math.max(1, line.quantity || 1) : undefined,
    })),
  }
}

function CreateOrderDialog({
  sheet,
  imageChoices,
  initialOrder,
  prefill,
  chatAddress,
  sheetOptions,
  onSheetChange,
  reviewExtra,
  defaultExchangeRate,
  onExchangeRateChange,
  onClose,
  onSave,
}: {
  sheet: SheetDefinition
  imageChoices: ImageChoice[]
  initialOrder?: SheetOrder
  /** Starting values for a new order, such as the customer of a chat. */
  prefill?: Partial<Pick<OrderDraft, 'lineName' | 'lineUserId' | 'customerName'>>
  /** Address found in the chat; used when the customer has no saved one. */
  chatAddress?: OrderAddress | null
  /** When given, the admin can choose which sheet the new order goes to. */
  sheetOptions?: SheetDefinition[]
  onSheetChange?: (sheetId: string) => void
  /** Extra controls shown in the review step. */
  reviewExtra?: ReactNode
  defaultExchangeRate: number
  onExchangeRateChange: (value: number) => void
  onClose: () => void
  onSave: (draft: OrderDraft) => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  const [draft, setDraft] = useState(() => initialOrder ? draftFromOrder(initialOrder, defaultExchangeRate, sheet) : { ...emptyDraft(sheet, defaultExchangeRate), ...prefill })
  const initialDraftSnapshot = useRef(JSON.stringify(draft))
  const dialogRef = useRef<HTMLElement | null>(null)
  const [openPicker, setOpenPicker] = useState<number | null>(null)
  const [lineQueries, setLineQueries] = useState<Record<number, string>>({})
  const { contacts } = useLineContacts()
  const [accountQuery, setAccountQuery] = useState('')
  const [accountError, setAccountError] = useState(false)
  const [itemError, setItemError] = useState(false)
  const { products: stockProducts, loading: stockLoading } = useProducts()
  const isCreate = !initialOrder
  const accountLocked = Boolean(prefill?.lineName)
  const [imageQuery, setImageQuery] = useState('')
  const [imageError, setImageError] = useState('')
  const [uploadingImageIndex, setUploadingImageIndex] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [currentStep, setCurrentStep] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)
  // Panels: 0 customer, 1 items, 2 money and delivery. A new order shows the first two together; an edit opens any of them.
  const steps = isCreate
    ? [{ label: t('orderForm.stepCustomerItems'), panels: [0, 1] }, { label: t('orderForm.stepMoney'), panels: [2] }]
    : [{ label: t('createOrder.stepInfo'), panels: [0] }, { label: t('createOrder.stepItems'), panels: [1] }, { label: t('orderForm.stepMoney'), panels: [2] }]
  const lastStep = steps.length - 1
  const isShown = (panel: number) => steps[currentStep].panels.includes(panel)
  const exchangeRate = Number(draft.exchangeRate) || defaultExchangeRate
  const grossSales = draft.lines.reduce((sum, line) => sum + (Number(line.salePrice) || 0), 0)
  const campaignDiscount = Math.min(grossSales, Math.max(0, Number(draft.campaignDiscount) || 0))
  const netSales = Math.max(0, grossSales - campaignDiscount)
  const shipFee = draft.flow.shipMethod === 'grab' ? 0 : draft.flow.shipFee
  const amountPaid = draft.flow.payments.reduce((sum, payment) => sum + payment.amount, 0) + (Number(draft.firstPayment) || 0)
  const orderDepositDue = Math.max(0, netSales + shipFee - amountPaid)
  const updateFlow = (change: Partial<OrderFlow>) => setDraft((current) => ({ ...current, flow: { ...current.flow, ...change } }))
  const savedAddress = contacts.find((contact) => contact.lineUserId && contact.lineUserId === draft.lineUserId)?.address
  const contactAddress = savedAddress?.text ? savedAddress : chatAddress
  // A new order starts with the customer's last delivery address, or the one they typed in the chat.
  useEffect(() => {
    if (isCreate && contactAddress?.text) setDraft((current) => current.flow.address ? current : { ...current, flow: { ...current.flow, address: contactAddress } })
  }, [contactAddress, isCreate])

  const updateField = <K extends keyof OrderDraft>(key: K, value: OrderDraft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const updateLine = (index: number, key: keyof DraftLine, value: string) => {
    setDraft((current) => ({
      ...current,
      paymentStatus: key === 'salePrice' || key === 'bankAmount' || key === 'quantity' ? '' : current.paymentStatus,
      lines: current.lines.map((line, lineIndex) => {
        if (lineIndex !== index) return line
        if (key === 'quantity' && line.unitPrice !== undefined) return { ...line, quantity: value, salePrice: String(line.unitPrice * (Number(value) || 1)) }
        if (key === 'salePrice') return { ...line, salePrice: value, unitPrice: undefined }
        return { ...line, [key]: value }
      }),
    }))
  }

  const pickProduct = (index: number, product: StockProduct, mode: 'ready' | 'preorder') => {
    // A product saved without a price leaves the field empty, so the form asks for one instead of selling at ฿0.
    const unitPrice = (mode === 'ready' ? product.price : product.preorderPrice) || undefined
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line, lineIndex) => lineIndex === index ? {
        ...line,
        itemName: product.name,
        image: product.image,
        images: product.image ? [product.image] : [],
        imageName: '',
        imageIsNew: false,
        unitPrice,
        productId: product.id,
        fulfillment: mode,
        salePrice: unitPrice === undefined ? '' : String(unitPrice * (Number(line.quantity) || 1)),
        costRMB: '',
        unitEstCost: mode === 'preorder' ? product.preorderEstCost : null,
      } : line),
    }))
    setLineQueries((current) => ({ ...current, [index]: '' }))
  }
  const resetLine = (index: number) => setDraft((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...emptyDraftLine(), quantity: line.quantity } : line) }))
  const typeNewItem = (index: number, name: string) => setDraft((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, manual: true, itemName: name.trim() } : line) }))

  const handleFile = async (index: number, file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setImageError(t('createOrder.imageTypeError'))
      return
    }
    setUploadingImageIndex(index)
    setImageError('')
    try {
      const image = await imageToDataUrl(file)
      setDraft((current) => ({ ...current, lines: current.lines.map((line, lineIndex) => lineIndex === index ? { ...line, image, images: [image], imageName: '', imageIsNew: true } : line) }))
    } catch {
      setImageError(t('createOrder.imageReadError'))
    } finally {
      setUploadingImageIndex(null)
    }
  }

  const requestClose = async () => {
    if (saving) return
    if (JSON.stringify(draft) !== initialDraftSnapshot.current && !await confirmDiscard(t('createOrder.discardUnsaved'))) return
    onClose()
  }
  useDialogAccessibility(dialogRef, requestClose)
  const filteredImages = imageChoices.filter((choice) => `${choice.label} ${choice.itemName}`.toLocaleLowerCase().includes(imageQuery.toLocaleLowerCase()))

  const validatePanel = (panel: number) => {
    if (isCreate && panel === 0 && !draft.lineName.trim()) {
      setAccountError(true)
      formRef.current?.querySelector<HTMLInputElement>('#order-line-name')?.focus()
      return false
    }
    const activePanel = formRef.current?.querySelector<HTMLElement>(`[data-order-step="${panel}"]`)
    // Imported orders may have unnamed lines, so only lines added here must have an item.
    const missingItem = panel === 1 ? draft.lines.findIndex((line) => line.originalSalePrice === undefined && isEmptyDraftLine(line)) : -1
    if (missingItem >= 0) {
      setItemError(true)
      activePanel?.querySelectorAll<HTMLElement>('.draft-line-card')[missingItem]?.querySelector<HTMLInputElement>('.line-finder-search input')?.focus()
      return false
    }
    const firstInvalid = activePanel?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(':invalid')
    if (!firstInvalid) return true
    firstInvalid.reportValidity()
    firstInvalid.focus()
    return false
  }
  const validateCurrentStep = () => steps[currentStep].panels.every(validatePanel)

  const goToStep = (step: number) => {
    if (step < currentStep) {
      // An edit can be saved from any step, so a step is checked before it is left.
      if (!isCreate && !validateCurrentStep()) return
      setCurrentStep(step)
      formRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (step > currentStep && (step === currentStep + 1 || !isCreate) && validateCurrentStep()) {
      setCurrentStep(step)
      window.requestAnimationFrame(() => formRef.current?.scrollTo({ top: 0, behavior: 'smooth' }))
    }
  }

  const goToNextStep = () => {
    if (currentStep < lastStep) goToStep(currentStep + 1)
  }

  const submit = async (event?: React.FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    if (saving || (isCreate && currentStep !== lastStep) || !validateCurrentStep()) return
    setSaving(true)
    setSaveError('')
    try {
      // A new order is dated when it is created and is named after the LINE account.
      await onSave(isCreate ? { ...draft, customerName: draft.customerName.trim() || draft.lineName.trim(), day: getDefaultDay(sheet) } : draft)
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : t('createOrder.saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <section className="create-order-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="create-order-heading">
        <header className="modal-header">
          <div>
            <p>{sheetTitle(sheet, t)}</p>
            <h2 id="create-order-heading" tabIndex={-1}>{t(initialOrder ? 'createOrder.editTitle' : 'createOrder.title')}</h2>
          </div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={requestClose} aria-label={t('createOrder.close')}><X size={20} /></button>
        </header>

        <form className="order-form" ref={formRef} onSubmit={submit}>
          <nav className="order-stepper" aria-label={t('createOrder.stepProgress', { current: currentStep + 1, total: steps.length })}>
            <ol style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
              {steps.map(({ label }, index) => (
                <li className={index === currentStep ? 'current' : isCreate && index < currentStep ? 'complete' : ''} key={label}>
                  <button type="button" onClick={() => goToStep(index)} disabled={index === currentStep || (isCreate && index > currentStep)} aria-current={index === currentStep ? 'step' : undefined}>
                    <span className="order-step-number">{isCreate && index < currentStep ? <Check size={13} /> : index + 1}</span>
                    <span className="order-step-label">{label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <fieldset className="order-step-panel" data-order-step="0" disabled={!isShown(0)} hidden={!isShown(0)}>
          <div className="form-section-heading form-section-heading-first"><h3>{t('createOrder.orderInfo')}</h3><span>{t('createOrder.requiredFieldsNote')}</span></div>
          {sheetOptions && onSheetChange && <label className="order-sheet-field">{t('createOrder.sheet')}<Dropdown className="field-trigger" value={sheet.id} onChange={(event) => onSheetChange(event.target.value)}>{sheetOptions.map((option) => <option key={option.id} value={option.id}>{sheetTitle(option, t)}</option>)}</Dropdown></label>}
          {isCreate ? <div className="field-block line-account-field">
            <span className="field-label">{t('createOrder.lineAccount')} <span className="required-star">*</span></span>
            {draft.lineName ? <div className="line-account-chip">
              <span className="order-avatar" aria-hidden="true"><LineAvatar lineName={draft.lineName} lineUserId={draft.lineUserId} /></span>
              <strong>{draft.lineName}</strong>
              {!accountLocked && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setDraft((current) => ({ ...current, lineName: '', lineUserId: '', flow: { ...current.flow, address: null } })); setAccountQuery('') }}>{t('createOrder.changeAccount')}</button>}
            </div> : <LineNameField
              id="order-line-name"
              value={accountQuery}
              placeholder={t('createOrder.accountSearch')}
              newLabel={(name) => t('createOrder.useNewLine', { name })}
              onChange={(value) => { setAccountQuery(value); setAccountError(false) }}
              onPick={(contact) => { setDraft((current) => ({ ...current, lineName: contact.displayName, lineUserId: contact.lineUserId.startsWith('sheet:') ? '' : contact.lineUserId })); setAccountError(false) }}
              onPickNew={(name) => { setDraft((current) => ({ ...current, lineName: name, lineUserId: '' })); setAccountError(false) }}
            />}
            {accountError && <p className="form-error" role="alert">{t('createOrder.accountRequired')}</p>}
          </div> : <>
          <div className="form-grid two-columns">
              <div>
                <label className="field-label" htmlFor="order-line-name">{t('detail.lineName')}</label>
                <LineNameField
                  id="order-line-name"
                  value={draft.lineName}
                  placeholder={t('createOrder.linePlaceholder')}
                  newLabel={(name) => t('createOrder.useNewLine', { name })}
                  onChange={(value) => { updateField('lineName', value); updateField('lineUserId', '') }}
                  onPick={(contact) => { updateField('lineName', contact.displayName); updateField('lineUserId', contact.lineUserId.startsWith('sheet:') ? '' : contact.lineUserId); if (!draft.customerName.trim()) updateField('customerName', contact.displayName) }}
                />
              </div>
              <label><span className="field-label">{t('detail.customer')} <span className="required-star">*</span></span><input value={draft.customerName} onChange={(event) => updateField('customerName', event.target.value)} required placeholder={t('createOrder.customerPlaceholder')} /></label>
            </div>
            <label className="day-field"><span className="field-label">{t('createOrder.day')} <span className="required-star">*</span></span><input type="date" value={draft.day} onChange={(event) => updateField('day', event.target.value)} required /></label>
  
            <div className="exchange-rate-field">
              <label><span className="field-label">{t('createOrder.exchangeRate')} <span className="required-star">*</span></span><NumericInput minValue={0.01} value={draft.exchangeRate} onValueChange={(value) => { updateField('exchangeRate', value); const nextRate = Number(value); if (nextRate > 0) onExchangeRateChange(nextRate) }} required /></label>
              <small>{t('createOrder.exchangeRateHint')}</small>
            </div>
          </>}
          </fieldset>

          <fieldset className="order-step-panel" data-order-step="1" disabled={!isShown(1)} hidden={!isShown(1)}>
          <div className="form-section-heading"><h3>{t('detail.items')}</h3>{imageChoices.length > 0 && <span>{t('createOrder.monthOnlyImages', { month: sheetTitle(sheet, t) })}</span>}</div>

          {draft.lines.map((line, index) => {
            const fromStock = line.fulfillment === 'ready' && Boolean(line.productId)
            const costRequired = line.fulfillment === 'ready' && !line.productId
            const showCost = costRequired || (line.fulfillment === 'preorder' && (Boolean(line.costRMB.trim()) || !isCreate && draft.flow.step !== 'ordered'))
            const price = Number(line.salePrice) || 0
            const costRMB = Number(line.costRMB) || 0
            const costTHB = costRMB * exchangeRate * (Number(line.quantity) || 1)
            const estCost = line.fulfillment === 'preorder' && line.unitEstCost != null ? line.unitEstCost * (Number(line.quantity) || 1) : null
            const previewProfit = line.costRMB.trim() && line.salePrice.trim() ? price - costTHB : estCost !== null && line.salePrice.trim() ? price - estCost : null
            return (
              <section className="draft-line-card" key={index}>
                <div className="draft-line-heading"><strong>{t('createOrder.itemNumber', { number: index + 1 })}</strong>{draft.lines.length > 1 && <button type="button" className="remove-line" onClick={() => setDraft((current) => ({ ...current, paymentStatus: '', lines: current.lines.filter((_, lineIndex) => lineIndex !== index) }))}>{t('createOrder.remove')}</button>}</div>
                {(() => {
                  if (isEmptyDraftLine(line)) {
                    const query = lineQueries[index] ?? ''
                    const key = query.trim().toLocaleLowerCase()
                    const matches = stockProducts.filter((product) => !key || product.name.toLocaleLowerCase().includes(key)).sort((a, b) => a.name.localeCompare(b.name, 'th')).slice(0, 30)
                    return <div className="line-finder">
                      <label className="search-field line-finder-search">
                        <Search size={18} aria-hidden="true" />
                        <span className="sr-only">{t('orderForm.findItem')}</span>
                        <input value={query} onChange={(event) => setLineQueries((current) => ({ ...current, [index]: event.target.value }))} placeholder={t('orderForm.findItem')} />
                      </label>
                      <ul className="line-finder-list">
                        {matches.map((product) => (
                          <li key={product.id}>
                            <span className="line-finder-photo"><ProductImage src={product.image} alt="" /></span>
                            <strong>{product.name}</strong>
                            <span className="line-finder-picks">
                              {product.isReady && <button type="button" className="pick ready" disabled={product.stock <= 0} onClick={() => pickProduct(index, product, 'ready')}><Package size={14} aria-hidden="true" /><span>{t('fulfillment.ready')} ฿{formatMoney(product.price, language)}</span><small>{product.stock <= 0 ? t('stock.soldOut') : t('stock.inStock', { count: product.stock })}</small></button>}
                              {product.isPreorder && <button type="button" className="pick preorder" onClick={() => pickProduct(index, product, 'preorder')}><Clock3 size={14} aria-hidden="true" /><span>{t('fulfillment.preorder')} ฿{formatMoney(product.preorderPrice ?? 0, language)}</span></button>}
                            </span>
                          </li>
                        ))}
                        {stockLoading && <li className="line-finder-empty"><LoaderCircle size={16} className="animate-spin" /></li>}
                        {!stockLoading && matches.length === 0 && <li className="line-finder-empty">{stockProducts.length ? t('stock.noMatch') : t('createOrder.noStock')}</li>}
                      </ul>
                      <button type="button" className="line-finder-new" onClick={() => typeNewItem(index, query)}><Plus size={16} aria-hidden="true" />{query.trim() ? t('orderForm.newItemNamed', { name: query.trim() }) : t('orderForm.newItem')}</button>
                      {itemError && line.originalSalePrice === undefined && <p className="form-error" role="alert">{t(draft.lines.length > 1 ? 'orderForm.itemRequiredOrRemove' : 'orderForm.itemRequired')}</p>}
                    </div>
                  }
                  if (line.productId) {
                    return <div className="line-picked">
                      <span className="line-picked-photo"><ProductImage src={line.image} alt="" /></span>
                      <span className="line-picked-body">
                        <strong>{line.itemName}</strong>
                        <span className={`fulfillment-tag ${line.fulfillment}`}>{t(`fulfillment.${line.fulfillment}`)}</span>
                      </span>
                      <button type="button" className="btn btn-ghost btn-sm line-picked-change" onClick={() => resetLine(index)}>{t('orderForm.changeItem')}</button>
                      <div className="form-grid two-columns line-picked-fields">
                        <label><span className="field-label">{t('createOrder.price')}</span><NumericInput minValue={0} value={line.salePrice} onValueChange={(value) => updateLine(index, 'salePrice', value)} required /></label>
                        <div className="field-block"><span className="field-label">{t('createOrder.quantity')}</span><QuantityStepper label={t('createOrder.quantity')} value={line.quantity} onChange={(value) => updateLine(index, 'quantity', value)} /></div>
                      </div>
                    </div>
                  }
                  return <>
                    <div className="draft-item-main">
                      <div className="draft-item-photo"><ProductImage src={line.image} alt={line.itemName || t('createOrder.selectedImage')} /></div>
                      <div className="draft-item-fields">
                        <label><span className="field-label">{t('createOrder.itemName')} <span className="required-star">*</span></span><input value={line.itemName} onChange={(event) => updateLine(index, 'itemName', event.target.value)} required autoFocus={isCreate && line.manual && !line.itemName} /></label>
                        <div className="form-grid two-columns">
                          <label><span className="field-label">{t('createOrder.price')} <span className="required-star">*</span></span><NumericInput minValue={0} value={line.salePrice} onValueChange={(value) => updateLine(index, 'salePrice', value)} required /></label>
                          <div className="field-block"><span className="field-label">{t('createOrder.quantity')} <span className="required-star">*</span></span><QuantityStepper label={t('createOrder.quantity')} value={line.quantity} onChange={(value) => updateLine(index, 'quantity', value)} /></div>
                        </div>
                      </div>
                    </div>
                    <div className="image-source-row line-photo-actions">
                      <label className="upload-image-button btn btn-ghost btn-sm">
                        {uploadingImageIndex === index ? <LoaderCircle size={16} className="animate-spin" /> : <ImagePlus size={16} />} {uploadingImageIndex === index ? t('createOrder.preparingImage') : t('createOrder.uploadPhoto')}
                        <input type="file" accept="image/*" disabled={uploadingImageIndex === index} onChange={(event) => void handleFile(index, event.target.files?.[0])} />
                      </label>
                      {imageChoices.length > 0 && <button type="button" className="choose-month-image btn btn-ghost btn-sm" onClick={() => { setOpenPicker(openPicker === index ? null : index); setImageQuery('') }} disabled={uploadingImageIndex === index}>{t('createOrder.chooseMonthImage')}</button>}
                      {line.image && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft((current) => ({ ...current, lines: current.lines.map((item, lineIndex) => lineIndex === index ? { ...item, image: '', images: [], imageName: '', imageIsNew: false } : item) }))}>{t('createOrder.removeImage')}</button>}
                      {isCreate && <button type="button" className="btn btn-ghost btn-sm" onClick={() => resetLine(index)}><Search size={15} />{t('orderForm.pickFromStock')}</button>}
                    </div>
                    {openPicker === index && <div className="month-image-picker">
                      <input value={imageQuery} onChange={(event) => setImageQuery(event.target.value)} placeholder={t('createOrder.filterMonthImages')} aria-label={t('createOrder.filterMonthImages')} />
                      <div className="month-image-grid">
                        {filteredImages.map((choice) => <button type="button" key={choice.url} title={`${choice.label} · ${baht(choice.salePrice, language)}`} onClick={() => { setDraft((current) => ({ ...current, lines: current.lines.map((currentLine, lineIndex) => lineIndex === index ? { ...currentLine, image: choice.url, images: [choice.url], imageName: '', imageIsNew: false, itemName: choice.itemName || currentLine.itemName, salePrice: choice.salePrice > 0 ? String(choice.salePrice) : currentLine.salePrice } : currentLine) })); setOpenPicker(null) }}><img src={choice.url} alt={choice.label} /><span>{choice.itemName || choice.label}<small>{baht(choice.salePrice, language)}</small></span></button>)}
                        {filteredImages.length === 0 && <span className="picker-empty">{t('createOrder.noMonthImages')}</span>}
                      </div>
                    </div>}
                    <div className="segmented line-type" role="radiogroup" aria-label={t('fulfillment.label')}>
                      {(['preorder', 'ready'] as const).map((value) => (
                        <button type="button" role="radio" key={value} aria-checked={line.fulfillment === value} className={line.fulfillment === value ? 'on' : ''} onClick={() => setDraft((current) => ({ ...current, lines: current.lines.map((item, lineIndex) => lineIndex === index ? { ...item, fulfillment: value } : item) }))}>
                          {value === 'ready' ? <Package size={15} aria-hidden="true" /> : <Clock3 size={15} aria-hidden="true" />}{t(`fulfillment.${value}`)}
                        </button>
                      ))}
                    </div>
                  </>
                })()}
                {showCost && <div className="form-grid two-columns financial-fields">
                  <label><span className="field-label">{t('createOrder.costRMB')} {costRequired && <span className="required-star">*</span>}</span><NumericInput minValue={0} value={line.costRMB} onValueChange={(value) => updateLine(index, 'costRMB', value)} required={costRequired} /></label>
                </div>}
                {(line.productId || line.manual || line.itemName.trim() || line.image) && <div className="line-calculation-summary">
                  {fromStock && <span>{t('orderForm.costFromStock')}</span>}
                  {line.costRMB.trim() && <span>{t('createOrder.costTHBPreview')} <strong>{baht(costTHB, language)}</strong></span>}
                  {previewProfit !== null && <span>{t(line.costRMB.trim() ? 'createOrder.estimatedProfit' : 'orderForm.roughProfit')} <strong className={previewProfit < 0 ? 'negative-text' : 'positive-text'}>{baht(previewProfit, language)}</strong></span>}
                  {line.fulfillment === 'preorder' && !line.costRMB.trim() && <span>{t('orderForm.costLater')}</span>}
                </div>}
              </section>
            )
          })}
          <button type="button" className="add-line-button" onClick={() => { setItemError(false); setDraft((current) => ({ ...current, paymentStatus: '', lines: [...current.lines, emptyDraftLine()] })) }}><Plus size={15} /> {t('createOrder.addItem')}</button>
          {imageError && <p className="form-error" role="alert">{imageError}</p>}
          </fieldset>

          <fieldset className="order-step-panel" data-order-step="2" disabled={!isShown(2)} hidden={!isShown(2)}>
          {isCreate && <section className="campaign-form-card order-recap">
            <h3 className="form-card-title">{t('orderForm.recap')}</h3>
            <ul>{draft.lines.map((line, index) => <li key={index}><span className="order-recap-photo"><ProductImage src={line.image} alt="" /></span><span>{line.itemName || t('createOrder.itemNumber', { number: index + 1 })} × {line.quantity}<small>{t(`fulfillment.${line.fulfillment}`)}</small></span><strong>{baht(Number(line.salePrice) || 0, language)}</strong></li>)}</ul>
          </section>}
          <div className="form-section-heading"><h3>{t('orderForm.moneyShipping')}</h3><span>{t('orderForm.moneyHint')}</span></div>
          <section className="campaign-form-card order-money-form">
            <label className="campaign-discount-field">
              <span className="field-label">{t('pay.discount')}</span>
              <span className="campaign-discount-control"><NumericInput className="input input-bordered campaign-discount-input" minValue={0} maxValue={grossSales} value={draft.campaignDiscount} onValueChange={(value) => updateField('campaignDiscount', value)} /></span>
            </label>
            <div className="form-grid two-columns">
              <label><span className="field-label">{t('pay.depositRequired')}</span><NumericInput minValue={0} value={draft.flow.depositRequired ? String(draft.flow.depositRequired) : ''} onValueChange={(value) => updateFlow({ depositRequired: Number(value) || 0 })} placeholder={t('orderForm.noDeposit')} /></label>
              {isCreate && <label><span className="field-label">{t('orderForm.firstPayment')}</span><NumericInput minValue={0} value={draft.firstPayment} onValueChange={(value) => updateField('firstPayment', value)} placeholder="0" /></label>}
              {isCreate && Number(draft.firstPayment) > 0 && <div className="step-field"><span className="field-label">{t('pay.channel')}</span><ChannelPicker value={draft.firstPaymentChannel} onChange={(value) => updateField('firstPaymentChannel', value)} /></div>}
            </div>
          </section>
          <section className="campaign-form-card">
            <h3 className="form-card-title">{t('ship.label')}</h3>
            <ShipMethodPicker method={draft.flow.shipMethod} fee={String(draft.flow.shipFee)} onChange={(method, fee) => updateFlow({ shipMethod: method, shipFee: method === 'grab' ? 0 : Number(fee) || 0 })} />
            <label className="check-row"><input type="checkbox" checked={draft.flow.giftWrap} onChange={(event) => updateFlow({ giftWrap: event.target.checked })} />{t('gift.label')}<small>{t('gift.free')}</small></label>
          </section>
          <section className="campaign-form-card">
            <h3 className="form-card-title">{t('address.title')}</h3>
            <AddressFields required={false} value={draft.flow.address ?? { name: '', phone: '', text: '' }} onChange={(address) => updateFlow({ address: address.name || address.phone || address.text ? address : null })} />
            <small className="image-source-hint">{t('orderForm.addressLater')}</small>
          </section>
          <section className="campaign-form-card address-fields">
            <h3 className="form-card-title">{t('extras.title')}</h3>
            <label><span className="field-label">{t('extras.shipOn')}</span><input type="date" value={draft.flow.shipOn} onChange={(event) => updateFlow({ shipOn: event.target.value })} /></label>
            <label><span className="field-label">{t('extras.note')}</span><textarea value={draft.flow.note} rows={2} maxLength={1000} placeholder={t('extras.notePlaceholder')} onChange={(event) => updateFlow({ note: event.target.value })} /></label>
          </section>
          <section className="campaign-form-card">
            <div className="campaign-net-total"><span>{t('pay.items')}</span><strong>{baht(grossSales, language)}</strong></div>
            {campaignDiscount > 0 && <div className="campaign-net-total"><span>{t('pay.discount')}</span><strong>−{baht(campaignDiscount, language)}</strong></div>}
            <div className="campaign-net-total"><span>{t(`ship.${draft.flow.shipMethod}`)}</span><strong>{baht(shipFee, language)}</strong></div>
            <div className="campaign-net-total campaign-final-total"><span>{t('pay.total')}</span><strong>{baht(netSales + shipFee, language)}</strong></div>
            <div className="campaign-net-total"><span>{t('pay.outstanding')}</span><strong>{baht(orderDepositDue, language)}</strong></div>
          </section>

          {reviewExtra}
          {saveError && <p className="form-error" role="alert">{saveError}</p>}
          </fieldset>

          <footer className="modal-actions order-modal-actions">
            <div className="form-total-summary">
              <span>{t('pay.total')}</span>
              <strong>{baht(netSales + shipFee, language)}</strong>
              <small>{t('createOrder.orderDepositDue')}: {baht(orderDepositDue, language)}</small>
            </div>
            <div className={`order-step-actions${!isCreate || currentStep === 0 ? ' two-actions' : ''}`}>
              {isCreate && currentStep > 0 && <button type="button" className="back-order-button btn btn-ghost" onClick={() => goToStep(currentStep - 1)} disabled={saving}><ChevronLeft size={15} />{t('createOrder.back')}</button>}
              {isCreate && currentStep < lastStep
                ? <button key="next-step" type="button" className="save-order-button btn btn-primary" onClick={goToNextStep} disabled={saving}>{t('createOrder.next')}<ChevronRight size={15} /></button>
                : <button key="submit-order" type="button" className="save-order-button btn btn-primary" disabled={saving} onClick={() => void submit()}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />} {saving ? t('createOrder.saving') : t(initialOrder ? 'createOrder.update' : 'createOrder.create')}</button>}
            </div>
          </footer>
        </form>
      </section>
    </div>
  )
}

function QuantityStepper({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const { t } = useTranslation()
  const current = Math.max(1, Number(value) || 1)
  return (
    <span className="qty-stepper">
      <button type="button" aria-label={t('createOrder.decrease')} onClick={() => onChange(String(Math.max(1, current - 1)))} disabled={current <= 1}><Minus size={18} strokeWidth={3} /></button>
      <NumericInput integer minValue={1} value={value} onValueChange={onChange} aria-label={label} required />
      <button type="button" aria-label={t('createOrder.increase')} onClick={() => onChange(String(current + 1))}><Plus size={18} strokeWidth={3} /></button>
    </span>
  )
}

function MonthlyExpensesSection({ expenses, onChange }: { expenses: MonthlyExpense[]; onChange: (expenses: MonthlyExpense[]) => void }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'en'
  const total = expenses.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0)
  const update = (id: string, key: keyof MonthlyExpense, value: string | number) => onChange(expenses.map((expense) => expense.id === id ? { ...expense, [key]: value } : expense))
  const add = () => onChange([...expenses, { id: `expense-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, category: 'shipping', description: '', amount: 0 }])

  return (
    <section className="monthly-expenses-section">
      <div className="monthly-expenses-heading"><span>{t('expenses.note')}</span><strong>{baht(total, language)}</strong></div>
      <div className="monthly-expenses-list">
        {expenses.map((expense) => (
          <div className="monthly-expense-row" key={expense.id}>
            <div className="monthly-expense-fields">
              <Dropdown className="field-trigger" aria-label={t('expenses.category')} value={expense.category} onChange={(event) => update(expense.id, 'category', event.target.value)}>
                <option value="shipping">{t('expenses.shipping')}</option><option value="packaging">{t('expenses.packaging')}</option><option value="ads">{t('expenses.ads')}</option><option value="other">{t('expenses.other')}</option>
              </Dropdown>
              <input type="text" aria-label={t('expenses.description')} placeholder={t('expenses.description')} value={expense.description} onChange={(event) => update(expense.id, 'description', event.target.value)} />
              <NumericInput minValue={0} aria-label={t('expenses.amount')} value={String(expense.amount)} onValueChange={(value) => update(expense.id, 'amount', Number(value) || 0)} />
            </div>
            <button type="button" className="expense-remove" onClick={() => onChange(expenses.filter((item) => item.id !== expense.id))} aria-label={t('expenses.remove')}><X size={15} /></button>
          </div>
        ))}
        {expenses.length === 0 && <div className="expenses-empty-state"><span className="expenses-empty-icon"><Receipt size={19} /></span><p className="expenses-empty">{t('expenses.empty')}</p></div>}
      </div>
      <button type="button" className="expense-add-button" onClick={add}><Plus size={14} /> {t('expenses.add')}</button>
    </section>
  )
}

function MonthlyExpensesDialog({ sheetName, expenses, onClose, onSave }: { sheetName: string; expenses: MonthlyExpense[]; onClose: () => void; onSave: (expenses: MonthlyExpense[]) => void }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(() => expenses.map((expense) => ({ ...expense })))
  const dialogRef = useRef<HTMLElement | null>(null)
  const isDirty = JSON.stringify(draft) !== JSON.stringify(expenses)
  const requestClose = async () => {
    if (isDirty && !await confirmDiscard(t('expenses.discardUnsaved'))) return
    onClose()
  }
  useDialogAccessibility(dialogRef, requestClose)

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) requestClose() }}>
      <section className="create-order-modal monthly-expenses-modal" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="monthly-expenses-heading">
        <header className="modal-header">
          <div><p>{sheetName}</p><h2 id="monthly-expenses-heading" tabIndex={-1}>{t('expenses.title')}</h2><small className="modal-subtitle">{t('expenses.savePrompt')}</small></div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={requestClose} aria-label={t('expenses.close')}><X size={20} /></button>
        </header>
        <div className="monthly-expenses-modal-body"><MonthlyExpensesSection expenses={draft} onChange={setDraft} /></div>
        <footer className="modal-actions expense-modal-actions">
          <button type="button" className="save-order-button btn btn-primary" onClick={() => { onSave(draft); onClose() }} disabled={!isDirty}><Check size={15} />{t('expenses.save')}</button>
        </footer>
      </section>
    </div>
  )
}

type OrderListView = { query: string; searchOpen: boolean; compactList: boolean; statusFilter: string; sortBy: string; visibleCount: number }

/** How each visited order list was left, by history entry, so going back from an order returns to the same place. */
const orderListViews = new Map<string, OrderListView>()
const orderListScroll = new Map<string, number>()

function SheetOrdersPage({
  sheet,
  sheetData,
  loading,
  onRefresh,
  onCreateOrder,
  monthlyExpenses,
  onSaveMonthlyExpenses,
  exchangeRate,
  onExchangeRateChange,
  onLoadMoreData,
  onExportMonthlyReport,
  exportingReport,
  exportMessage,
}: {
  sheet: SheetDefinition
  sheetData?: SheetDataState
  loading: boolean
  onRefresh: () => void
  onCreateOrder: (sheetId: string, draft: OrderDraft, originalOrder?: SheetOrder) => Promise<{ sheetId: string; order: SheetOrder }>
  monthlyExpenses: MonthlyExpense[]
  onSaveMonthlyExpenses: (sheetId: string, expenses: MonthlyExpense[]) => void
  exchangeRate: number
  onExchangeRateChange: (value: number) => void
  onLoadMoreData: (sheetId: string) => void
  onExportMonthlyReport: (sheetId: string) => void
  exportingReport: boolean
  exportMessage: string
}) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const cameFromHome = (location.state as { from?: string } | null)?.from === 'home'
  const language = i18n.resolvedLanguage ?? 'en'
  const scrollRootRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const pullDistance = usePullToRefresh(scrollRootRef, loading, onRefresh)
  const [savedView] = useState(() => orderListViews.get(location.key))
  const [query, setQuery] = useState(savedView?.query ?? '')
  const [searchOpen, setSearchOpen] = useState(savedView?.searchOpen ?? false)
  const [compactList, setCompactList] = useState(savedView?.compactList ?? false)
  const [statusFilter, setStatusFilter] = useState(savedView?.statusFilter ?? 'all')
  const [sortBy, setSortBy] = useState(savedView?.sortBy ?? 'newest')
  const [visibleCount, setVisibleCount] = useState(savedView?.visibleCount ?? 10)
  useEffect(() => {
    orderListViews.set(location.key, { query, searchOpen, compactList, statusFilter, sortBy, visibleCount })
  }, [location.key, query, searchOpen, compactList, statusFilter, sortBy, visibleCount])
  useLayoutEffect(() => {
    const scrollTop = orderListScroll.get(location.key)
    if (scrollTop && scrollRootRef.current) scrollRootRef.current.scrollTop = scrollTop
  }, [location.key])
  const [createOpen, setCreateOpen] = useState(false)
  const [expensesOpen, setExpensesOpen] = useState(false)
  const orders = sheetData?.orders ?? EMPTY_ORDERS
  const expenseTotal = monthlyExpenses.reduce((sum, expense) => sum + expense.amount, 0)
  const totalProfit = getProfitSummary(orders, expenseTotal)

  const sortedOrders = useMemo(() => {
    const matching = orders.filter((order) => {
      return orderMatchesQuery(order, query) && orderMatchesStatus(order, statusFilter)
    })
    return matching.sort((a, b) => {
      if (sortBy === 'sales-asc') return a.totalSales - b.totalSales
      if (sortBy === 'status') return `${a.paymentStatus}-${a.shippingStatus}`.localeCompare(`${b.paymentStatus}-${b.shippingStatus}`)
      if (sortBy === 'oldest') return getOrderSortTimestamp(a, sheet) - getOrderSortTimestamp(b, sheet) || a.sheetRow - b.sheetRow
      if (sortBy === 'newest') return getOrderSortTimestamp(b, sheet) - getOrderSortTimestamp(a, sheet) || b.sheetRow - a.sheetRow
      return b.totalSales - a.totalSales
    })
  }, [orders, query, sheet, sortBy, statusFilter])
  const visibleOrders = sortedOrders.slice(0, visibleCount)
  const hasMoreInMemory = visibleOrders.length < sortedOrders.length
  const hasMore = hasMoreInMemory || Boolean(sheetData?.hasMore)

  useEffect(() => {
    const root = scrollRootRef.current
    const sentinel = sentinelRef.current
    if (!root || !sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      if (visibleCount < sortedOrders.length) setVisibleCount((count) => Math.min(count + 10, sortedOrders.length))
      else if (sheetData?.hasMore && !sheetData.loadingMore && !sheetData.loadMoreError) onLoadMoreData(sheet.id)
    }, { root, rootMargin: '140px' })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, sortedOrders.length, visibleCount, sheetData?.hasMore, sheetData?.loadingMore, sheetData?.loadMoreError, onLoadMoreData, sheet.id])

  const updateQuery = (value: string) => { setQuery(value); setVisibleCount(10) }
  const updateStatus = (value: string) => { setStatusFilter(value); setVisibleCount(10) }
  const updateSort = (value: string) => { setSortBy(value); setVisibleCount(10) }

  const imageChoices = useMemo(() => getImageChoices(orders, t), [orders, t])

  const saveOrder = async (draft: OrderDraft) => {
    const saved = await onCreateOrder(sheet.id, draft)
    setCreateOpen(false)
    navigate(`/admin/sheets/${saved.sheetId}/orders/${saved.order.id}`, { state: { from: 'orders' } })
  }

  const profitReady = !sheetData?.hasMore && totalProfit.amount !== null
  const profitNote = sheetData?.hasMore ? t('sheet.loadingShort') : totalProfit.amount === null ? t('analytics.noPeriodProfitShort') : !totalProfit.complete ? t('orders.profitKnown', { known: totalProfit.knownLines, total: totalProfit.totalLines }) : ''
  const sortOptions = [
    { value: 'newest', label: t('filters.newest') },
    { value: 'oldest', label: t('filters.oldest') },
    { value: 'sales-desc', label: t('filters.salesHigh') },
    { value: 'sales-asc', label: t('filters.salesLow') },
    { value: 'status', label: t('filters.statusAZ') },
  ]

  return (
    <section className="app-screen orders-screen" aria-label={t('screen.sheetOrders')}>
      <ScreenHeader
        title={sheetTitle(sheet, t)}
        onBack={cameFromHome ? () => navigate(-1) : undefined}
        backLabel={t('nav.backToSheets')}
        actions={<>
          <button type="button" className={`icon-button${searchOpen ? ' is-active' : ''}`} aria-label={t(searchOpen ? 'orders.closeSearch' : 'orders.search')} aria-expanded={searchOpen} aria-controls="order-search-field" onClick={() => { if (searchOpen) updateQuery(''); setSearchOpen(!searchOpen) }}>
            {searchOpen ? <X size={24} /> : <Search size={24} />}
          </button>
          <button type="button" className="icon-button" aria-label={exportingReport ? t('backup.preparing') : t('backup.exportMonthly')} onClick={() => onExportMonthlyReport(sheet.id)} disabled={exportingReport}>{exportingReport ? <LoaderCircle size={22} className="animate-spin" /> : <Download size={23} />}</button>
        </>}
      />

      <div className="screen-surface has-dock">
        <div className="surface-scroll overscroll-y-contain" ref={scrollRootRef} onScroll={(event) => { orderListScroll.set(location.key, event.currentTarget.scrollTop) }}>
          <PullToRefreshIndicator distance={pullDistance} refreshing={loading} />
          {searchOpen && <div className="search-panel">
            <label className="search-field">
              <Search size={18} />
              <span className="sr-only">{t('orders.search')}</span>
              <input id="order-search-field" type="search" autoFocus value={query} onChange={(event) => updateQuery(event.target.value)} placeholder={t('orders.search')} />
            </label>
          </div>}

          {loading && !sheetData ? <div className="stat-strip" aria-busy="true" aria-label={t('sheet.loading')}>{Array.from({ length: 3 }, (_, index) => <SkeletonLine className="h-[68px] w-full rounded-[20px]" key={index} />)}</div> : <div className="stat-strip">
            <div className="stat-tile accent"><span>{t('orders.statSales')}</span><strong>{baht(sheetTotal(orders), language)}</strong></div>
            <>
              <div className={`stat-tile${profitReady ? (totalProfit.amount! < 0 ? ' bad' : ' good') : ''}`}><span>{t('orders.statProfit')}</span><strong>{profitReady ? <>{baht(totalProfit.amount!, language)}</> : '—'}</strong></div>
              <button type="button" className="stat-tile" onClick={() => setExpensesOpen(true)}><Pencil size={13} /><span>{t('expenses.open')}</span><strong>{baht(expenseTotal, language)}</strong></button>
            </>
          </div>}
          {profitNote && orders.length > 0 && <p className="stat-note">{t('orders.statProfit')}: {profitNote}</p>}

          <div className="orders-toolbar">
            <div className="pill-row" role="group" aria-label={t('filters.status')}>
              {ORDER_FILTERS.map((filter) => ({ filter, count: orders.filter((order) => orderMatchesStatus(order, filter)).length })).filter(({ filter, count }) => count > 0 || filter === 'all' || filter === statusFilter).map(({ filter, count }) => <button type="button" className="pill" key={filter} aria-pressed={statusFilter === filter} onClick={() => updateStatus(filter)}><StatusFilterIcon filter={filter} />{statusFilterLabel(filter, t)}<span className="pill-count">{count}</span></button>)}
            </div>
          </div>
          <div className="order-list-meta">
            <span>{visibleOrders.length}/{sortedOrders.length}{sheetData?.hasMore ? '+' : ''} {t('orders.orders')}</span>
            <span className="order-list-actions">
            <button type="button" className="pill pill-small" aria-pressed={compactList} onClick={() => setCompactList((compact) => !compact)}>{compactList ? <LayoutList size={15} /> : <Rows3 size={15} />}<span className="sr-only">{t(compactList ? 'orders.cardView' : 'orders.compactView')}</span></button>
            <Dropdown variant="pill" align="end" aria-label={t('filters.sort')} value={sortBy} onChange={(event) => updateSort(event.target.value)}>
                {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </Dropdown>
            </span>
          </div>

          {sheetData?.error && <div className="sheet-error" role="alert">{t('sheet.error')} <button type="button" onClick={onRefresh}>{t('sheet.retry')}</button></div>}
          {!sheetData && loading && <div className="cart-list" aria-busy="true" aria-label={t('sheet.loading')}>{Array.from({ length: 5 }, (_, index) => <div className="cart-row" key={index} aria-hidden="true"><SkeletonLine className="size-[92px] rounded-3xl" /><div className="grid gap-2"><SkeletonLine className="h-5 w-3/4" /><SkeletonLine className="h-3 w-1/2" /><SkeletonLine className="h-5 w-1/3" /></div></div>)}</div>}
          {!loading && !sheetData?.error && orders.length === 0 && !sheetData?.hasMore && <p className="sheet-message">{t('sheet.empty')}</p>}
          {sortedOrders.length === 0 && !loading && orders.length > 0 && !sheetData?.hasMore && <p className="sheet-message">{t('orders.noMatch')}</p>}
          <div className="cart-list">
            {visibleOrders.map((order) => <OrderListRow key={order.id} order={order} sheet={sheet} compact={compactList} />)}
          </div>
          {sheetData?.loadMoreError && <div className="sheet-error" role="alert">{t('sheet.loadMoreError')} <button type="button" onClick={() => onLoadMoreData(sheet.id)}>{t('sheet.retry')}</button></div>}
          {hasMore && <div className="load-more-sentinel flex items-center justify-center gap-2 py-3 text-xs font-medium" ref={sentinelRef} aria-live="polite"><LoaderCircle size={14} className="animate-spin" /> {sheetData?.loadingMore ? t('sheet.loadingMoreData') : t('orders.loadingMore')}</div>}
          {!hasMore && sortedOrders.length > 10 && <p className="list-end-note">{t('orders.endOfList')}</p>}
        </div>
        <div className="action-dock"><button type="button" className="cta cta-icon-only" aria-label={t('createOrder.open')} title={t('createOrder.open')} onClick={() => setCreateOpen(true)}><Plus size={24} aria-hidden="true" /></button></div>
      </div>
      <BottomNavigation />
      {createOpen && <CreateOrderDialog sheet={sheet} imageChoices={imageChoices} defaultExchangeRate={exchangeRate} onExchangeRateChange={onExchangeRateChange} onClose={() => setCreateOpen(false)} onSave={saveOrder} />}
      {expensesOpen && <MonthlyExpensesDialog sheetName={sheetTitle(sheet, t)} expenses={monthlyExpenses} onClose={() => setExpensesOpen(false)} onSave={(expenses) => onSaveMonthlyExpenses(sheet.id, expenses)} />}
      {exportMessage && <p className="app-toast" role="status">{exportMessage}</p>}
    </section>
  )
}

function OrderDetailsPage({ sheet, sheetData, loading, onRefresh, onSaveOrder, onPersistOrder, exchangeRate, onExchangeRateChange, onLoadMoreData }: { sheet: SheetDefinition; sheetData?: SheetDataState; loading: boolean; onRefresh: () => void; onSaveOrder: (sheetId: string, draft: OrderDraft, originalOrder?: SheetOrder) => Promise<unknown>; onPersistOrder: PersistOrder; exchangeRate: number; onExchangeRateChange: (value: number) => void; onLoadMoreData: (sheetId: string) => void }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const { orderId } = useParams()
  // Opened from a list or a chat: go back there as it was. Opened from a link or notification: go to the month's list.
  const { from: cameFrom, recordPayment } = (location.state as { from?: string; recordPayment?: boolean } | null) ?? {}
  const goBack = () => { if (cameFrom) navigate(-1); else navigate(`/admin/sheets/${sheet.id}`) }
  const backLabel = t(cameFrom === 'chat' ? 'nav.backToChat' : 'nav.backToOrders')
  const language = i18n.resolvedLanguage ?? 'en'
  const [itemQuery, setItemQuery] = useState('')
  const [itemSort, setItemSort] = useState('sales-desc')
  const [previewImage, setPreviewImage] = useState<{ src?: string; alt: string } | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [editNotice, setEditNotice] = useState('')
  const [messageSheet, setMessageSheet] = useState<CustomerMessage | null>(null)
  const [savingStatus, setSavingStatus] = useState(false)
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const order = sheetData?.orders.find((item) => item.id === orderId)
  const imageChoices = useMemo(() => getImageChoices(sheetData?.orders ?? EMPTY_ORDERS, t), [sheetData?.orders, t])
  const needsOrderPage = !order && Boolean(sheetData?.hasMore) && !sheetData?.loadingMore && !sheetData?.loadMoreError
  useEffect(() => { if (needsOrderPage) onLoadMoreData(sheet.id) }, [needsOrderPage, onLoadMoreData, sheet.id])
  if (loading && !sheetData) return <section className="app-screen detail-screen" aria-busy="true" aria-label={t('sheet.loading')}><ScreenHeader /><div className="detail-scroll p-5"><SkeletonLine className="mb-5 h-36 w-full rounded-3xl" /><div className="grid gap-3"><SkeletonLine className="h-16 w-full rounded-2xl" /><SkeletonLine className="h-24 w-full rounded-2xl" /><SkeletonLine className="h-40 w-full rounded-2xl" /></div></div></section>
  if (sheetData?.error) return <section className="app-screen detail-screen"><ScreenHeader title={t('details.title')} onBack={goBack} backLabel={backLabel} /><div className="detail-scroll p-5"><div className="sheet-error" role="alert">{t('sheet.error')} <button type="button" onClick={onRefresh}>{t('sheet.retry')}</button></div></div></section>
  if (!order && sheetData?.hasMore) return <section className="app-screen detail-screen" aria-busy="true" aria-label={t('sheet.loadingMoreData')}><ScreenHeader title={t('details.title')} onBack={goBack} backLabel={backLabel} /><div className="detail-scroll p-5"><SkeletonLine className="mb-5 h-36 w-full rounded-3xl" /><div className="grid gap-3"><SkeletonLine className="h-16 w-full rounded-2xl" /><SkeletonLine className="h-24 w-full rounded-2xl" /></div>{sheetData.loadMoreError && <div className="sheet-error" role="alert">{t('sheet.loadMoreError')} <button type="button" onClick={() => onLoadMoreData(sheet.id)}>{t('sheet.retry')}</button></div>}</div></section>
  if (!order) return <Navigate to={`/admin/sheets/${sheet.id}`} replace />

  const name = order.customerName || order.lineName || t('detail.notSet')
  const orderProfit = getProfitSummary([order])
  const money = orderMoney(order)
  const roughProfit = estimatedProfit(order)
  const cancelled = Boolean(flowOf(order).cancelled)
  const showEditNotice = (message: string) => {
    setEditNotice(message)
    window.setTimeout(() => setEditNotice(''), 2500)
  }
  const persist = async (next: SheetOrder) => {
    if (savingStatus) return false
    setSavingStatus(true)
    try {
      await onPersistOrder(sheet.id, next, order)
      showEditNotice(t('orders.editSaved'))
      return true
    } catch (error) {
      showEditNotice(error instanceof Error && error.message ? error.message : t('createOrder.saveError'))
      return false
    } finally {
      setSavingStatus(false)
    }
  }
  const visibleLines = order.lines.filter((line) => `${line.itemName} ${line.imageName ?? ''}`.toLocaleLowerCase().includes(itemQuery.toLocaleLowerCase())).sort((a, b) => {
    if (itemSort === 'sales-asc') return a.salePrice - b.salePrice
    if (itemSort === 'name') return a.itemName.localeCompare(b.itemName)
    return b.salePrice - a.salePrice
  })

  const profitTone = orderProfit.amount === null ? ' unavailable' : orderProfit.amount < 0 ? ' negative' : ''

  return (
    <section className="app-screen detail-screen" aria-label={t('screen.detail')}>
      <ScreenHeader
        title={name}
        subtitle={sheetTitle(sheet, t)}
        onBack={goBack}
        backLabel={backLabel}
        actions={cancelled ? undefined : <button type="button" className="icon-button" onClick={() => setEditOpen(true)} aria-label={t('orders.edit')}><Pencil size={21} strokeWidth={2.4} /></button>}
      />
      <div className="detail-scroll order-page">
        <div className="order-head">
          <span className="order-avatar" aria-hidden="true"><LineAvatar lineName={order.lineName || order.customerName} lineUserId={order.lineUserId} /></span>
          <p className="order-head-meta">{order.lineName && order.lineName !== name && <strong>{order.lineName}</strong>}<span>{formatOrderDate(order.day, sheet, language)} · {t('detail.quantity', { count: order.quantity, unit: order.quantity === 1 ? t('detail.piece') : t('detail.pieces') })}{order.sheetRow > 0 && ` · #${order.sheetRow}`}</span></p>
          <p className="order-head-money">
            <strong className="display">{baht(cancelled ? order.totalSales : money.due, language)}</strong>
            {!cancelled && <span className={money.outstanding > 0 ? 'owes' : 'clear'}>{money.outstanding > 0 ? t('pay.owes', { amount: formatMoney(money.outstanding, language) }) : t('pay.clear')}</span>}
          </p>
          {(orderProfit.amount !== null || roughProfit !== null) && <span className={`profit-chip${profitTone}`}>{t('orders.profit')} {orderProfit.amount === null ? roughProfit === null ? '—' : `≈ ${baht(roughProfit, language)}` : baht(orderProfit.amount, language)}{order.profitPercent !== null && ` · ${formatProfitPercent(order.profitPercent, language)}`}</span>}
          <CustomerActions order={order} sheet={messageSheet} onSheet={setMessageSheet} onNotice={showEditNotice} />
        </div>

        <section className="detail-section order-items">
          <div className="section-head"><h2 className="display">{t('detail.items')}</h2><span>{t('detail.quantity', { count: order.quantity, unit: order.quantity === 1 ? t('detail.piece') : t('detail.pieces') })}</span></div>
          {order.lines.length > 3 && <div className="item-list-controls">
            <input value={itemQuery} onChange={(event) => setItemQuery(event.target.value)} placeholder={t('orders.searchItems')} aria-label={t('orders.searchItems')} />
            <Dropdown className="field-trigger" align="end" value={itemSort} onChange={(event) => setItemSort(event.target.value)} aria-label={t('filters.sortItems')}><option value="sales-desc">{t('filters.salesHighShort')}</option><option value="sales-asc">{t('filters.salesLowShort')}</option><option value="name">{t('filters.nameAZShort')}</option></Dropdown>
          </div>}
          <div className="cart-list">
            {visibleLines.map((line, index) => {
              const itemName = line.itemName || t('detail.itemNumber', { number: index + 1 })
              const unitProfit = line.profitAmount === null ? null : line.profitAmount / Math.max(1, line.quantity)
              return <article className="cart-row" key={`${order.id}-${line.row || index}`}>
                <button type="button" className="cart-thumb image-preview-trigger" aria-label={`${t('detail.previewImage')}: ${itemName}`} onClick={() => setPreviewImage({ src: line.images[0], alt: itemName })}>
                  <ProductImage src={line.images[0]} alt={t('detail.itemImage', { number: index + 1, image: 1 })} />
                  {line.images.length > 1 && <span className="cart-thumb-count">+{line.images.length - 1}</span>}
                </button>
                <div className="cart-body">
                  <h3 className="cart-title display">{line.itemName || t('detail.itemNumber', { number: index + 1 })}</h3>
                  {line.imageName && <span className="cart-sub">{t('detail.photoName')}: {line.imageName}</span>}
                  <span className="cart-price-row">
                    <span className="cart-price display">{line.salePrice ? `${baht(line.salePrice, language)}` : '—'}</span>
                    <span className="status-badge quantity">× {line.quantity}</span>
                  </span>
                  {unitProfit !== null && <span className={`profit-chip${unitProfit < 0 ? ' negative' : ''}`}>{t('detail.itemProfitPerUnit')} {baht(unitProfit, language)}</span>}
                  {line.costRMB != null && <span className="cart-sub">{t('createOrder.costRMB')}: {formatMoney(line.costRMB, language)} CNY{line.costTHB != null && ` · ${baht(line.costTHB, language)}`}</span>}
                  {line.attributes.length > 0 && <div className="item-attributes">{line.attributes.slice(0, 3).map((attribute) => <span key={`${attribute.key}-${attribute.value}`}>{fieldLabel(attribute.key, t)}: {attribute.value}</span>)}</div>}
                </div>
              </article>
            })}
            {visibleLines.length === 0 && <p className="picker-empty">{t('orders.noMatch')}</p>}
          </div>
        </section>

        <div className="order-work">
          {order.trackingNo?.trim() && <ParcelStatus key={order.trackingNo} trackingNo={order.trackingNo.trim()} />}
          <OrderSteps key={`${order.id}-${order.updatedAt ?? 0}`} order={order} startWithPayment={recordPayment && flowOf(order).payments.length === 0} exchangeRate={exchangeRate} saving={savingStatus} onSave={persist} onSaveContactAddress={order.lineUserId ? (address) => void saveContactAddress(order.lineUserId!, address) : undefined} onSendTracking={order.lineUserId && order.trackingNo?.trim() ? () => setMessageSheet('tracking') : undefined} dock={dock} />
        </div>

        <section className="detail-section order-summary">
          <div className="section-head"><h2 className="display">{t('details.summary')}</h2></div>
          <div className="summary-rows summary-card">
            {order.profitPercent !== null && <div className="summary-row"><span>{t('detail.profitMargin')}</span><strong className={order.profitPercent < 0 ? 'negative-text' : 'positive-text'}>{formatProfitPercent(order.profitPercent, language)}</strong></div>}
            <div className="summary-row"><span>{t('detail.totalProfit')}{orderProfit.amount === null && <small>{t('analytics.noPeriodProfit')}</small>}</span><strong className={orderProfit.amount === null ? 'profit-unavailable' : orderProfit.amount < 0 ? 'negative-text' : 'positive-text'}>{orderProfit.amount === null ? '—' : `${baht(orderProfit.amount, language)}`}</strong></div>
            <div className="summary-row total"><span>{t('detail.totalSales')}</span><strong>{baht(order.totalSales, language)}</strong></div>
          </div>
        </section>
      </div>
      <div ref={setDock} />
      {editOpen && order && <CreateOrderDialog sheet={sheet} initialOrder={order} imageChoices={imageChoices} defaultExchangeRate={exchangeRate} onExchangeRateChange={onExchangeRateChange} onClose={() => setEditOpen(false)} onSave={async (draft) => { await onSaveOrder(sheet.id, draft, order); setEditOpen(false); showEditNotice(t('orders.editSaved')) }} />}
      {previewImage && <ImagePreviewDialog src={previewImage.src} alt={previewImage.alt} onClose={() => setPreviewImage(null)} />}
      {editNotice && <p className="app-toast" role="status">{editNotice}</p>}
    </section>
  )
}

function AdminLoginPage({ onLogin }: { onLogin: (username: string, password: string) => Promise<boolean> }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      if (await onLogin(username, password)) return
      setError(t('auth.invalid'))
    } catch {
      setError(t('auth.connectionError'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="app-screen admin-login-screen" aria-label={t('auth.title')}>
      <ScreenHeader />
      <div className="screen-surface login-surface">
        <div className="surface-scroll">
          <img className="login-logo" src={sweetieLogo} alt={t('splash.logoAlt')} />
          <p className="login-intro">{t('auth.title')}</p>
          <form className="login-form" onSubmit={submit}>
            <label className="field">{t('auth.username')}<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></label>
            <label className="field">{t('auth.password')}<span className="login-password-field"><input autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" className="password-visibility-toggle" aria-label={t(showPassword ? 'auth.hidePassword' : 'auth.showPassword')} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></label>
            {error && <p className="login-error" role="alert">{error}</p>}
            <button type="submit" className="cta" disabled={submitting}>{submitting && <LoaderCircle size={18} className="animate-spin" />}{submitting ? t('auth.signingIn') : t('auth.signIn')}</button>
            <small className="login-note"><ShieldCheck size={14} />{t('auth.secureSession')}</small>
          </form>
        </div>
      </div>
    </section>
  )
}

function AnalyticsPage({ dataBySheet, monthlyExpensesBySheet, sheets, loading, analyticsDataLoading, onLoadAllSalesSheets }: { dataBySheet: Record<string, SheetDataState>; monthlyExpensesBySheet: Record<string, MonthlyExpense[]>; sheets: SheetDefinition[]; loading: boolean; analyticsDataLoading: boolean; onLoadAllSalesSheets: () => void }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const salesSheets = [...sheets].sort((a, b) => a.year - b.year || MONTH_INDEX[a.monthKey] - MONTH_INDEX[b.monthKey])
  const comparisonDate = getCurrentDate()
  const defaultCurrentSheet = salesSheets.find((sheet) => sheet.year === comparisonDate.getFullYear() && MONTH_INDEX[sheet.monthKey] === comparisonDate.getMonth()) ?? getCurrentMonthSheet(dataBySheet, sheets)
  const [selectedSheetId, setSelectedSheetId] = useState(defaultCurrentSheet.id)
  const currentSheet = salesSheets.find((sheet) => sheet.id === selectedSheetId) ?? defaultCurrentSheet
  const currentOrders = dataBySheet[currentSheet.id]?.orders ?? EMPTY_ORDERS
  const language = i18n.resolvedLanguage ?? 'en'
  const [statusFilter, setStatusFilter] = useState('all')
  const [monthlySort, setMonthlySort] = useState('sales-desc')
  const matchesStatus = (order: SheetOrder) => orderMatchesStatus(order, statusFilter)
  const filteredOrdersForSheet = (sheet: SheetDefinition) => (dataBySheet[sheet.id]?.orders ?? EMPTY_ORDERS).filter(matchesStatus)
  const scopedOrders = currentOrders.filter(matchesStatus)
  const currentExpenseTotal = (monthlyExpensesBySheet[currentSheet.id] ?? []).reduce((sum, expense) => sum + expense.amount, 0)
  const scopedProfit = getProfitSummary(scopedOrders, statusFilter === 'all' ? currentExpenseTotal : 0)
  const shipped = scopedOrders.filter((order) => order.shippingStatus === 'ส่งแล้ว').length
  const inbound = scopedOrders.filter((order) => order.shippingStatus === 'รอเข้าไทย').length
  const paid = scopedOrders.filter((order) => order.paymentStatus === 'จ่ายเต็ม').length
  const deposits = scopedOrders.filter((order) => order.paymentStatus === 'มัดจำ').length
  const needsFullSalesData = salesSheets.some((sheet) => dataBySheet[sheet.id]?.hasMore && !dataBySheet[sheet.id]?.loadMoreError)
  const hasSalesLoadError = salesSheets.some((sheet) => Boolean(dataBySheet[sheet.id]?.loadMoreError || dataBySheet[sheet.id]?.error))
  useEffect(() => { if (!loading && needsFullSalesData) void onLoadAllSalesSheets() }, [loading, needsFullSalesData, onLoadAllSalesSheets])
  const currentSalesSheetIndex = salesSheets.findIndex((sheet) => sheet.id === currentSheet.id)
  const previousSalesSheet = currentSalesSheetIndex > 0 ? salesSheets[currentSalesSheetIndex - 1] : undefined
  const previousSalesState = previousSalesSheet ? dataBySheet[previousSalesSheet.id] : undefined
  const previousSalesOrders = previousSalesSheet ? filteredOrdersForSheet(previousSalesSheet) : EMPTY_ORDERS
  const currentSalesState = dataBySheet[currentSheet.id]
  const isCurrentMonth = currentSheet.year === comparisonDate.getFullYear() && MONTH_INDEX[currentSheet.monthKey] === comparisonDate.getMonth()
  const currentComparableSales = isCurrentMonth ? sheetSalesThroughDay(scopedOrders, comparisonDate.getDate()) : sheetTotal(scopedOrders)
  const previousComparableSales = previousSalesSheet && previousSalesState && !previousSalesState.error
    ? isCurrentMonth ? sheetSalesThroughDay(previousSalesOrders, comparisonDate.getDate()) : sheetTotal(previousSalesOrders)
    : undefined
  const currentSalesChange = currentSalesState && !currentSalesState.error ? getPercentChange(currentComparableSales, previousComparableSales) : null
  const currentYear = currentSheet.year
  const previousYearSheet = salesSheets.find((sheet) => sheet.monthKey === currentSheet.monthKey && sheet.year === currentYear - 1)
  const previousYearState = previousYearSheet ? dataBySheet[previousYearSheet.id] : undefined
  const previousYearOrders = previousYearSheet ? filteredOrdersForSheet(previousYearSheet) : EMPTY_ORDERS
  const previousYearSales = previousYearState && !previousYearState.error
    ? isCurrentMonth ? sheetSalesThroughDay(previousYearOrders, comparisonDate.getDate()) : sheetTotal(previousYearOrders)
    : undefined
  const yearOverYearChange = currentSalesState && !currentSalesState.error ? getPercentChange(currentComparableSales, previousYearSales) : null
  const populatedSalesSheets = salesSheets.filter((sheet) => filteredOrdersForSheet(sheet).length > 0)
  const averageSales = populatedSalesSheets.length
    ? populatedSalesSheets.reduce((sum, sheet) => sum + sheetTotal(filteredOrdersForSheet(sheet)), 0) / populatedSalesSheets.length
    : 0
  const recordedProfits = salesSheets.flatMap((sheet) => filteredOrdersForSheet(sheet))
    .flatMap((order) => order.lines)
    .flatMap((line) => line.profitAmount == null ? [] : [line.profitAmount])
  const averageProfit = recordedProfits.length ? recordedProfits.reduce((sum, value) => sum + value, 0) / recordedProfits.length : null
  const sortedSalesSheets = [...salesSheets].sort((a, b) => {
    if (monthlySort === 'sales-asc') return sheetTotal(filteredOrdersForSheet(a)) - sheetTotal(filteredOrdersForSheet(b))
    if (monthlySort === 'month') return salesSheets.indexOf(a) - salesSheets.indexOf(b)
    return sheetTotal(filteredOrdersForSheet(b)) - sheetTotal(filteredOrdersForSheet(a))
  })
  const maximum = Math.max(1, ...salesSheets.map((sheet) => sheetTotal(filteredOrdersForSheet(sheet))))
  const monthlyChartData = salesSheets.map((sheet) => {
    const sheetOrders = filteredOrdersForSheet(sheet)
    const expenses = (monthlyExpensesBySheet[sheet.id] ?? []).reduce((sum, expense) => sum + expense.amount, 0)
    const profit = getProfitSummary(sheetOrders, expenses)
    return {
      label: sheetTitle(sheet, t),
      shortLabel: new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(sheet.year, MONTH_INDEX[sheet.monthKey] ?? 0, 1))),
      sales: sheetTotal(sheetOrders),
      netProfit: profit.amount,
      profitPartial: profit.amount !== null && !profit.complete,
    }
  })
  const topItemTotals = new Map<string, { name: string; attributes: string; quantity: number; sales: number; profit: number; lineCount: number; knownProfitLines: number; image?: string }>()
  for (const order of scopedOrders) {
    order.lines.forEach((line) => {
      const baseName = (line.itemName || line.imageName || '').trim()
      const image = line.images[0]
      if (!baseName && !image) return
      const attributes = line.attributes.map((attribute) => `${fieldLabel(attribute.key, t)}: ${attribute.value}`).join(' · ')
      const identity = baseName ? baseName.toLocaleLowerCase(language) : image!
      const key = `${identity}|${attributes.toLocaleLowerCase(language)}`
      const name = baseName || t('analytics.unnamedItem')
      const item = topItemTotals.get(key) ?? { name, attributes, quantity: 0, sales: 0, profit: 0, lineCount: 0, knownProfitLines: 0, image }
      item.quantity += line.quantity
      item.sales += line.salePrice
      item.lineCount += 1
      if (line.profitAmount !== null) {
        item.profit += line.profitAmount
        item.knownProfitLines += 1
      }
      item.image ||= image
      topItemTotals.set(key, item)
    })
  }
  const topItems = [...topItemTotals.values()]
    .sort((a, b) => b.quantity - a.quantity || b.sales - a.sales || a.name.localeCompare(b.name, language))
    .slice(0, 3)

  return (
    <section className="app-screen analytics-screen" aria-label={t('screen.analytics')}>
      <ScreenHeader
        onBack={() => navigate('/admin/manage')} backLabel={t('nav.backToManage')} title={t('nav.analytics')}
        actions={loading || analyticsDataLoading ? <span className="icon-button" role="status" aria-label={t('sheet.loadingShort')}><LoaderCircle size={22} className="animate-spin" /></span> : undefined}
      />
      <div className="screen-surface">
      <div className="surface-scroll">
        <Dropdown variant="bar" className="info-bar month-picker" aria-label={t('analytics.monthPicker')} value={currentSheet.id} onChange={(event) => setSelectedSheetId(event.target.value)}
          triggerContent={<><CalendarDays size={21} /><span className="info-bar-text"><small>{t('analytics.monthPicker')}</small><strong>{sheetTitleWithYear(currentSheet, t)}</strong></span><ChevronDown size={16} className="info-bar-end" /></>}>
          {salesSheets.map((sheet) => <option key={sheet.id} value={sheet.id}>{sheetTitleWithYear(sheet, t)}</option>)}
        </Dropdown>
        <div className="pill-row mb-4" role="group" aria-label={t('filters.status')}>
          {ORDER_FILTERS.map((filter) => ({ filter, count: currentOrders.filter((order) => orderMatchesStatus(order, filter)).length })).filter(({ filter, count }) => count > 0 || filter === 'all' || filter === statusFilter).map(({ filter, count }) => <button type="button" className="pill" key={filter} aria-pressed={statusFilter === filter} onClick={() => setStatusFilter(filter)}><StatusFilterIcon filter={filter} />{statusFilterLabel(filter, t)}<span className="pill-count">{count}</span></button>)}
        </div>
        {loading || analyticsDataLoading ? <div className="metric-grid" aria-busy="true" aria-label={t('sheet.loading')}>
          {Array.from({ length: 4 }, (_, index) => <div className="grid min-h-[96px] content-center gap-3 rounded-3xl bg-mist p-4" key={index} aria-hidden="true"><SkeletonLine className="h-3 w-2/5" /><SkeletonLine className="h-6 w-3/4" /><SkeletonLine className="h-2.5 w-1/2" /></div>)}
        </div> : <>
          <div className="metric-grid">
            <article className="metric-card featured"><Sparkle size={26} /><span>{statusFilter === 'all' ? t('analytics.selectedMonthSales') : t('analytics.filteredSales')}</span><strong>{baht(sheetTotal(scopedOrders), language)}</strong><em>{t('sheets.orderCount', { count: scopedOrders.length })}</em></article>
            <article className="metric-card"><span>{t('analytics.totalProfit')}</span><strong className={scopedProfit.amount === null ? 'profit-unavailable' : scopedProfit.amount < 0 ? 'negative-text' : 'positive-text'}>{scopedProfit.amount === null ? '—' : <>{baht(scopedProfit.amount, language)}</>}</strong><em>{scopedProfit.amount === null ? t('analytics.noPeriodProfit') : scopedProfit.knownLines < scopedProfit.totalLines ? t('analytics.profitCoverage', { known: scopedProfit.knownLines, total: scopedProfit.totalLines }) : statusFilter === 'all' ? t('analytics.currentScopeProfit') : t('analytics.filteredScopeProfit')}</em></article>
            <article className={`metric-card trend-card${currentSalesChange === null ? ' unavailable' : currentSalesChange < 0 ? ' negative' : ' positive'}`}>
              <span>{t('analytics.monthlyChange')}</span>
              <strong>{formatSignedPercent(currentSalesChange, language)}</strong>
              <em>{previousSalesSheet && currentSalesChange !== null ? t('analytics.changeContext', { month: sheetTitle(previousSalesSheet, t) }) : t('analytics.noComparison')}</em>
            </article>
          </div>
          <details className="analytics-more-metrics">
            <summary>{t('analytics.moreMetrics')}</summary>
            <div className="metric-grid">
              <article className={`metric-card trend-card${yearOverYearChange === null ? ' unavailable' : yearOverYearChange < 0 ? ' negative' : ' positive'}`}>
                <span>{t('analytics.yearlyChange')}</span>
                <strong>{formatSignedPercent(yearOverYearChange, language)}</strong>
                <em>{previousYearSheet && yearOverYearChange !== null ? t('analytics.yearlyContext', { year: currentYear - 1 }) : t('analytics.noYearlyComparison')}</em>
              </article>
              <article className="metric-card"><span>{t('analytics.averageSales')}</span><strong>{baht(averageSales, language)}</strong><em>{t('analytics.averageMonths', { count: populatedSalesSheets.length })}</em></article>
              <article className="metric-card"><span>{t('analytics.averageProfit')}</span><strong>{averageProfit === null ? '—' : <>{baht(averageProfit, language)}</>}</strong><em>{averageProfit === null ? t('analytics.noProfitData') : t('analytics.profitSample', { count: recordedProfits.length })}</em></article>
              <article className="metric-card"><span>{t('analytics.items')}</span><strong>{scopedOrders.reduce((sum, order) => sum + order.quantity, 0)}</strong></article>
            </div>
          </details>
        </>}

        <section className="analytics-section top-items-section" aria-labelledby="top-items-heading">
          <div className="section-head"><h2 className="display" id="top-items-heading">{t('analytics.topItems')}</h2><span>{t('analytics.topItemsHint')}</span></div>
          {loading || analyticsDataLoading
            ? <div className="cart-list" aria-busy="true">{Array.from({ length: 3 }, (_, index) => <div className="cart-row" key={index} aria-hidden="true"><SkeletonLine className="size-[92px] rounded-3xl" /><div className="grid gap-2"><SkeletonLine className="h-5 w-3/4" /><SkeletonLine className="h-3 w-1/2" /></div></div>)}</div>
            : topItems.length > 0
              ? <ol className="cart-list top-items-list">
                {topItems.map((item, index) => (
                  <li className="cart-row" key={`${item.name}-${item.attributes}-${index}`}>
                    <span className="cart-thumb"><ProductImage src={item.image} alt={item.name} /><span className="top-item-rank display" aria-hidden="true">#{index + 1}</span></span>
                    <div className="cart-body">
                      <strong className="cart-title display" title={item.name}>{item.name}</strong>
                      {item.attributes && <span className="cart-sub">{item.attributes}</span>}
                      <span className="cart-sub">{t('analytics.unitsSold', { count: item.quantity })}</span>
                      <span className="cart-price-row">
                        <span className="cart-price display">{baht(item.sales, language)}</span>
                        {item.knownProfitLines > 0 && <span className="profit-chip">{t(item.knownProfitLines < item.lineCount ? 'analytics.partialItemProfit' : 'analytics.itemProfit')} {baht(item.profit, language)}</span>}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
              : <p className="sheet-message">{t('analytics.topItemsEmpty')}</p>}
        </section>

        <section className="analytics-section">
          <div className="section-head"><h2 className="display">{t('analytics.statusTitle')}</h2></div>
          {analyticsDataLoading ? <div className="grid gap-3" aria-busy="true" aria-label={t('sheet.loading')}>{Array.from({ length: 6 }, (_, index) => <div className="flex items-center justify-between gap-3" key={index} aria-hidden="true"><SkeletonLine className="h-6 w-28 rounded-full" /><SkeletonLine className="h-4 w-8" /></div>)}</div> : <div className="status-summary-grid">
          <div className="status-summary-row"><StatusBadge type="payment" status="จ่ายเต็ม" /><strong>{paid}</strong></div>
          <div className="status-summary-row"><StatusBadge type="payment" status="มัดจำ" /><strong>{deposits}</strong></div>
          <div className="status-summary-row"><StatusBadge type="shipping" status="ส่งแล้ว" /><strong>{shipped}</strong></div>
          <div className="status-summary-row"><StatusBadge type="shipping" status="ยังไม่ได้สั่ง" /><strong>{scopedOrders.filter((order) => order.shippingStatus === 'ยังไม่ได้สั่ง').length}</strong></div>
          <div className="status-summary-row"><StatusBadge type="shipping" status="สั่งแล้ว" /><strong>{scopedOrders.filter((order) => order.shippingStatus === 'สั่งแล้ว').length}</strong></div>
          <div className="status-summary-row"><StatusBadge type="shipping" status="รอเข้าไทย" /><strong>{inbound}</strong></div>
          </div>}
        </section>

        <section className="analytics-section analytics-chart-section">
          <div className="section-head"><h2 className="display">{t('analytics.salesProfitGraph')}</h2></div>
          <div className="analytics-chart-container">
            {analyticsDataLoading ? <SkeletonLine className="h-full w-full rounded-xl" /> : <Suspense fallback={<SkeletonLine className="h-full w-full rounded-xl" />}><AnalyticsChart data={monthlyChartData} salesLabel={t('analytics.sales')} profitLabel={t('analytics.totalProfit')} partialLabel={t('sheets.partialProfit')} formatMoney={(value) => formatMoney(value, language)} /></Suspense>}
          </div>
          <p className="chart-data-note">{hasSalesLoadError ? t('analytics.partialDataNote') : t('analytics.chartProfitNote')}</p>
        </section>

        <section className="analytics-section sales-by-month">
          <div className="section-head"><h2 className="display">{t('analytics.monthlySales')}</h2><Dropdown variant="pill" align="end" aria-label={t('filters.sort')} value={monthlySort} onChange={(event) => setMonthlySort(event.target.value)}><option value="sales-desc">{t('filters.salesHigh')}</option><option value="sales-asc">{t('filters.salesLow')}</option><option value="month">{t('filters.monthOrder')}</option></Dropdown></div>
          {analyticsDataLoading ? <div className="grid gap-1" aria-busy="true" aria-label={t('sheet.loading')}>{Array.from({ length: 6 }, (_, index) => <div className="flex min-h-10 items-center gap-3" key={index} aria-hidden="true"><SkeletonLine className="h-3 w-16" /><SkeletonLine className="h-2 flex-1 rounded-full" /><SkeletonLine className="h-3 w-12" /></div>)}</div> : sortedSalesSheets.map((sheet) => {
            const sheetOrders = filteredOrdersForSheet(sheet)
            const amount = sheetTotal(sheetOrders)
            const sheetIndex = salesSheets.findIndex((item) => item.id === sheet.id)
            const previousSheet = sheetIndex > 0 ? salesSheets[sheetIndex - 1] : undefined
            const previousState = previousSheet ? dataBySheet[previousSheet.id] : undefined
            const monthDate = comparisonDate
            const isThisMonth = sheet.year === monthDate.getFullYear() && MONTH_INDEX[sheet.monthKey] === monthDate.getMonth()
            const isFutureMonth = sheet.year > monthDate.getFullYear() || (sheet.year === monthDate.getFullYear() && MONTH_INDEX[sheet.monthKey] > monthDate.getMonth())
            const previousOrders = previousSheet ? filteredOrdersForSheet(previousSheet) : EMPTY_ORDERS
            const currentAmountForChange = isThisMonth ? sheetSalesThroughDay(sheetOrders, monthDate.getDate()) : amount
            const previousAmountForChange = previousSheet && previousState && !previousState.error
              ? isThisMonth ? sheetSalesThroughDay(previousOrders, monthDate.getDate()) : sheetTotal(previousOrders)
              : undefined
            const change = dataBySheet[sheet.id] && !dataBySheet[sheet.id].error && !isFutureMonth ? getPercentChange(currentAmountForChange, previousAmountForChange) : null
            const width = Math.max(amount > 0 ? 5 : 0, Math.round((amount / maximum) * 100))
            return <button type="button" className="monthly-bar-row" key={sheet.id} onClick={() => navigate(`/admin/sheets/${sheet.id}`)}><span className="monthly-bar-month">{sheetTitle(sheet, t)}<small className={change === null ? 'trend-unavailable' : change < 0 ? 'negative-text' : 'positive-text'}>{change === null ? '—' : `${formatSignedPercent(change, language)}`}</small></span><span className="monthly-bar"><i style={{ width: `${width}%` }} /></span><strong>{baht(amount, language)}</strong></button>
          })}
          <p className="chart-data-note">{t('analytics.changeNote')}</p>
        </section>
      </div>
      </div>
      <BottomNavigation />
    </section>
  )
}

/** Pages that count or list orders over all months, so every page of every sheet is loaded for them. */
function showsEveryMonth(pathname: string) {
  return pathname === '/admin/home' || pathname.startsWith('/admin/tasks/')
}

function App() {
  const { i18n, t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false)
  const [authChecking, setAuthChecking] = useState(true)
  const [dataBySheet, setDataBySheet] = useState<Record<string, SheetDataState>>({})
  const [localOrdersBySheet, setLocalOrdersBySheet] = useState<Record<string, SheetOrder[]>>({})
  const [monthlyExpensesBySheet, setMonthlyExpensesBySheet] = useState<Record<string, MonthlyExpense[]>>({})
  const [monthlyExpenseRevisionsBySheet, setMonthlyExpenseRevisionsBySheet] = useState<Record<string, number>>({})
  const [localSheets, setLocalSheets] = useState<SheetDefinition[]>([])
  const [exchangeRate, setExchangeRate] = useState(DEFAULT_CNY_TO_THB)
  const [localOrdersReady, setLocalOrdersReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [initialDataReady, setInitialDataReady] = useState(false)
  const [analyticsDataLoading, setAnalyticsDataLoading] = useState(false)
  const [backupLoading, setBackupLoading] = useState(false)
  const [backupMessage, setBackupMessage] = useState('')
  const [rangeExportLoading, setRangeExportLoading] = useState(false)
  const [rangeExportMessage, setRangeExportMessage] = useState('')
  const [exportingReportId, setExportingReportId] = useState<string | null>(null)
  const [exportMessage, setExportMessage] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const refreshTargetIdsRef = useRef<string[] | null>(null)
  const refreshInFlightRef = useRef(false)
  const [bootReady, setBootReady] = useState(false)
  const isAdminPath = location.pathname === '/admin' || location.pathname.startsWith('/admin/')
  const allSheets = useMemo(() => [...SHEETS, ...localSheets], [localSheets])

  const applyServerSnapshot = useCallback((snapshot: Record<string, unknown> | null) => {
    const deviceOrders = loadLocalOrders()
    const deviceExpenses = loadMonthlyExpenses()
    const deviceSheets = loadLocalSheets()
    if (snapshot) {
      const serverOrders = snapshot.localOrdersBySheet && typeof snapshot.localOrdersBySheet === 'object' ? snapshot.localOrdersBySheet as Record<string, SheetOrder[]> : {}
      const serverExpenses = snapshot.monthlyExpensesBySheet && typeof snapshot.monthlyExpensesBySheet === 'object' ? snapshot.monthlyExpensesBySheet as Record<string, MonthlyExpense[]> : {}
      const serverSheets = Array.isArray(snapshot.localSheets) ? snapshot.localSheets as SheetDefinition[] : []
      const serverExpenseRevisions = snapshot.monthlyExpenseRevisionsBySheet && typeof snapshot.monthlyExpenseRevisionsBySheet === 'object' ? snapshot.monthlyExpenseRevisionsBySheet as Record<string, number> : {}
      const deviceExpenseRevisions = loadMonthlyExpenseRevisions()
      setLocalOrdersBySheet(mergeSyncedOrderMaps(serverOrders, deviceOrders))
      setMonthlyExpensesBySheet(mergeMonthlyExpensesByRevision(serverExpenses, serverExpenseRevisions, deviceExpenses, deviceExpenseRevisions))
      const mergedExpenseRevisions = { ...serverExpenseRevisions }
      for (const [sheetId, updatedAt] of Object.entries(deviceExpenseRevisions)) mergedExpenseRevisions[sheetId] = Math.max(mergedExpenseRevisions[sheetId] ?? 0, updatedAt)
      setMonthlyExpenseRevisionsBySheet(mergedExpenseRevisions)
      setLocalSheets(mergeLocalSheets(serverSheets, deviceSheets))
      setExchangeRate(Number(snapshot.exchangeRate) > 0 ? Number(snapshot.exchangeRate) : loadExchangeRate())
      const localLanguage = (() => {
        try { return localStorage.getItem('sweetie-language') } catch { return null }
      })()
      const language = localLanguage === 'th' || localLanguage === 'en'
        ? localLanguage
        : snapshot.language === 'th' || snapshot.language === 'en' ? snapshot.language : 'th'
      void i18n.changeLanguage(language)
      try { localStorage.setItem('sweetie-language', language) } catch { /* Keep the language for this session. */ }
      document.documentElement.lang = language
    } else {
      setLocalOrdersBySheet(deviceOrders)
      setMonthlyExpensesBySheet(deviceExpenses)
      setMonthlyExpenseRevisionsBySheet(loadMonthlyExpenseRevisions())
      setLocalSheets(deviceSheets)
      setExchangeRate(loadExchangeRate())
    }
    setLocalOrdersReady(true)
    setIsAdminAuthenticated(true)
    setInitialDataReady(false)
    setLoading(true)
  }, [i18n])

  useEffect(() => {
    let cancelled = false
    const restoreSession = async () => {
      try {
        const authResponse = await fetch('/api/auth', { credentials: 'include', cache: 'no-store' })
        if (authResponse.ok) {
          const session = await authResponse.json() as { authenticated?: boolean }
          if (session.authenticated) {
            const dataResponse = await fetch('/api/data', { credentials: 'include', cache: 'no-store' })
            if (dataResponse.status === 401) return
            if (!dataResponse.ok) throw new Error('Could not load the shared data snapshot.')
            const data = await dataResponse.json() as { snapshot?: Record<string, unknown> | null }
            if (!cancelled) applyServerSnapshot(data.snapshot ?? null)
          }
        }
      } catch {
        // Keep the sign-in screen available if the sync service is offline.
      } finally {
        if (!cancelled) setAuthChecking(false)
      }
    }
    void restoreSession()
    return () => { cancelled = true }
  }, [applyServerSnapshot])

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setBootReady(true), 1000)
    return () => window.clearTimeout(timeoutId)
  }, [])

  useEffect(() => {
    if (!isAdminAuthenticated || !isAdminPath) return
    const forcedTargets = refreshTargetIdsRef.current
    refreshTargetIdsRef.current = null
    const pathname = location.pathname
    const selectedSheetId = pathname.startsWith('/admin/sheets/') ? pathname.split('/')[3] : ''
    const targetSheets = forcedTargets
      ? allSheets.filter((sheet) => forcedTargets.includes(sheet.id))
      : pathname === '/admin/settings' ? []
        : pathname === '/admin/analytics' ? allSheets
          : pathname === '/admin/orders' ? [getCurrentMonthSheet(dataBySheet, allSheets)]
            : selectedSheetId ? allSheets.filter((sheet) => sheet.id === selectedSheetId)
              : allSheets
    // A month sheet that is not created yet has nothing to load.
    for (const sheet of targetSheets.filter((item) => !item.gid)) if (!dataBySheet[sheet.id]) setDataBySheet((current) => ({ ...current, [sheet.id]: current[sheet.id] ?? { orders: [], hasMore: false } }))
    const hasLoadedTargets = targetSheets.length > 0 && targetSheets.every((sheet) => Boolean(dataBySheet[sheet.id]))
    if (!forcedTargets && (targetSheets.length === 0 || hasLoadedTargets)) {
      setLoading(false)
      setInitialDataReady(true)
      return
    }
    if (targetSheets.length === 0) {
      setLoading(false)
      setInitialDataReady(true)
      refreshInFlightRef.current = false
      return
    }
    const controller = new AbortController()
    fetchAllSheets(controller.signal, targetSheets.filter((sheet) => sheet.gid), showsEveryMonth(pathname) ? HOME_SHEET_BATCH_SIZE : 120)
      .then((result) => setDataBySheet((current) => ({ ...current, ...result })))
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
          setInitialDataReady(true)
          refreshInFlightRef.current = false
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
          setInitialDataReady(true)
          refreshInFlightRef.current = false
        }
      })
    return () => {
      controller.abort()
      refreshInFlightRef.current = false
    }
  }, [refreshKey, isAdminAuthenticated, isAdminPath, location.pathname, allSheets, dataBySheet])

  useEffect(() => {
    if (!isAdminAuthenticated || !localOrdersReady) return
    try {
      localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(localOrdersBySheet))
    } catch {
      // The current session remains usable if browser storage is full or disabled.
    }
  }, [localOrdersBySheet, isAdminAuthenticated, localOrdersReady])

  useEffect(() => {
    if (!isAdminAuthenticated || !localOrdersReady) return
    try {
      localStorage.setItem(MONTHLY_EXPENSES_KEY, JSON.stringify(monthlyExpensesBySheet))
      localStorage.setItem(MONTHLY_EXPENSE_REVISIONS_KEY, JSON.stringify(monthlyExpenseRevisionsBySheet))
      localStorage.setItem(EXCHANGE_RATE_KEY, String(exchangeRate))
    } catch {
      // Expense and exchange-rate settings remain active for this app session if storage is unavailable.
    }
  }, [monthlyExpensesBySheet, monthlyExpenseRevisionsBySheet, exchangeRate, isAdminAuthenticated, localOrdersReady])
  useEffect(() => {
    if (!isAdminAuthenticated || !localOrdersReady) return
    try {
      localStorage.setItem(LOCAL_SHEETS_KEY, JSON.stringify(localSheets))
    } catch {
      // Custom sheets remain usable for this app session if browser storage is unavailable.
    }
  }, [localSheets, isAdminAuthenticated, localOrdersReady])

  const activePageLoadsRef = useRef(new Set<string>())
  const analyticsLoadRef = useRef(false)
  const homeLoadRef = useRef(false)
  const homeLoadAbortRef = useRef<AbortController | null>(null)

  const loadMoreSheetData = useCallback(async (sheetId: string) => {
    const sheet = allSheets.find((item) => item.id === sheetId)
    const current = dataBySheet[sheetId]
    if (!sheet || !current?.hasMore || activePageLoadsRef.current.has(sheetId)) return
    activePageLoadsRef.current.add(sheetId)
    setDataBySheet((latest) => ({ ...latest, [sheetId]: { ...(latest[sheetId] ?? current), loadingMore: true, loadMoreError: undefined } }))
    try {
      const page = await fetchSheetOrdersPage(sheet, current.nextOffset ?? 0, current.parserState)
      setDataBySheet((previous) => {
        const latest = previous[sheetId] ?? current
        return {
          ...previous,
          [sheetId]: {
            ...latest,
            orders: [...new Map([...latest.orders, ...page.orders].map((order) => [order.id, order])).values()],
            hasMore: page.hasMore,
            nextOffset: page.nextOffset ?? undefined,
            parserState: page.parserState,
            loadingMore: false,
            loadMoreError: undefined,
          },
        }
      })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not load more orders.'
      setDataBySheet((previous) => ({ ...previous, [sheetId]: { ...(previous[sheetId] ?? current), loadingMore: false, loadMoreError: message } }))
    } finally {
      activePageLoadsRef.current.delete(sheetId)
    }
  }, [allSheets, dataBySheet])

  const loadAllHomeSheets = useCallback(async () => {
    if (homeLoadRef.current) return
    homeLoadRef.current = true
    const controller = new AbortController()
    homeLoadAbortRef.current = controller
    try {
      // Netlify Database supports up to 1,000 orders per page; drain any remaining pages for every sheet.
      for (const sheet of allSheets) {
        if (!sheet.gid || controller.signal.aborted) continue
        let current = dataBySheet[sheet.id]
        if (!current || current.error || current.loadMoreError) continue
        while (current.hasMore && !current.loadMoreError && !controller.signal.aborted) {
          if (activePageLoadsRef.current.has(sheet.id)) break
          activePageLoadsRef.current.add(sheet.id)
          setDataBySheet((previous) => ({ ...previous, [sheet.id]: { ...(previous[sheet.id] ?? current!), loadingMore: true, loadMoreError: undefined } }))
          try {
            const page = await fetchSheetOrdersPage(sheet, current.nextOffset ?? 0, current.parserState, controller.signal, HOME_SHEET_BATCH_SIZE)
            current = {
              ...current,
              orders: [...new Map([...current.orders, ...page.orders].map((order) => [order.id, order])).values()],
              hasMore: page.hasMore,
              nextOffset: page.nextOffset ?? undefined,
              parserState: page.parserState,
              loadingMore: false,
              loadMoreError: undefined,
            }
            setDataBySheet((previous) => ({ ...previous, [sheet.id]: { ...(previous[sheet.id] ?? current!), ...current! } }))
          } catch (cause) {
            if (controller.signal.aborted) break
            const message = cause instanceof Error ? cause.message : 'Could not load more orders.'
            current = { ...current, loadingMore: false, loadMoreError: message }
            setDataBySheet((previous) => ({ ...previous, [sheet.id]: { ...(previous[sheet.id] ?? current!), ...current! } }))
          } finally {
            activePageLoadsRef.current.delete(sheet.id)
          }
        }
      }
    } finally {
      if (homeLoadAbortRef.current === controller) homeLoadAbortRef.current = null
      homeLoadRef.current = false
    }
  }, [allSheets, dataBySheet])

  useEffect(() => {
    if (!isAdminAuthenticated || !showsEveryMonth(location.pathname) || loading) return
    const timer = window.setTimeout(() => { void loadAllHomeSheets() }, 0)
    return () => window.clearTimeout(timer)
  }, [isAdminAuthenticated, location.pathname, loading, loadAllHomeSheets])

  const loadAllSalesSheets = useCallback(async () => {
    if (analyticsLoadRef.current) return
    analyticsLoadRef.current = true
    setAnalyticsDataLoading(true)
    try {
      for (const sheet of allSheets) {
        let current = dataBySheet[sheet.id]
        while (current?.hasMore && !current.loadMoreError) {
          if (activePageLoadsRef.current.has(sheet.id)) break
          activePageLoadsRef.current.add(sheet.id)
          try {
            const page = await fetchSheetOrdersPage(sheet, current.nextOffset ?? 0, current.parserState)
            current = {
              ...current,
              orders: [...new Map([...current.orders, ...page.orders].map((order) => [order.id, order])).values()],
              hasMore: page.hasMore,
              nextOffset: page.nextOffset ?? undefined,
              parserState: page.parserState,
              loadingMore: false,
              loadMoreError: undefined,
            }
            setDataBySheet((previous) => ({ ...previous, [sheet.id]: { ...current!, orders: [...new Map([...current!.orders, ...(previous[sheet.id]?.orders ?? [])].map((order) => [order.id, order])).values()] } }))
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Could not load more orders.'
            current = { ...current, loadingMore: false, loadMoreError: message }
            setDataBySheet((previous) => ({ ...previous, [sheet.id]: { ...current!, orders: [...new Map([...current!.orders, ...(previous[sheet.id]?.orders ?? [])].map((order) => [order.id, order])).values()] } }))
          } finally {
            activePageLoadsRef.current.delete(sheet.id)
          }
        }
      }
    } finally {
      analyticsLoadRef.current = false
      setAnalyticsDataLoading(false)
    }
  }, [allSheets, dataBySheet])

  const syncSnapshot = useCallback(async () => {
    const response = await fetch('/api/data', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1,
        localOrdersBySheet,
        monthlyExpensesBySheet,
        monthlyExpenseRevisionsBySheet,
        localSheets,
        exchangeRate,
        language: i18n.resolvedLanguage === 'th' ? 'th' : 'en',
      }),
    })
    if (response.status === 401) throw new Error(i18n.t('auth.sessionExpired'))
    if (!response.ok) throw new Error(`Sync failed (${response.status}).`)
  }, [exchangeRate, i18n.resolvedLanguage, localOrdersBySheet, localSheets, monthlyExpensesBySheet, monthlyExpenseRevisionsBySheet])

  const syncNow = useCallback(async () => {
    try {
      await syncSnapshot()
    } catch {
      // Automatic sync retries on the next local change or app session.
    }
  }, [syncSnapshot])

  useEffect(() => {
    if (!isAdminAuthenticated || !localOrdersReady) return
    const timer = window.setTimeout(() => { void syncNow() }, 650)
    return () => window.clearTimeout(timer)
  }, [isAdminAuthenticated, localOrdersReady, localOrdersBySheet, monthlyExpensesBySheet, localSheets, exchangeRate, i18n.resolvedLanguage, syncNow])

  const mergedDataBySheet = useMemo(() => Object.fromEntries(allSheets.map((sheet) => {
    const remote = dataBySheet[sheet.id] ?? { orders: [] }
    const localOrders = localOrdersBySheet[sheet.id] ?? []
    const localById = new Map(localOrders.map((order) => [order.id, order]))
    const remoteIds = new Set(remote.orders.map((order) => order.id))
    const overriddenRemote = remote.orders.map((order) => localById.get(order.id) ?? order)
    const newLocalOrders = localOrders.filter((order) => !remoteIds.has(order.id))
    return [sheet.id, { ...remote, orders: [...newLocalOrders, ...overriddenRemote] }]
  })), [allSheets, dataBySheet, localOrdersBySheet])

  const getCompleteOrdersForSheet = useCallback(async (sheetId: string) => {
    const sheet = allSheets.find((item) => item.id === sheetId)
    if (!sheet) return []
    // This month's sheet may not exist in the database yet.
    if (!sheet.gid) return localOrdersBySheet[sheetId] ?? []
    const remoteOrders = await fetchSheetOrders(sheet)
    return mergeOrderOverrides(remoteOrders, localOrdersBySheet[sheetId] ?? [])
  }, [allSheets, localOrdersBySheet])

  const exportMonthlyReport = useCallback(async (sheetId: string) => {
    const sheet = allSheets.find((item) => item.id === sheetId)
    if (!sheet) return
    setExportingReportId(sheetId)
    setExportMessage('')
    try {
      const orders = await getCompleteOrdersForSheet(sheetId)
      const expenses = monthlyExpensesBySheet[sheetId] ?? []
      const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0)
      const grossSales = orders.reduce((sum, order) => sum + (order.grossSales ?? order.lines.reduce((lineSum, line) => lineSum + line.salePrice, 0)), 0)
      const discounts = orders.reduce((sum, order) => sum + (order.campaignDiscount ?? 0), 0)
      const profit = getProfitSummary(orders, expenseTotal)
      const rows: Array<Array<string | number | null | undefined>> = [
        ['Sweetie Station monthly report', sheetTitle(sheet, t)],
        ['Exported at', new Date().toISOString()],
        ['Orders', orders.length],
        ['Gross sales (THB)', grossSales],
        ['Campaign discounts (THB)', discounts],
        ['Net sales (THB)', sheetTotal(orders)],
        ['Monthly expenses (THB)', expenseTotal],
        ['Net profit (THB)', profit.complete ? profit.amount : 'Incomplete cost data'],
        [],
        ['Order date', 'Customer', 'LINE', 'Items', 'Quantity', 'Gross sales (THB)', 'Campaign', 'Discount (THB)', 'Net sales (THB)', 'Paid (THB)', 'Deposit due (THB)', 'Unit cost (CNY)', 'Product cost (THB)', 'Shipping costs paid (THB)', 'Profit after discount and shipping (THB)', 'FX rate (THB/CNY)', 'Payment status', 'Shipping status', 'Paid into', 'Send on', 'Note'],
        ...orders.map((order) => {
          const orderGross = order.grossSales ?? order.lines.reduce((sum, line) => sum + line.salePrice, 0)
          const unitCostRMB = order.lines.reduce((sum, line) => sum + (line.costRMB ?? 0) * line.quantity, 0)
          const costTHB = order.lines.reduce((sum, line) => sum + (line.costTHB ?? 0), 0)
          const orderProfit = getProfitSummary([order])
          const paidInto = [...receivedByChannel([order])].filter(([channel]) => channel).map(([channel, amount]) => `${t(`pay.channels.${channel}`)} ${amount}`).join('; ')
          return [
            formatOrderDate(order.day, sheet, i18n.resolvedLanguage ?? 'en'),
            order.customerName,
            order.lineName,
            order.lines.map((line) => `${line.itemName || 'Item'} × ${line.quantity}`).join('; '),
            order.quantity,
            orderGross,
            order.isCampaign ? 'Yes' : 'No',
            order.campaignDiscount ?? 0,
            order.totalSales,
            getPaidTotal(order),
            getDepositDue(order, order.totalSales),
            unitCostRMB,
            costTHB,
            shippingCosts(order),
            orderProfit.amount,
            order.exchangeRate ?? '',
            paymentStatusLabel(order.paymentStatus, t),
            shippingStatusLabel(order.shippingStatus, t),
            paidInto,
            flowOf(order).shipOn,
            flowOf(order).note,
          ]
        }),
        [],
        ['Received by account'],
        ['Account', 'Amount (THB)'],
        ...[...receivedByChannel(orders)].map(([channel, amount]) => [channel ? t(`pay.channels.${channel}`) : t('pay.channelNone'), amount]),
        [],
        ['Monthly expenses'],
        ['Category', 'Description', 'Amount (THB)'],
        ...expenses.map((expense) => [t(`expenses.${expense.category}`), expense.description, expense.amount]),
      ]
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
      downloadFile(`sweetie-${sheet.id}-monthly-report-${formatDateInputValue(getCurrentDate())}.csv`, csv, 'text/csv;charset=utf-8')
      setExportMessage(t('backup.reportSuccess'))
    } catch {
      setExportMessage(t('backup.reportError'))
    } finally {
      setExportingReportId(null)
      window.setTimeout(() => setExportMessage(''), 4500)
    }
  }, [allSheets, getCompleteOrdersForSheet, i18n.resolvedLanguage, monthlyExpensesBySheet, t])

  const exportFullBackup = useCallback(async () => {
    setBackupLoading(true)
    setBackupMessage('')
    try {
      const remoteOrdersBySheet: Record<string, SheetOrder[]> = {}
      const remoteSheets = allSheets.filter((sheet) => sheet.gid)
      let nextIndex = 0
      const worker = async () => {
        while (nextIndex < remoteSheets.length) {
          const sheet = remoteSheets[nextIndex]
          nextIndex += 1
          remoteOrdersBySheet[sheet.id] = await fetchSheetOrders(sheet)
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, remoteSheets.length) }, worker))
      const ordersBySheet = Object.fromEntries(allSheets.map((sheet) => [sheet.id, mergeOrderOverrides(remoteOrdersBySheet[sheet.id] ?? [], localOrdersBySheet[sheet.id] ?? [])]))
      const backup = {
        format: 'sweetie-station-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        language: i18n.resolvedLanguage ?? 'en',
        exchangeRate,
        sheets: allSheets,
        ordersBySheet,
        monthlyExpensesBySheet,
        monthlyExpenseRevisionsBySheet,
      }
      downloadFile(`sweetie-station-backup-${formatDateInputValue(getCurrentDate())}.json`, JSON.stringify(backup, null, 2), 'application/json;charset=utf-8')
      setBackupMessage(t('backup.success'))
    } catch {
      setBackupMessage(t('backup.error'))
    } finally {
      setBackupLoading(false)
      window.setTimeout(() => setBackupMessage(''), 5000)
    }
  }, [allSheets, exchangeRate, i18n.resolvedLanguage, localOrdersBySheet, monthlyExpensesBySheet, monthlyExpenseRevisionsBySheet, t])

  const exportDateRange = useCallback(async (fromDate: string, toDate: string) => {
    if (!fromDate || !toDate || fromDate > toDate) return
    setRangeExportLoading(true)
    setRangeExportMessage('')
    try {
      const fromMonth = fromDate.slice(0, 7)
      const toMonth = toDate.slice(0, 7)
      const exportSheets = allSheets.filter((sheet) => {
        const monthIndex = MONTH_INDEX[sheet.monthKey]
        if (!Number.isInteger(monthIndex)) return false
        const sheetMonth = `${sheet.year}-${String(monthIndex + 1).padStart(2, '0')}`
        return sheetMonth >= fromMonth && sheetMonth <= toMonth
      })
      const ordersBySheet: Record<string, SheetOrder[]> = {}
      let nextIndex = 0
      const worker = async () => {
        while (nextIndex < exportSheets.length) {
          const sheet = exportSheets[nextIndex]
          nextIndex += 1
          ordersBySheet[sheet.id] = await getCompleteOrdersForSheet(sheet.id)
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, exportSheets.length) }, worker))
      const exportOrders = exportSheets.flatMap((sheet) => (ordersBySheet[sheet.id] ?? [])
        .map((order) => ({ sheet, order, date: getDateInputValue(order.day, sheet) }))
        .filter(({ date }) => date >= fromDate && date <= toDate))
        .sort((a, b) => a.date.localeCompare(b.date) || a.sheet.id.localeCompare(b.sheet.id) || a.order.sheetRow - b.order.sheetRow)
      const grossTotal = exportOrders.reduce((sum, { order }) => sum + (order.grossSales ?? order.lines.reduce((lineSum, line) => lineSum + line.salePrice, 0)), 0)
      const discountTotal = exportOrders.reduce((sum, { order }) => sum + (order.campaignDiscount ?? 0), 0)
      const salesTotal = exportOrders.reduce((sum, { order }) => sum + order.totalSales, 0)
      const rows: Array<Array<string | number | null | undefined>> = [
        ['Sweetie Station order export'],
        ['Date range', fromDate, toDate],
        ['Exported at', new Date().toISOString()],
        ['Orders', exportOrders.length],
        ['Gross sales (THB)', grossTotal],
        ['Campaign discounts (THB)', discountTotal],
        ['Net sales (THB)', salesTotal],
        [],
        ['Sheet', 'Order date', 'Customer', 'LINE', 'Items', 'Quantity', 'Gross sales (THB)', 'Campaign', 'Discount (THB)', 'Net sales (THB)', 'Paid (THB)', 'Deposit due (THB)', 'Unit cost (CNY)', 'Product cost (THB)', 'Shipping costs paid (THB)', 'Profit after discount and shipping (THB)', 'FX rate (THB/CNY)', 'Payment status', 'Shipping status', 'Paid into', 'Send on', 'Note'],
        ...exportOrders.map(({ sheet, order }) => {
          const grossSales = order.grossSales ?? order.lines.reduce((sum, line) => sum + line.salePrice, 0)
          const unitCostRMB = order.lines.reduce((sum, line) => sum + (line.costRMB ?? 0) * line.quantity, 0)
          const costTHB = order.lines.reduce((sum, line) => sum + (line.costTHB ?? 0), 0)
          const orderProfit = getProfitSummary([order])
          const paidInto = [...receivedByChannel([order])].filter(([channel]) => channel).map(([channel, amount]) => `${t(`pay.channels.${channel}`)} ${amount}`).join('; ')
          return [
            sheetTitle(sheet, t),
            formatOrderDate(order.day, sheet, i18n.resolvedLanguage ?? 'en'),
            order.customerName,
            order.lineName,
            order.lines.map((line) => `${line.itemName || 'Item'} × ${line.quantity}`).join('; '),
            order.quantity,
            grossSales,
            order.isCampaign ? 'Yes' : 'No',
            order.campaignDiscount ?? 0,
            order.totalSales,
            getPaidTotal(order),
            getDepositDue(order, order.totalSales),
            unitCostRMB,
            costTHB,
            shippingCosts(order),
            orderProfit.amount,
            order.exchangeRate ?? '',
            paymentStatusLabel(order.paymentStatus, t),
            shippingStatusLabel(order.shippingStatus, t),
            paidInto,
            flowOf(order).shipOn,
            flowOf(order).note,
          ]
        }),
      ]
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
      downloadFile(`sweetie-orders-${fromDate}-to-${toDate}.csv`, csv, 'text/csv;charset=utf-8')
      setRangeExportMessage(t('backup.rangeSuccess'))
    } catch {
      setRangeExportMessage(t('backup.rangeError'))
    } finally {
      setRangeExportLoading(false)
      window.setTimeout(() => setRangeExportMessage(''), 5000)
    }
  }, [allSheets, getCompleteOrdersForSheet, i18n.resolvedLanguage, t])

  const refresh = useCallback(() => {
    if (refreshInFlightRef.current) return
    homeLoadAbortRef.current?.abort()
    homeLoadAbortRef.current = null
    homeLoadRef.current = false
    const pathname = location.pathname
    const selectedSheetId = pathname.startsWith('/admin/sheets/') ? pathname.split('/')[3] : ''
    const targets = pathname === '/admin/settings' ? []
      : pathname === '/admin/analytics' ? allSheets.map((sheet) => sheet.id)
        : pathname === '/admin/orders' ? [getCurrentMonthSheet(dataBySheet, allSheets).id]
          : selectedSheetId ? [selectedSheetId]
            : allSheets.map((sheet) => sheet.id)
    refreshTargetIdsRef.current = targets
    refreshInFlightRef.current = true
    setLoading(true)
    setRefreshKey((key) => key + 1)
  }, [allSheets, dataBySheet, location.pathname])

  const login = async (username: string, password: string) => {
    const response = await fetch('/api/auth', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    if (response.status === 401) return false
    if (!response.ok) throw new Error('Secure authentication is unavailable.')

    let snapshot: Record<string, unknown> | null = null
    const dataResponse = await fetch('/api/data', { credentials: 'include', cache: 'no-store' })
    if (dataResponse.status === 401) throw new Error('Could not establish the sync session.')
    if (!dataResponse.ok) throw new Error('Could not load the shared data snapshot.')
    const data = await dataResponse.json() as { snapshot?: Record<string, unknown> | null }
    snapshot = data.snapshot ?? null
    applyServerSnapshot(snapshot)
    navigate('/admin/home', { replace: true })
    return true
  }

  const logout = useCallback(async () => {
    try { await fetch('/api/auth', { method: 'DELETE', credentials: 'include' }) } catch { /* Local sign out still proceeds. */ }
    setIsAdminAuthenticated(false)
    setLocalOrdersBySheet({})
    setMonthlyExpensesBySheet({})
    setMonthlyExpenseRevisionsBySheet({})
    setLocalSheets([])
    setLocalOrdersReady(false)
    setDataBySheet({})
    setInitialDataReady(false)
    setLoading(false)
    navigate('/admin', { replace: true })
  }, [navigate])

  const saveMonthlyExpenses = (sheetId: string, expenses: MonthlyExpense[]) => {
    const updatedAt = Date.now()
    setMonthlyExpensesBySheet((current) => ({ ...current, [sheetId]: expenses.map((expense) => ({ ...expense, updatedAt })) }))
    setMonthlyExpenseRevisionsBySheet((current) => ({ ...current, [sheetId]: updatedAt }))
  }

  const saveOrderToSheet = async (sheetId: string, draft: OrderDraft, originalOrder?: SheetOrder) => {
    const rate = Number(draft.exchangeRate) > 0 ? Number(draft.exchangeRate) : exchangeRate
    const lines: SheetOrderLine[] = draft.lines.map((line, lineIndex) => {
      const quantity = Number(line.quantity) || 1
      const salePrice = Number(line.salePrice) || 0
      const costRMB = line.costRMB.trim() === '' ? null : Number(line.costRMB) || 0
      const sameOriginalInputs = line.originalSalePrice !== undefined
        && salePrice === line.originalSalePrice
        && (costRMB ?? null) === (line.originalCostRMB ?? null)
        && (costRMB === null || rate === line.originalExchangeRate)
      return {
        row: originalOrder?.lines[lineIndex]?.row ?? 0,
        itemName: line.itemName.trim(),
        imageName: line.imageName.trim() || undefined,
        quantity,
        salePrice,
        bankAmount: 0,
        depositAmount: 0,
        // Kept only for imported orders that have a profit but no cost; the server works out the rest.
        profitAmount: sameOriginalInputs ? line.originalProfitAmount ?? null : null,
        profitPercent: null,
        costRMB,
        estCost: line.fulfillment === 'preorder' && line.unitEstCost != null ? line.unitEstCost * quantity : null,
        images: line.images.length ? line.images : line.image ? [line.image] : [],
        attributes: line.attributes,
        productId: line.productId,
        fulfillment: line.fulfillment,
      }
    })
    const grossSales = lines.reduce((sum, line) => sum + line.salePrice, 0)
    const campaignDiscount = Math.min(grossSales, Math.max(0, Number(draft.campaignDiscount) || 0))
    const firstPayment = Number(draft.firstPayment) || 0
    const flow: OrderFlow = {
      ...draft.flow,
      shipFee: draft.flow.shipMethod === 'grab' ? 0 : draft.flow.shipFee,
      payments: firstPayment > 0 ? [...draft.flow.payments, { id: newPaymentId(), amount: firstPayment, at: Date.now(), note: '', channel: draft.firstPaymentChannel }] : draft.flow.payments,
    }
    const order: SheetOrder = {
      id: originalOrder?.id ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sheetRow: originalOrder?.sheetRow ?? 0,
      day: draft.day,
      lineName: draft.lineName.trim(),
      lineUserId: draft.lineUserId.trim() || undefined,
      customerName: draft.customerName.trim(),
      paymentStatus: originalOrder?.paymentStatus ?? '',
      shippingStatus: originalOrder?.shippingStatus ?? '',
      trackingNo: draft.trackingNo.trim(),
      lines,
      totalSales: grossSales - campaignDiscount,
      grossSales,
      exchangeRate: rate,
      isCampaign: campaignDiscount > 0,
      campaignDiscount,
      bankTotal: 0,
      depositTotal: 0,
      profitAmount: null,
      profitPercent: null,
      quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
      isLocal: true,
      isOverride: originalOrder ? (!originalOrder.isLocal || originalOrder.isOverride) : false,
      updatedAt: Date.now(),
      flow,
    }
    const saved = await persistOrder(sheetId, order, originalOrder)
    if (flow.address && order.lineUserId && JSON.stringify(flow.address) !== JSON.stringify(originalOrder ? flowOf(originalOrder).address : null)) void saveContactAddress(order.lineUserId, flow.address)
    if (rate !== exchangeRate) setExchangeRate(rate)
    return saved
  }

  /** Saves an order as given; the server works out its money, stock and statuses and sends the stored order back. */
  const persistOrder: PersistOrder = async (sheetId, order, originalOrder) => {
    let targetSheet = allSheets.find((sheet) => sheet.id === sheetId)
    if (!targetSheet && sheetId.startsWith(AUTO_SHEET_PREFIX)) {
      const pending = pendingMonthSheet()
      targetSheet = pending.id === sheetId ? await createDatabaseSheet({ kind: pending.kind, monthKey: pending.monthKey, year: pending.year, customName: pending.customName }) : undefined
    }
    if (!targetSheet?.gid) throw new Error('This order is not linked to an app database sheet.')
    sheetId = targetSheet.id
    const isUpdate = Boolean(originalOrder?.sheetRow && originalOrder.sheetRow > 0)
    const response = await fetch('/api/orders', {
      method: isUpdate ? 'PUT' : 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      // Lets the server keep a slip payment that arrived while this order was open here.
      body: JSON.stringify({ gid: targetSheet.gid, order, ...(isUpdate && originalOrder ? { knownPaymentIds: flowOf(originalOrder).payments.map((payment) => payment.id) } : {}) }),
    })
    const result = await response.json().catch(() => ({})) as { error?: string; code?: string; products?: { name: string; stock: number }[]; orderId?: string; rowNumbers?: number[]; order?: SheetOrder }
    if (result.code === 'ready_cost_required') throw new Error(i18n.t('fulfillment.readyHint'))
    if (result.code === 'order_cancelled') throw new Error(i18n.t('cancel.locked'))
    if (result.code === 'insufficient_stock') {
      throw new Error(i18n.t('createOrder.insufficientStock', { items: (result.products ?? []).map((product) => i18n.t('createOrder.stockLeft', { name: product.name, count: product.stock })).join(', ') }))
    }
    if (response.status === 401) {
      throw new Error(i18n.t('auth.sessionExpired'))
    }
    if (!response.ok) {
      throw new Error(result.error || 'Could not save the order.')
    }

    clearSheetPageCache(targetSheet.gid)
    const savedOrder: SheetOrder = {
      ...order,
      ...(result.order ?? {}),
      id: result.orderId || order.id,
      sheetRow: result.rowNumbers?.[0] ?? order.sheetRow,
      isLocal: false,
      isOverride: false,
      updatedAt: Date.now(),
      lines: (result.order?.lines ?? order.lines).map((line, index) => ({ ...line, row: result.rowNumbers?.[index] ?? line.row })),
    }
    setDataBySheet((current) => {
      const currentSheet = current[sheetId] ?? { orders: [], hasMore: false }
      const ordersById = new Map(currentSheet.orders.map((item) => [item.id, item]))
      ordersById.set(savedOrder.id, savedOrder)
      return { ...current, [sheetId]: { ...currentSheet, orders: [...ordersById.values()], error: undefined } }
    })
    if (originalOrder) {
      setLocalOrdersBySheet((current) => {
        const next = { ...current }
        next[sheetId] = (next[sheetId] ?? []).filter((item) => item.id !== originalOrder.id)
        if (next[sheetId].length === 0) delete next[sheetId]
        return next
      })
    }
    return { sheetId, order: savedOrder }
  }

  const createDatabaseSheet = async (sheet: Omit<SheetDefinition, 'id' | 'gid' | 'titleKey'>) => {
    const template = SHEETS[0]
    const response = await fetch('/api/sheets', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: sheet.customName, kind: sheet.kind, monthKey: sheet.monthKey, year: sheet.year, templateGid: template?.gid }),
    })
    const result = await response.json().catch(() => ({})) as { error?: string; sheet?: { sheetId: string; title: string } }
    if (response.status === 401) throw new Error(i18n.t('auth.sessionExpired'))
    if (!response.ok || !result.sheet) throw new Error(result.error || 'Could not create the sheet.')
    const created: SheetDefinition = { ...sheet, id: `sheet-${result.sheet.sheetId}`, gid: result.sheet.sheetId, titleKey: '' }
    setLocalSheets((current) => [...current, created])
    setDataBySheet((current) => ({ ...current, [created.id]: { orders: [], hasMore: false } }))
    return created
  }

  const currentMonthSheet = getCurrentMonthSheet(mergedDataBySheet, allSheets)
  const knownLineNames = useMemo(() => [...new Set(Object.values(mergedDataBySheet).flatMap((state) => state.orders.map((order) => order.lineName.trim())).filter(Boolean))], [mergedDataBySheet])

  if (authChecking) {
    return <main className="app-stage splash-stage"><div className="app-shell"><SplashScreen /></div></main>
  }
  if (!isAdminPath) return <Navigate to="/admin" replace />
  if (!isAdminAuthenticated && location.pathname !== '/admin') return <Navigate to="/admin" replace />
  if (!isAdminAuthenticated) {
    return <main className="app-stage"><div className="app-shell"><AdminLoginPage onLogin={login} /></div></main>
  }
  if (location.pathname === '/admin') return <Navigate to="/admin/home" replace />
  if (!bootReady || !initialDataReady) {
    return <main className="app-stage splash-stage"><div className="app-shell"><SplashScreen /></div></main>
  }

  return (
    <LineContactsProvider enabled={isAdminAuthenticated} knownNames={knownLineNames}>
    <ChatProvider enabled={isAdminAuthenticated}>
    <main className="app-stage">
      <div className="app-shell">

        <Routes>
          <Route path="/admin/home" element={<HomePage dataBySheet={mergedDataBySheet} monthlyExpensesBySheet={monthlyExpensesBySheet} sheets={allSheets} loading={loading} refreshing={loading && Object.keys(dataBySheet).length > 0} onRefresh={refresh} onCreateSheet={createDatabaseSheet} onCreateOrder={saveOrderToSheet} exchangeRate={exchangeRate} onExchangeRateChange={setExchangeRate} />} />
          <Route path="/admin/tasks/:task" element={<TaskPage dataBySheet={mergedDataBySheet} sheets={allSheets} />} />
          <Route path="/admin/orders" element={<SheetRouteView sheet={currentMonthSheet} dataBySheet={mergedDataBySheet} loading={loading} onRefresh={refresh} onCreateOrder={saveOrderToSheet} monthlyExpensesBySheet={monthlyExpensesBySheet} onSaveMonthlyExpenses={saveMonthlyExpenses} exchangeRate={exchangeRate} onExchangeRateChange={setExchangeRate} sheets={allSheets} onLoadMoreData={loadMoreSheetData} onExportMonthlyReport={exportMonthlyReport} exportingReport={exportingReportId === currentMonthSheet.id} exportMessage={exportMessage} />} />
          <Route path="/admin/sheets/:sheetId" element={<SheetRouteView dataBySheet={mergedDataBySheet} loading={loading} onRefresh={refresh} onCreateOrder={saveOrderToSheet} monthlyExpensesBySheet={monthlyExpensesBySheet} onSaveMonthlyExpenses={saveMonthlyExpenses} exchangeRate={exchangeRate} onExchangeRateChange={setExchangeRate} sheets={allSheets} onLoadMoreData={loadMoreSheetData} onExportMonthlyReport={exportMonthlyReport} exportingReport={exportingReportId === (location.pathname.split('/')[3] ?? '')} exportMessage={exportMessage} />} />
          <Route path="/admin/sheets/:sheetId/orders/:orderId" element={<OrderDetailsRoute dataBySheet={mergedDataBySheet} sheets={allSheets} loading={loading} onRefresh={refresh} onSaveOrder={saveOrderToSheet} onPersistOrder={persistOrder} exchangeRate={exchangeRate} onExchangeRateChange={setExchangeRate} onLoadMoreData={loadMoreSheetData} />} />
          <Route path="/admin/analytics" element={<AnalyticsPage dataBySheet={mergedDataBySheet} monthlyExpensesBySheet={monthlyExpensesBySheet} sheets={allSheets} loading={loading} analyticsDataLoading={analyticsDataLoading} onLoadAllSalesSheets={loadAllSalesSheets} />} />
          <Route path="/admin/stock" element={<ProductsPage />} />
          <Route path="/admin/chat" element={<ChatInboxPage />} />
          <Route path="/admin/chat/:userId" element={<ChatThreadRoute dataBySheet={mergedDataBySheet} sheets={allSheets} onCreateOrder={saveOrderToSheet} onPersistOrder={persistOrder} exchangeRate={exchangeRate} onExchangeRateChange={setExchangeRate} />} />
          <Route path="/admin/manage" element={<ManagePage />} />
          <Route path="/admin/image" element={<ImagePage />} />
          <Route path="/admin/post-x" element={<PostToXPage />} />
          <Route path="/admin/settings" element={<SettingsPage onExportBackup={exportFullBackup} backupLoading={backupLoading} backupMessage={backupMessage} onExportDateRange={exportDateRange} rangeExportLoading={rangeExportLoading} rangeExportMessage={rangeExportMessage} onLogout={logout} />} />
          <Route path="*" element={<Navigate to="/admin/home" replace />} />
        </Routes>
        <BottomNavigation desktop />
        <ConfirmHost />
      </div>
    </main>
    </ChatProvider>
    </LineContactsProvider>
  )
}

function SheetRouteView({
  sheet: explicitSheet,
  sheets,
  dataBySheet,
  loading,
  onRefresh,
  onCreateOrder,
  monthlyExpensesBySheet,
  onSaveMonthlyExpenses,
  exchangeRate,
  onExchangeRateChange,
  onLoadMoreData,
  onExportMonthlyReport,
  exportingReport,
  exportMessage,
}: {
  sheet?: SheetDefinition
  sheets: SheetDefinition[]
  dataBySheet: Record<string, SheetDataState>
  loading: boolean
  onRefresh: () => void
  onCreateOrder: (sheetId: string, draft: OrderDraft, originalOrder?: SheetOrder) => Promise<{ sheetId: string; order: SheetOrder }>
  monthlyExpensesBySheet: Record<string, MonthlyExpense[]>
  onSaveMonthlyExpenses: (sheetId: string, expenses: MonthlyExpense[]) => void
  exchangeRate: number
  onExchangeRateChange: (value: number) => void
  onLoadMoreData: (sheetId: string) => void
  onExportMonthlyReport: (sheetId: string) => void
  exportingReport: boolean
  exportMessage: string
}) {
  const { sheetId } = useParams()
  const sheet = explicitSheet ?? sheets.find((item) => item.id === sheetId)
  if (!sheet) return <Navigate to="/admin/home" replace />
  return <SheetOrdersPage key={sheet.id} sheet={sheet} sheetData={dataBySheet[sheet.id]} loading={loading} onRefresh={onRefresh} onCreateOrder={onCreateOrder} monthlyExpenses={monthlyExpensesBySheet[sheet.id] ?? []} onSaveMonthlyExpenses={onSaveMonthlyExpenses} exchangeRate={exchangeRate} onExchangeRateChange={onExchangeRateChange} onLoadMoreData={onLoadMoreData} onExportMonthlyReport={onExportMonthlyReport} exportingReport={exportingReport} exportMessage={exportMessage} />
}

function OrderDetailsRoute({ dataBySheet, sheets, loading, onRefresh, onSaveOrder, onPersistOrder, exchangeRate, onExchangeRateChange, onLoadMoreData }: { dataBySheet: Record<string, SheetDataState>; sheets: SheetDefinition[]; loading: boolean; onRefresh: () => void; onSaveOrder: (sheetId: string, draft: OrderDraft, originalOrder?: SheetOrder) => Promise<unknown>; onPersistOrder: PersistOrder; exchangeRate: number; onExchangeRateChange: (value: number) => void; onLoadMoreData: (sheetId: string) => void }) {
  const { sheetId } = useParams()
  const sheet = sheets.find((item) => item.id === sheetId)
  if (!sheet) return <Navigate to="/admin/home" replace />
  return <OrderDetailsPage sheet={sheet} sheetData={dataBySheet[sheet.id]} loading={loading} onRefresh={onRefresh} onSaveOrder={onSaveOrder} onPersistOrder={onPersistOrder} exchangeRate={exchangeRate} onExchangeRateChange={onExchangeRateChange} onLoadMoreData={onLoadMoreData} />
}

function getImageChoices(orders: SheetOrder[], t: TFunction): ImageChoice[] {
  const seen = new Set<string>()
  return orders.flatMap((order) => order.lines.flatMap((line, lineIndex) => line.images.map((url) => ({ url, label: line.itemName || line.imageName || order.customerName || order.lineName || t('createOrder.itemNumber', { number: lineIndex + 1 }), itemName: line.itemName || line.imageName || '', salePrice: line.salePrice }))))
    .filter((choice) => {
      const key = `${choice.url}|${choice.itemName}|${choice.salePrice}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

function ChatThreadRoute({ dataBySheet, sheets, onCreateOrder, onPersistOrder, exchangeRate, onExchangeRateChange }: {
  dataBySheet: Record<string, SheetDataState>
  sheets: SheetDefinition[]
  onCreateOrder: (sheetId: string, draft: OrderDraft) => Promise<{ sheetId: string; order: SheetOrder }>
  onPersistOrder: PersistOrder
  exchangeRate: number
  onExchangeRateChange: (value: number) => void
}) {
  const { userId = '' } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [orderContact, setOrderContact] = useState<ChatContact | null>(null)
  const [chatAddress, setChatAddress] = useState<OrderAddress | null>(null)
  const [sheetId, setSheetId] = useState('')
  const [sendSummary, setSendSummary] = useState(false)
  const [notice, setNotice] = useState('')
  const savedSheets = useMemo(() => sheets.filter((sheet) => sheet.gid), [sheets])
  const sheet = savedSheets.find((item) => item.id === sheetId) ?? getCurrentMonthSheet(dataBySheet, savedSheets)
  const orderSheets = savedSheets.some((item) => item.id === sheet.id) ? savedSheets : [sheet, ...savedSheets]
  const orders = useMemo<ChatOrderRef[]>(() => sheets.flatMap((item) => (dataBySheet[item.id]?.orders ?? []).map((order) => ({ sheetId: item.id, sheetLabel: sheetTitle(item, t), order, sortTime: getOrderSortTimestamp(order, item) }))), [dataBySheet, sheets, t])
  const imageChoices = useMemo(() => getImageChoices(dataBySheet[sheet.id]?.orders ?? EMPTY_ORDERS, t), [dataBySheet, sheet.id, t])

  const openCreate = (contact: ChatContact, address: OrderAddress | null) => {
    setChatAddress(address)
    setSendSummary(false)
    setSheetId('')
    setOrderContact(contact)
  }

  const save = async (draft: OrderDraft) => {
    const { sheetId: savedSheetId, order: saved } = await onCreateOrder(sheet.id, draft)
    setOrderContact(null)
    if (sendSummary) {
      const sent = await sendLineText(userId, buildOrderSummaryMessage(saved)).catch(() => null)
      if (!sent) {
        setNotice(t('chat.summaryFailed'))
        window.setTimeout(() => setNotice(''), 4000)
        return
      }
    }
    navigate(`/admin/sheets/${savedSheetId}/orders/${saved.id}`, { state: { from: 'chat' } })
  }

  return <>
    <ChatThreadPage key={userId} userId={userId} orders={orders} onCreateOrder={openCreate} onSetAddress={async (refs, address) => {
      for (const ref of refs) await onPersistOrder(ref.sheetId, { ...ref.order, flow: { ...flowOf(ref.order), address } }, ref.order)
      await saveContactAddress(userId, address)
    }} />
    {orderContact && <CreateOrderDialog
      sheet={sheet}
      sheetOptions={orderSheets}
      onSheetChange={setSheetId}
      imageChoices={imageChoices}
      chatAddress={chatAddress}
      prefill={{ lineName: orderContact.displayName, lineUserId: orderContact.lineUserId, customerName: orderContact.displayName }}
      reviewExtra={<label className="campaign-toggle chat-summary-toggle"><input type="checkbox" checked={sendSummary} onChange={(event) => setSendSummary(event.target.checked)} />{t('chat.sendSummary')}</label>}
      defaultExchangeRate={exchangeRate}
      onExchangeRateChange={onExchangeRateChange}
      onClose={() => setOrderContact(null)}
      onSave={save}
    />}
    {notice && <p className="app-toast" role="status">{notice}</p>}
  </>
}

export default App
