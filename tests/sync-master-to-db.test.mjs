import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseStatusArgs } from '../scripts/sync-master-to-db.mjs'

test('targets the production database branch using subcommand options', () => {
  assert.deepEqual(databaseStatusArgs('production'), [
    'database', 'status', '--branch', 'production', '--show-credentials', '--json',
  ])
})

test('uses the active local database status without selecting a remote branch', () => {
  assert.deepEqual(databaseStatusArgs('local'), [
    'database', 'status', '--show-credentials', '--json',
  ])
})

test('rejects unknown database targets', () => {
  assert.throws(() => databaseStatusArgs('preview'), /Target must be local or production/)
})

test('uses an optional explicit production connection string without exposing it', async () => {
  const { getProductionDatabaseConnectionString } = await import('../scripts/sync-master-to-db.mjs')
  assert.equal(getProductionDatabaseConnectionString({}), null)
  const connectionString = 'postgresql://writer:secret@example.invalid:5432/sweetie'
  assert.equal(getProductionDatabaseConnectionString({ SWEETIE_PRODUCTION_DB_URL: connectionString }), connectionString)
})

test('rejects non-PostgreSQL production connection URLs', async () => {
  const { getProductionDatabaseConnectionString } = await import('../scripts/sync-master-to-db.mjs')
  assert.throws(() => getProductionDatabaseConnectionString({ SWEETIE_PRODUCTION_DB_URL: 'https://example.invalid/db' }), /PostgreSQL connection URL/)
})

test('line contacts sync defaults to the shared source and parses explicit targets', async () => {
  const { DEFAULT_LINE_CONTACTS_SPREADSHEET_ID, getLineContactsSpreadsheetId, parseLineContactsSyncArgs } = await import('../scripts/sync-line-contacts-to-db.mjs')
  assert.equal(getLineContactsSpreadsheetId({}), DEFAULT_LINE_CONTACTS_SPREADSHEET_ID)
  assert.equal(getLineContactsSpreadsheetId({ SWEETIE_LINE_CONTACTS_SPREADSHEET_ID: 'custom-source' }), 'custom-source')
  assert.deepEqual(parseLineContactsSyncArgs(['--target', 'local', '--dry-run']), { target: 'local', dryRun: true })
  assert.throws(() => parseLineContactsSyncArgs(['--target', 'preview']), /Target must be local or production/)
})
