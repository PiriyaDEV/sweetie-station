import { InsufficientStockError, lotDemands, OrderCancelledError, restockLotsFor } from '../../netlify/lib/database.mjs'
import { allocateFifo, keepUnseenPayments, settleOrder, stepRank } from '../../netlify/lib/order-flow.mjs'

export function createMemoryDatabaseAdapter() {
  const state = { snapshot: null, sheets: new Map(), orders: new Map(), contacts: new Map(), messages: new Map(), reads: new Map(), pushSubscriptions: new Map(), vapidKeys: null, products: new Map(), lots: new Map(), moves: [], slips: new Map(), parcels: new Map(), socialSettings: new Map(), xThreads: new Map(), instagramPosts: new Map(), instagramPhotos: new Map() }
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
    async upsertOrder(sheetId, order, _isUpdate, knownPaymentIds) {
      let id = order.id || `memory-${state.orders.size + 1}`
      const key = `${sheetId}:${id}`
      const existing = state.orders.get(key)
      if (existing?.flow?.cancelled) throw new OrderCancelledError()
      const flow = order.flow ? { ...keepUnseenPayments(existing?.flow, order.flow, knownPaymentIds), ...(existing?.flow?.legacyStock ? { legacyStock: true } : {}) } : null
      const nextRow = existing?.sheetRow || Math.max(1, ...[...state.orders.values()].map((item) => item.sheetRow || 0)) + 1
      // Same rule as the real database: give this order's units back, then take them again oldest lot first.
      const lots = structuredClone([...state.lots.values()])
      const lotById = new Map(lots.map((lot) => [lot.id, lot]))
      for (const move of state.moves.filter((item) => item.orderId === id)) lotById.get(move.lotId).qtyLeft += move.qty
      const moves = state.moves.filter((item) => item.orderId !== id)
      const lotCosts = new Map()
      const short = []
      for (const demand of lotDemands(order.lines, flow)) {
        const productLots = lots.filter((lot) => lot.productId === demand.productId && lot.qtyLeft > 0).sort((a, b) => a.receivedAt - b.receivedAt || a.seq - b.seq)
        const { takes, short: missing } = allocateFifo(productLots, demand.qty)
        if (missing > 0) { short.push({ id: demand.productId, name: state.products.get(demand.productId)?.name ?? demand.productId, stock: productLots.reduce((sum, lot) => sum + lot.qtyLeft, 0) }); continue }
        for (const take of takes) { lotById.get(take.lotId).qtyLeft -= take.qty; moves.push({ lotId: take.lotId, productId: demand.productId, orderId: id, qty: take.qty, unitCost: take.unitCost }) }
        lotCosts.set(demand.index, takes.reduce((sum, take) => sum + take.qty * take.unitCost, 0))
      }
      if (short.length) throw new InsufficientStockError(short)
      state.lots = new Map(lots.map((lot) => [lot.id, lot]))
      state.moves = moves
      let saved = flow ? settleOrder(order, flow, lotCosts) : order
      if (flow?.cancelled?.restockPreorder && stepRank(flow.step) >= stepRank('purchased') && !flow.restockedLotIds?.length) {
        const created = restockLotsFor(saved, Date.now())
        for (const lot of created) state.lots.set(lot.id, { ...lot, qtyLeft: lot.qtyIn, seq: state.lots.size })
        saved = { ...saved, flow: { ...saved.flow, restockedLotIds: created.map((lot) => lot.id) } }
      }
      const lines = saved.lines.map((line, index) => ({ ...structuredClone(line), row: line.row || nextRow + index }))
      const stored = { ...structuredClone(saved), id, sheetRow: nextRow, lines }
      state.orders.set(key, stored)
      return { orderId: id, rowNumbers: lines.map((line) => line.row), order: structuredClone(stored) }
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
    productView(product) {
      const lots = [...state.lots.values()].filter((lot) => lot.productId === product.id).sort((a, b) => a.receivedAt - b.receivedAt || a.seq - b.seq)
        .map(({ seq, ...lot }) => ({ ...structuredClone(lot), used: lot.qtyLeft !== lot.qtyIn || state.moves.some((move) => move.lotId === lot.id) }))
      return { ...structuredClone(product), stock: lots.reduce((sum, lot) => sum + lot.qtyLeft, 0), lots }
    },
    async listProducts() { return [...state.products.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((product) => this.productView(product)) },
    async getProduct(id) { return state.products.has(id) ? this.productView(state.products.get(id)) : null },
    async saveProduct(product) {
      const now = Date.now()
      state.products.set(product.id, { ...structuredClone(product), createdAt: state.products.get(product.id)?.createdAt ?? now, updatedAt: now })
      return this.getProduct(product.id)
    },
    async deleteProduct(id) {
      for (const lot of [...state.lots.values()]) if (lot.productId === id) state.lots.delete(lot.id)
      return state.products.delete(id)
    },
    async addStockLot(lot) {
      const product = state.products.get(lot.productId)
      if (!product) return null
      state.lots.set(lot.id, { ...structuredClone(lot), qtyLeft: lot.qtyIn, seq: state.lots.size })
      Object.assign(product, { isReady: true, price: lot.salePrice ?? product.price, updatedAt: Date.now() })
      return this.getProduct(lot.productId)
    },
    async deleteStockLot(lotId) {
      const lot = state.lots.get(lotId)
      if (!lot) return null
      if (lot.qtyLeft !== lot.qtyIn || state.moves.some((move) => move.lotId === lotId)) return 'in_use'
      state.lots.delete(lotId)
      return this.getProduct(lot.productId)
    },
    async removeStock(productId, qty, reason) {
      const lots = [...state.lots.values()].filter((lot) => lot.productId === productId && lot.qtyLeft > 0).sort((a, b) => a.receivedAt - b.receivedAt || a.seq - b.seq)
      const { takes, short } = allocateFifo(lots, qty)
      if (short > 0) throw new InsufficientStockError([{ id: productId, name: state.products.get(productId)?.name ?? productId, stock: lots.reduce((sum, lot) => sum + lot.qtyLeft, 0) }])
      for (const take of takes) { state.lots.get(take.lotId).qtyLeft -= take.qty; state.moves.push({ lotId: take.lotId, productId, orderId: null, qty: take.qty, unitCost: take.unitCost, reason }) }
      return this.getProduct(productId)
    },
    async saveContactAddress(lineUserId, address) {
      state.contacts.set(lineUserId, { lineUserId, displayName: '', pictureUrl: '', ...state.contacts.get(lineUserId), address: structuredClone(address) })
    },
    async listOpenFlowOrdersForCustomer(lineUserId) {
      return [...state.orders.entries()]
        .filter(([, order]) => order.lineUserId === lineUserId && order.flow?.step && order.flow.step !== 'closed' && !order.flow.cancelled)
        .map(([key, order]) => ({ sheetId: key.slice(0, key.length - order.id.length - 1), order: structuredClone(order) }))
    },
    async claimSlip(slip) {
      if (state.slips.has(slip.transRef)) return false
      state.slips.set(slip.transRef, structuredClone(slip))
      return true
    },
    async setLineMessageSlip(messageId, slip) {
      const message = state.messages.get(messageId)
      if (message) message.payload = { ...message.payload, slip: structuredClone(slip) }
    },
    async listParcelsToTrack() {
      return [...state.orders.entries()]
        .filter(([, order]) => order.flow?.step === 'shipped' && ['ems', 'registered'].includes(order.flow.shipMethod) && order.trackingNo && !state.parcels.get(order.trackingNo.toUpperCase())?.delivered)
        .map(([key, order]) => ({ sheetId: key.slice(0, key.length - order.id.length - 1), orderId: order.id, barcode: order.trackingNo.trim().toUpperCase(), balance: order.depositTotal ?? 0 }))
    },
    async getParcelTracking(barcode) { return structuredClone(state.parcels.get(barcode) ?? null) },
    async saveParcelTracking(parcel) { state.parcels.set(parcel.barcode, structuredClone(parcel)) },
    async closeDeliveredOrder(orderId) {
      const order = [...state.orders.values()].find((item) => item.id === orderId)
      if (order?.flow?.step !== 'shipped' || order.flow.cancelled || order.depositTotal > 0) return false
      order.flow.step = 'closed'
      return true
    },
    async readSocialSetting(id) { return structuredClone(state.socialSettings.get(id) ?? null) },
    async writeSocialSetting(id, value) { state.socialSettings.set(id, structuredClone(value)) },
    async deleteSocialSetting(id) { state.socialSettings.delete(id) },
    async listXThreads(ids) { return ids.filter((id) => state.xThreads.has(id)).map((id) => { const { parts, done } = state.xThreads.get(id); return structuredClone({ instagramId: id, parts, done }) }) },
    async saveInstagramPost({ id, code, images, ...post }) {
      state.instagramPosts.delete(id)
      state.instagramPosts.set(id, { ...structuredClone(post), id, code, imageIds: images.map((image) => image.id) })
      for (const image of images) state.instagramPhotos.set(image.id, { type: image.type, data: image.data })
    },
    async listSavedInstagramPosts() { return structuredClone([...state.instagramPosts.values()].reverse()) },
    async deleteInstagramPost(id) {
      for (const image of state.instagramPosts.get(id)?.imageIds ?? []) state.instagramPhotos.delete(image)
      state.instagramPosts.delete(id)
    },
    async readInstagramPhoto(id) { return state.instagramPhotos.get(id) ?? null },
    async listWaitingXThreads() { return [...state.xThreads].filter(([, thread]) => !thread.done).map(([instagramId, { parts, done }]) => structuredClone({ instagramId, parts, done })) },
    async createXThread(id, parts) {
      if (state.xThreads.has(id)) return false
      state.xThreads.set(id, { parts: structuredClone(parts), done: false, lockedUntil: 0 })
      return true
    },
    async saveXThread(id, parts, done) { Object.assign(state.xThreads.get(id), { parts: structuredClone(parts), done }) },
    async lockXThread(id, milliseconds) {
      const thread = state.xThreads.get(id)
      if (!thread || thread.lockedUntil >= Date.now()) return false
      thread.lockedUntil = Date.now() + milliseconds
      return true
    },
    async unlockXThread(id) { const thread = state.xThreads.get(id); if (thread) thread.lockedUntil = 0 },
    async deleteXThread(id) { return (state.xThreads.get(id)?.lockedUntil ?? Infinity) < Date.now() && state.xThreads.delete(id) },
    async listAppSheets() { return [...state.sheets.values()].map((sheet) => structuredClone(sheet)) },
  }
}
