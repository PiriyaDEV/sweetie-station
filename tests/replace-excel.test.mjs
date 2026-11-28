import test from 'node:test'
import assert from 'node:assert/strict'
import { createReplacementPlan, isPreservedSheet } from '../scripts/replace-excel.mjs'

test('preserves app and LINE system tabs case-insensitively', () => {
  for (const name of ['Sweetie App Data', 'LINE Contact', 'LINE Contacts', 'LINE Message', 'LINE Messages']) {
    assert.equal(isPreservedSheet(name), true, `${name} should be preserved`)
    assert.equal(isPreservedSheet(` ${name.toLowerCase()} `), true)
  }
})

test('plans to replace every non-protected demo tab with master tabs', () => {
  const source = [
    { sheetId: 1, title: 'January 2026' },
    { sheetId: 2, title: 'Sweetie App Data' },
    { sheetId: 3, title: 'Products' },
  ]
  const target = [
    { sheetId: 10, title: 'Old Orders' },
    { sheetId: 11, title: 'LINE Contacts' },
    { sheetId: 12, title: 'Sweetie App Data' },
  ]
  const plan = createReplacementPlan(source, target)
  assert.deepEqual(plan.sourceToCopy.map(({ title }) => title), ['January 2026', 'Products'])
  assert.deepEqual(plan.targetToReplace.map(({ title }) => title), ['Old Orders'])
  assert.deepEqual(plan.preserved.map(({ title }) => title), ['LINE Contacts', 'Sweetie App Data'])
})

test('refuses to wipe the demo when master has only protected tabs', () => {
  assert.throws(
    () => createReplacementPlan([{ sheetId: 1, title: 'Sweetie App Data' }], [{ sheetId: 2, title: 'Old Orders' }]),
    /no replaceable tabs/,
  )
})
