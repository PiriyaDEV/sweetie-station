import { useCallback, useEffect, useState } from 'react'

export type StockProduct = {
  id: string
  name: string
  image: string
  price: number
  costRMB: number | null
  stock: number
  note: string
  createdAt: number
  updatedAt: number
}

export type ProductInput = Pick<StockProduct, 'name' | 'image' | 'price' | 'costRMB' | 'stock' | 'note'> & { id?: string }

async function request<T>(method: string, body?: unknown, query = ''): Promise<T> {
  const response = await fetch(`/api/products${query}`, {
    method, credentials: 'include', cache: 'no-store',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
  return data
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

  const save = useCallback(async (input: ProductInput) => {
    const { product } = await request<{ product: StockProduct }>(input.id ? 'PUT' : 'POST', { product: input })
    setProducts((current) => [product, ...current.filter((item) => item.id !== product.id)])
    return product
  }, [])

  const remove = useCallback(async (id: string) => {
    await request('DELETE', undefined, `?id=${encodeURIComponent(id)}`)
    setProducts((current) => current.filter((item) => item.id !== id))
  }, [])

  return { products, loading, error, reload, save, remove }
}
