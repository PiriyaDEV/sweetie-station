import { transformMasterSheets } from '../../scripts/sheet-transform.mjs'

function text(value) {
  if (value == null) return ''
  return String(value).trim()
}

function normalizedHeader(value) {
  return text(value).toLocaleLowerCase('th-TH').replace(/[\s()（）]/g, '')
}

function normalizedContactHeader(value) {
  return text(value).toLocaleLowerCase('en').replace(/[^a-z0-9]/g, '')
}

export function parseLineContacts(tabs) {
  const normalizedTitle = (value) => text(value).toLocaleLowerCase('en').replace(/[^a-z0-9]/g, '')
  const tab = tabs.find((candidate) => ['linecontact', 'linecontacts'].includes(normalizedTitle(candidate.title)))
  if (!tab) return []

  const headers = tab.headers || []
  const indexOf = (aliases) => headers.findIndex((header) => aliases.includes(normalizedContactHeader(header)))
  const lineUserIdIndex = indexOf(['lineuserid', 'userid'])
  const displayNameIndex = indexOf(['displayname', 'name'])
  const pictureUrlIndex = indexOf(['pictureurl', 'profilepictureurl', 'imageurl'])
  const updatedAtIndex = indexOf(['updatedat', 'updated'])
  if (lineUserIdIndex < 0) return []

  const contacts = new Map()
  for (const row of tab.rows || []) {
    const cells = row.cells || []
    const lineUserId = text(cells[lineUserIdIndex])
    if (!lineUserId) continue
    const rawUpdatedAt = text(cells[updatedAtIndex])
    const numericUpdatedAt = Number(rawUpdatedAt)
    const updatedAt = Number.isFinite(numericUpdatedAt) && rawUpdatedAt !== ''
      ? numericUpdatedAt
      : Number.isFinite(Date.parse(rawUpdatedAt)) ? Date.parse(rawUpdatedAt) : 0
    const existing = contacts.get(lineUserId)
    const displayName = displayNameIndex < 0 ? '' : text(cells[displayNameIndex])
    const pictureUrl = pictureUrlIndex < 0 ? '' : text(cells[pictureUrlIndex])
    const isNewer = !existing || updatedAt >= existing.updatedAt
    contacts.set(lineUserId, {
      lineUserId,
      displayName: displayName && isNewer ? displayName : existing?.displayName || displayName,
      pictureUrl: pictureUrl && isNewer ? pictureUrl : existing?.pictureUrl || pictureUrl,
      updatedAt: Math.max(existing?.updatedAt || 0, updatedAt),
    })
  }
  return [...contacts.values()]
}

function columnLabel(index) {
  let value = index + 1
  let label = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    label = String.fromCharCode(65 + remainder) + label
    value = Math.floor((value - 1) / 26)
  }
  return label
}

function findHeaderIndex(headers, names) {
  const targets = names.map(normalizedHeader)
  const exact = headers.findIndex((header) => targets.includes(normalizedHeader(header)))
  if (exact >= 0) return exact
  return headers.findIndex((header) => targets.some((target) => normalizedHeader(header).includes(target)))
}

function parseNumber(value) {
  const normalized = text(value).replaceAll(',', '')
  if (!normalized) return 0
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : 0
}

function columnMap(headers) {
  const lineNameIndex = findHeaderIndex(headers, ['ชื่อไลน์'])
  return {
    date: findHeaderIndex(headers, ['วันที่']),
    lineName: lineNameIndex >= 0 ? lineNameIndex : headers.findIndex((header) => normalizedHeader(header) === 'ชื่อ'),
    lineUserId: findHeaderIndex(headers, ['Sweetie LINE User ID']),
    customerName: findHeaderIndex(headers, ['ชื่อจริง', 'ชื่อลูกค้า']),
    itemName: findHeaderIndex(headers, ['รายการ']),
    quantity: findHeaderIndex(headers, ['จำนวน']),
    salePrice: findHeaderIndex(headers, ['ราคาขาย']),
    bank: findHeaderIndex(headers, ['BANK']),
    deposit: findHeaderIndex(headers, ['ราคามัดจำ']),
    profit: findHeaderIndex(headers, ['กำไรสุทธิ', 'กำไร']),
    costTHB: findHeaderIndex(headers, ['ต้นทุน(บาท)', 'ต้นทุน(THB)']),
    costRMB: findHeaderIndex(headers, ['ต้นทุน(RMB)', 'ต้นทุน(หยวน)', 'ค่าสินค้า(Y)', 'ราคาจีน']),
    orderId: findHeaderIndex(headers, ['Sweetie Order ID']),
    imageName: findHeaderIndex(headers, ['Sweetie Image Name']),
    exchangeRate: findHeaderIndex(headers, ['Sweetie Exchange Rate']),
    campaign: findHeaderIndex(headers, ['Sweetie Campaign']),
    campaignDiscount: findHeaderIndex(headers, ['Sweetie Campaign Discount']),
    paymentStatus: findHeaderIndex(headers, ['Sweetie Payment Status']),
    shippingStatus: findHeaderIndex(headers, ['Sweetie Shipping Status']),
  }
}

function getCell(row, index) {
  return index >= 0 ? text(row[index]) : ''
}

function finalizeOrder(order) {
  order.grossSales = order.lines.reduce((sum, line) => sum + line.salePrice, 0)
  order.totalSales = Math.max(0, order.grossSales - order.campaignDiscount)
  const hasProfit = order.lines.length > 0 && order.lines.every((line) => line.profitAmount !== null)
  order.profitAmount = hasProfit ? order.lines.reduce((sum, line) => sum + (line.profitAmount ?? 0), 0) - order.campaignDiscount : null
  order.profitPercent = hasProfit && order.totalSales > 0 ? (order.profitAmount / order.totalSales) * 100 : null
  order.bankTotal = order.lines.reduce((sum, line) => sum + line.bankAmount, 0)
  order.depositTotal = order.lines.reduce((sum, line) => sum + line.depositAmount, 0)
  order.quantity = order.lines.reduce((sum, line) => sum + line.quantity, 0)
  return order
}

function rowWithDerivedHeaders(headers, rows) {
  return headers.map((header, index) => {
    if (text(header)) return text(header)
    return rows.some((row) => text(row.cells[index])) ? `ข้อมูลเพิ่มเติม ${columnLabel(index)}` : ''
  })
}

function parseTabOrders(sheetDefinition, tab) {
  const rows = [...(tab.rows || [])].sort((a, b) => a.rowNumber - b.rowNumber)
  const headers = rowWithDerivedHeaders(tab.headers || [], rows)
  const columns = columnMap(headers)
  const baseColumns = new Set(Object.values(columns).filter((index) => index >= 0))
  const imagesByRow = tab.imagesByRow || {}
  const orders = []
  let currentOrder
  let currentDay = ''

  for (const sourceRow of rows) {
    const row = sourceRow.cells || []
    const rowNumber = Number(sourceRow.rowNumber)
    const date = getCell(row, columns.date)
    if (date) currentDay = date
    const lineName = getCell(row, columns.lineName)
    const customerName = getCell(row, columns.customerName)
    const itemName = getCell(row, columns.itemName)
    const imageUrls = imagesByRow[String(rowNumber)] || []

    if (lineName) {
      if (currentOrder?.lines.length) orders.push(finalizeOrder(currentOrder))
      const sourceKey = `${sheetDefinition.id}:${rowNumber}`
      const sourceOrderId = getCell(row, columns.orderId)
      currentOrder = {
        id: sourceOrderId ? `master:${sheetDefinition.id}:${sourceOrderId}` : `master:${sourceKey}`,
        sourceKey,
        sheetId: sheetDefinition.id,
        sheetRow: rowNumber,
        day: currentDay,
        lineName,
        lineUserId: getCell(row, columns.lineUserId) || null,
        customerName,
        exchangeRate: parseNumber(getCell(row, columns.exchangeRate)) || null,
        isCampaign: ['true', 'yes', '1'].includes(getCell(row, columns.campaign).toLocaleLowerCase()),
        campaignDiscount: parseNumber(getCell(row, columns.campaignDiscount)),
        paymentStatus: '',
        shippingStatus: '',
        lines: [],
      }
    }

    if (!currentOrder) continue
    const paymentStatus = getCell(row, columns.paymentStatus)
      || row.map(text).find((value) => ['จ่ายเต็ม', 'มัดจำ', 'ยังไม่ได้ชำระ'].includes(value))
      || ''
    const shippingStatus = getCell(row, columns.shippingStatus)
      || row.map(text).find((value) => ['ยังไม่ได้สั่ง', 'สั่งแล้ว', 'รอเข้าไทย', 'ส่งแล้ว'].includes(value))
      || ''
    if (paymentStatus) currentOrder.paymentStatus = paymentStatus
    if (shippingStatus) currentOrder.shippingStatus = shippingStatus

    const quantityText = getCell(row, columns.quantity)
    const salePriceText = getCell(row, columns.salePrice)
    const bankText = getCell(row, columns.bank)
    const depositText = getCell(row, columns.deposit)
    const profitText = getCell(row, columns.profit)
    const costTHBText = getCell(row, columns.costTHB)
    const costRMBText = getCell(row, columns.costRMB)
    const hasLineData = Boolean(lineName || customerName || itemName || quantityText || salePriceText || bankText || depositText || costTHBText || costRMBText || imageUrls.length)
    if (!hasLineData) continue

    const salePrice = parseNumber(salePriceText)
    const costTHB = costTHBText ? parseNumber(costTHBText) : null
    const profitAmount = profitText ? parseNumber(profitText) : costTHBText && salePriceText ? salePrice - costTHB : null
    const attributes = headers.flatMap((header, index) => {
      const value = getCell(row, index)
      return header && !baseColumns.has(index) && value ? [{ key: header, value }] : []
    })
    currentOrder.lines.push({
      id: `${currentOrder.id}:${currentOrder.lines.length}`,
      row: rowNumber,
      itemName,
      imageName: getCell(row, columns.imageName) || null,
      quantity: parseNumber(quantityText),
      salePrice,
      bankAmount: parseNumber(bankText),
      depositAmount: parseNumber(depositText),
      profitAmount,
      profitPercent: profitAmount !== null && salePrice > 0 ? (profitAmount / salePrice) * 100 : null,
      costRMB: costRMBText ? parseNumber(costRMBText) : null,
      costTHB,
      images: imageUrls,
      attributes,
      sourceRow: rowNumber,
      sourceTabId: tab.id,
    })
  }

  if (currentOrder?.lines.length) orders.push(finalizeOrder(currentOrder))
  return orders
}

export function normalizeMasterWorkbook(extracted, workbookTitle = 'รายรับ-รายจ่าย 69') {
  const sourceSheets = (extracted.sheets || []).map((tab, index) => ({ sheetId: tab.sourceSheetId || String(index + 1), title: tab.title }))
  const transformed = transformMasterSheets(workbookTitle, sourceSheets)
  const tabByTitle = new Map((extracted.sheets || []).map((tab) => [String(tab.title).trim().toLocaleLowerCase('th-TH').replace(/[^\p{L}\p{N}]+/gu, ''), tab]))
  const definitions = transformed.definitions.map((definition) => ({ ...definition, gid: definition.id }))
  const appByTitle = new Map(definitions.map((definition) => [String(definition.customName).trim().toLocaleLowerCase('th-TH').replace(/[^\p{L}\p{N}]+/gu, ''), definition]))
  const rawTabs = []
  const orders = []
  for (let index = 0; index < sourceSheets.length; index++) {
    const source = sourceSheets[index]
    const key = String(source.title).trim().toLocaleLowerCase('th-TH').replace(/[^\p{L}\p{N}]+/gu, '')
    const tab = tabByTitle.get(key)
    const appDefinition = appByTitle.get(key) || null
    const slug = key || `tab-${index + 1}`
    const id = `master-${slug}`
    rawTabs.push({
      id,
      title: tab.title,
      headers: tab.headers || [],
      sourceSheetId: tab.sourceSheetId || null,
      sourcePosition: index,
      appSheetId: appDefinition?.id || null,
      imageColumns: tab.imageColumns || {},
      rows: (tab.rows || []).map((row) => ({
        rowNumber: Number(row.rowNumber),
        cells: row.cells || [],
        images: tab.imagesByRow?.[String(row.rowNumber)] || [],
      })),
    })
    if (appDefinition) orders.push(...parseTabOrders(appDefinition, { ...tab, id }))
  }
  return { appSheets: definitions, rawTabs, orders, unsupported: transformed.unsupported }
}
