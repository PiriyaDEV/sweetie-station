export function createMemoryDatabaseAdapter() {
  const state = { snapshot: null, sheets: new Map(), orders: new Map(), contacts: new Map(), messages: new Map() }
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
    async listAppSheets() { return [...state.sheets.values()].map((sheet) => structuredClone(sheet)) },
  }
}
