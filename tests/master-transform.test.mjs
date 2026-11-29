import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeMasterWorkbook } from '../netlify/lib/master-transform.mjs'

test('normalizes source tab rows and embedded item images into DB order records', () => {
  const image = 'data:image/webp;base64,c2FtcGxl'
  const result = normalizeMasterWorkbook({ sheets: [{
    title: 'ยอดขาย May',
    sourceSheetId: '123',
    headers: ['วันที่', 'ชื่อไลน์', 'ชื่อจริง', 'รายการ', 'จำนวน', 'ราคาขาย', 'BANK'],
    rows: [
      { rowNumber: 2, cells: ['1', 'line-a', 'customer-a', '', 1, 500, 100] },
      { rowNumber: 3, cells: ['', '', '', '', 2, 300, 0] },
    ],
    imagesByRow: { '2': [image], '3': [image] },
    imageColumns: { '4': 2 },
  }] })
  assert.equal(result.appSheets.length, 1)
  assert.equal(result.appSheets[0].id, 'may')
  assert.equal(result.appSheets[0].gid, 'may')
  assert.equal(result.orders.length, 1)
  assert.equal(result.orders[0].lineName, 'line-a')
  assert.deepEqual(result.orders[0].lines.map((line) => line.itemName), ['', ''])
  assert.deepEqual(result.orders[0].lines.map((line) => line.images), [[image], [image]])
  assert.equal(result.orders[0].grossSales, 800)
  assert.equal(result.orders[0].bankTotal, 100)
  assert.equal(result.rawTabs[0].rows[0].images[0], image)
})

test('keeps different source tabs mapped to their own stable app sheets', () => {
  const result = normalizeMasterWorkbook({ sheets: [
    {
      title: 'ยอดขาย May', sourceSheetId: '1', headers: ['วันที่', 'ชื่อไลน์', 'ชื่อจริง', 'รายการ', 'จำนวน', 'ราคาขาย'],
      rows: [{ rowNumber: 2, cells: ['1', 'may-line', 'may-customer', '', 1, 100] }], imagesByRow: {},
    },
    {
      title: 'ยอดขาย June', sourceSheetId: '2', headers: ['วันที่', 'ชื่อไลน์', 'ชื่อจริง', 'รายการ', 'จำนวน', 'ราคาขาย'],
      rows: [{ rowNumber: 2, cells: ['2', 'june-line', 'june-customer', '', 1, 200] }], imagesByRow: {},
    },
  ] })
  assert.deepEqual(result.rawTabs.map((tab) => [tab.title, tab.appSheetId]), [['ยอดขาย May', 'may'], ['ยอดขาย June', 'june']])
  assert.deepEqual(result.orders.map((order) => [order.sheetId, order.lineName]), [['may', 'may-line'], ['june', 'june-line']])
})
