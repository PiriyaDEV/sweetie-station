import { useCallback, useEffect, useState } from 'react'

/** One delivery of stock with its own rate and cost. Orders take from the oldest lot first. */
export type StockLot = {
  id: string
  productId: string
  qtyIn: number
  qtyLeft: number
  costRMB: number | null
  rate: number | null
  /** Cost per unit in THB, before China shipping. */
  costTHB: number
  /** China shipping for the whole lot. */
  chinaShip: number
  /** Cost per unit including its share of China shipping. */
  unitCost: number
  salePrice: number | null
  note: string
  receivedAt: number
  /** Something was already taken from this lot, so it can no longer be deleted. */
  used: boolean
}

export type StockProduct = {
  id: string
  name: string
  image: string
  note: string
  isPreorder: boolean
  isReady: boolean
  /** Preorder sale price per unit. */
  preorderPrice: number | null
  /** Rough preorder cost per unit in THB, only for an estimated profit. */
  preorderEstCost: number | null
  /** Ready-to-ship sale price per unit. */
  price: number
  stock: number
  lots: StockLot[]
  createdAt: number
  updatedAt: number
}

export type ProductInput = Pick<StockProduct, 'name' | 'image' | 'note' | 'isPreorder' | 'isReady' | 'preorderPrice' | 'preorderEstCost' | 'price'> & { id?: string }

export type LotInput = { productId: string; qty: number; costRMB: number | null; rate: number | null; costTHB: number | null; chinaShip: number; salePrice: number | null; receivedAt: number; note: string }

export class StockApiError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

async function request<T>(method: string, body?: unknown, query = ''): Promise<T> {
  const response = await fetch(`/api/products${query}`, {
    method, credentials: 'include', cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string; code?: string }
  if (!response.ok) throw new StockApiError(data.error || `HTTP ${response.status}`, data.code)
  return data
}

/** Units left of the oldest lot that still has stock, and its unit cost: what the next sale will cost. */
export function nextLot(product: StockProduct) {
  return product.lots.find((lot) => lot.qtyLeft > 0) ?? null
}

/** The stock catalog, loaded when a screen that needs it opens. */
export function useProducts() {
  const [products, setProducts] = useState<StockProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    try {
      const data = await request<{ products: StockProduct[] }>('GET')
      setProducts(data.products)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load products.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void reload() }, [reload])

  const put = useCallback((product: StockProduct) => {
    setProducts((current) => [product, ...current.filter((item) => item.id !== product.id)])
    return product
  }, [])

  const save = useCallback(async (input: ProductInput) => put((await request<{ product: StockProduct }>(input.id ? 'PUT' : 'POST', { product: input })).product), [put])
  const addLot = useCallback(async (lot: LotInput) => put((await request<{ product: StockProduct }>('POST', { lot })).product), [put])
  const deleteLot = useCallback(async (lotId: string) => put((await request<{ product: StockProduct }>('DELETE', undefined, `?lot=${encodeURIComponent(lotId)}`)).product), [put])
  const removeStock = useCallback(async (productId: string, qty: number, reason: string) => put((await request<{ product: StockProduct }>('POST', { remove: { productId, qty, reason } })).product), [put])

  const remove = useCallback(async (id: string) => {
    await request('DELETE', undefined, `?id=${encodeURIComponent(id)}`)
    setProducts((current) => current.filter((item) => item.id !== id))
  }, [])

  return { products, loading, error, reload, save, remove, addLot, deleteLot, removeStock }
}
