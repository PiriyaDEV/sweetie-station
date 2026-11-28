import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyMasterSheet, renderGeneratedCatalog, transformMasterSheets } from '../scripts/sheet-transform.mjs'

test('maps known sales and haul titles into the app sheet schema', () => {
  const { definitions, unsupported } = transformMasterSheets('รายรับ-รายจ่าย 69', [
    { sheetId: 11, title: 'มกรา' },
    { sheetId: 12, title: 'ยอดขาย มีนา' },
    { sheetId: 13, title: 'หิ้วกวางโจว 23-28/3' },
    { sheetId: 14, title: 'หิ้วกวางโจว 29/11-7/12' },
  ])
  assert.deepEqual(definitions.map(({ id, gid, kind, monthKey, year }) => ({ id, gid, kind, monthKey, year })), [
    { id: 'jan', gid: '11', kind: 'sales', monthKey: 'jan', year: 2026 },
    { id: 'mar', gid: '12', kind: 'sales', monthKey: 'mar', year: 2026 },
    { id: 'haul-mar', gid: '13', kind: 'haul', monthKey: 'mar', year: 2026 },
    { id: 'haul-nov', gid: '14', kind: 'haul', monthKey: 'nov', year: 2026 },
  ])
  assert.deepEqual(unsupported, [])
})

test('keeps non-order tabs out of the app catalog but reports them', () => {
  const result = classifyMasterSheet('รองเท้า belle', 'รายรับ-รายจ่าย 69')
  assert.equal(result.definition, null)
  assert.match(result.reason, /not a dated sales or haul-order sheet/)
})

test('renders catalog as TypeScript consumed by the app', () => {
  const { definitions } = transformMasterSheets('รายรับ 69', [{ sheetId: 99, title: 'ยอดขาย May' }])
  const source = renderGeneratedCatalog(definitions)
  assert.match(source, /export const GENERATED_SHEETS/)
  assert.match(source, /"gid": "99"/)
})
