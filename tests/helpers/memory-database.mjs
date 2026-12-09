import { InsufficientStockError, stockDeltas, stockUsage } from '../../netlify/lib/database.mjs'

export function createMemoryDatabaseAdapter() {
  const state = { snapshot: null, sheets: new Map(), orders: new Map(), contacts: new Map(), messages: new Map(), reads: new Map(), pushSubscriptions: new Map(), vapidKeys: null, products: new Map() }
  return {
    state,
    setAppState(snapshot) { state.snapshot = snapshot ? structuredClone(snapshot) : null },
    addSheet(sheet) { state.sheets.set(String(sheet.id), { ...sheet }) },
    addOrder(sheetId, order) { state.orders.set(`${sheetId}:${order.id}`, structuredClone(order)) },
    async readAppState() { return state.snapshot ? structuredClone(state.snapshot) : null },
    async writeAppState(snapshot) { state.snapshot = structuredClone(snapshot); return { updatedAt: snapshot.updatedAt } },
    async getLegacyStateIfMissing(snapshot) {
      if (state.snapshot || !snapshot) return false
      state.snapshot = structuredClone(snapshot)
      return true
    },
    async listOrdersPage(sheetId, offset = 0, limit = 120) {
      const all = [...state.orders.entries()]
        .filter(([key]) => key.startsWith(`${sheetId}:`))
        .map(([, order]) => structuredClone(order))
        .sort((a, b) => (a.sheetRow || 0) - (b.sheetRow || 0))
      const orders = all.slice(offset, offset + limit)
      const hasMore = offset + orders.length < all.length
      return { orders, hasMore, nextOffset: hasMore ? offset + orders.length : null }
    },
    async upsertOrder(sheetId, order) {
      let id = order.id || `memory-${state.orders.size + 1}`
      const key = `${sheetId}:${id}`
      const existing = state.orders.get(key)
      const nextRow = existing?.sheetRow || Math.max(1, ...[...state.orders.values()].map((item) => item.sheetRow || 0)) + 1
      const deltas = stockDeltas(stockUsage(existing?.lines ?? []), stockUsage(order.lines))
      const short = deltas.filter(([productId, delta]) => state.products.has(productId) && state.products.get(productId).stock - delta < 0)
        .map(([productId]) => ({ id: productId, name: state.products.get(productId).name, stock: state.products.get(productId).stock }))
      if (short.length) throw new InsufficientStockError(short)
      for (const [productId, delta] of deltas) { const product = state.products.get(productId); if (product) product.stock -= delta }
      const lines = order.lines.map((line, index) => ({ ...structuredClone(line), row: line.row || nextRow + index }))
      state.orders.set(key, { ...structuredClone(order), id, sheetRow: nextRow, lines })
      return { orderId: id, rowNumbers: lines.map((line) => line.row) }
    },
    async createAppSheet({ name, kind, monthKey, year }) {
      const sheetId = `custom-${state.sheets.size + 1}`
      state.sheets.set(sheetId, { id: sheetId, title: name, kind, monthKey, year })
      return { sheetId, title: name }
    },
    async listLineContacts() { return [...state.contacts.values()].map((contact) => structuredClone(contact)) },
    async importLineContactsIfEmpty(contacts) {
      if (state.contacts.size) return false
      for (const contact of contacts) state.contacts.set(contact.lineUserId, structuredClone(contact))
      return true
    },
    async upsertLineContact(contact) { state.contacts.set(contact.lineUserId, structuredClone(contact)) },
    async importLineMessagesIfEmpty(messages) {
      if (state.messages.size) return false
      for (const message of messages) state.messages.set(message.messageId, structuredClone(message))
      return true
    },
    async insertLineMessage(message) {
      if (state.messages.has(message.messageId)) return false
      state.messages.set(message.messageId, { unsent: false, payload: {}, ...structuredClone(message) })
      return true
    },
    async markLineMessagesUnsent(ids) { for (const id of ids) { const message = state.messages.get(id); if (message) message.unsent = true } },
    async listChatThreads(limit = 200) {
      const byUser = new Map()
      for (const message of state.messages.values()) {
        if (!message.lineUserId || message.unsent) continue
        const thread = byUser.get(message.lineUserId) ?? { last: message, unread: 0 }
        if (message.timestamp >= thread.last.timestamp) thread.last = message
        if (message.sender !== 'admin' && message.timestamp > (state.reads.get(message.lineUserId) ?? 0)) thread.unread += 1
        byUser.set(message.lineUserId, thread)
      }
      return [...byUser.entries()].sort(([, a], [, b]) => b.last.timestamp - a.last.timestamp).slice(0, limit).map(([lineUserId, thread]) => ({
        lineUserId,
        displayName: state.contacts.get(lineUserId)?.displayName ?? '',
        pictureUrl: state.contacts.get(lineUserId)?.pictureUrl ?? '',
        lastMessage: { text: thread.last.text, type: thread.last.type ?? 'text', sender: thread.last.sender === 'admin' ? 'admin' : 'customer', timestamp: thread.last.timestamp },
        unreadCount: thread.unread,
      }))
    },
    async listChatMessages(lineUserId, { before = 0, limit = 100 } = {}) {
      const all = [...state.messages.values()].filter((message) => message.lineUserId === lineUserId && (!before || message.timestamp < before)).sort((a, b) => b.timestamp - a.timestamp)
      return { messages: all.slice(0, limit).reverse().map((message) => structuredClone(message)), hasMore: all.length > limit }
    },
    async markChatRead(lineUserId, readAt) {
      const previous = state.reads.get(lineUserId) ?? 0
      state.reads.set(lineUserId, Math.max(previous, readAt))
      const newest = [...state.messages.values()]
        .filter((message) => message.lineUserId === lineUserId && message.sender === 'customer' && message.markAsReadToken && message.timestamp > previous && message.timestamp <= readAt)
        .sort((a, b) => b.timestamp - a.timestamp)[0]
      return newest?.markAsReadToken ?? null
    },
    async getLineContact(lineUserId) { return state.contacts.get(lineUserId) ?? null },
    async countUnreadChatCustomers() {
      return new Set([...state.messages.values()].filter((message) => message.lineUserId && message.sender !== 'admin' && !message.unsent && message.timestamp > (state.reads.get(message.lineUserId) ?? 0)).map((message) => message.lineUserId)).size
    },
    async savePushSubscription(subscription) { state.pushSubscriptions.set(subscription.endpoint, structuredClone(subscription)) },
    async deletePushSubscription(endpoint) { state.pushSubscriptions.delete(endpoint) },
    async listPushSubscriptions() { return [...state.pushSubscriptions.values()].map((subscription) => structuredClone(subscription)) },
    async getOrCreateVapidKeys(generate) { state.vapidKeys ??= generate(); return { ...state.vapidKeys } },
    async listProducts() { return [...state.products.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((product) => structuredClone(product)) },
    async saveProduct(product) {
      const now = Date.now()
      const stored = { ...structuredClone(product), createdAt: state.products.get(product.id)?.createdAt ?? now, updatedAt: now }
      state.products.set(product.id, stored)
      return structuredClone(stored)
    },
    async deleteProduct(id) { return state.products.delete(id) },
    async listAppSheets() { return [...state.sheets.values()].map((sheet) => structuredClone(sheet)) },
  }
}
