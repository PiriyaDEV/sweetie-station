import { getDatabase } from '@netlify/database'
import { pathToFileURL } from 'node:url'
import { getSpreadsheetSheetsById, readSpreadsheetValuesById } from '../netlify/lib/google-sheets.mjs'
import { parseLineContacts } from '../netlify/lib/master-transform.mjs'
import { resolveDatabaseConnectionString } from './sync-master-to-db.mjs'

export const DEFAULT_LINE_CONTACTS_SPREADSHEET_ID = '1Y5z_jWtQd5-dxG_hWQlHYWNWtR4giR6k8tAwpmqRF5w'
const BATCH_SIZE = 40

export function getLineContactsSpreadsheetId(environment = process.env) {
  return String(environment.SWEETIE_LINE_CONTACTS_SPREADSHEET_ID || DEFAULT_LINE_CONTACTS_SPREADSHEET_ID).trim()
}

export function parseLineContactsSyncArgs(args) {
  let target = 'production'
  let dryRun = false
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--dry-run') dryRun = true
    else if (argument === '--target') target = args[++index] || ''
    else if (argument.startsWith('--target=')) target = argument.slice('--target='.length)
    else throw new Error(`Unknown line contacts sync argument: ${argument}`)
  }
  if (!['local', 'production'].includes(target)) throw new Error('Target must be local or production.')
  return { target, dryRun }
}

async function readSourceContacts(spreadsheetId) {
  const metadata = await getSpreadsheetSheetsById(spreadsheetId)
  const sourceSheet = metadata.sheets.find((sheet) => String(sheet.title).trim().toLocaleLowerCase('en').replace(/[^a-z0-9]/g, '') === 'linecontacts')
  if (!sourceSheet) throw new Error('The source spreadsheet does not contain a LINE Contacts tab.')
  const [values] = await readSpreadsheetValuesById(spreadsheetId, [sourceSheet])
  const [headers = [], ...rows] = values
  const contacts = parseLineContacts([{
    title: sourceSheet.title,
    headers,
    rows: rows.map((cells, index) => ({ rowNumber: index + 2, cells })),
  }])
  if (!contacts.length) throw new Error('The LINE Contacts tab did not contain any rows with a LINE User ID.')
  return contacts
}

async function upsertContacts(client, contacts) {
  for (let start = 0; start < contacts.length; start += BATCH_SIZE) {
    const values = []
    const tuples = contacts.slice(start, start + BATCH_SIZE).map((contact) => {
      const row = [contact.lineUserId, contact.displayName, contact.pictureUrl, Number(contact.updatedAt) || 0]
      const placeholders = row.map((value) => {
        values.push(value)
        return `$${values.length}`
      })
      return `(${placeholders.join(',')})`
    })
    await client.query(
      `INSERT INTO line_contacts (line_user_id,display_name,picture_url,updated_at)
       VALUES ${tuples.join(',')}
       ON CONFLICT (line_user_id) DO UPDATE SET
         display_name=CASE WHEN EXCLUDED.display_name <> '' AND (line_contacts.display_name = '' OR EXCLUDED.updated_at >= line_contacts.updated_at) THEN EXCLUDED.display_name ELSE line_contacts.display_name END,
         picture_url=CASE WHEN EXCLUDED.picture_url <> '' AND (line_contacts.picture_url = '' OR EXCLUDED.updated_at >= line_contacts.updated_at) THEN EXCLUDED.picture_url ELSE line_contacts.picture_url END,
         updated_at=GREATEST(line_contacts.updated_at, EXCLUDED.updated_at)`,
      values,
    )
  }
}

export async function syncLineContactsToDatabase({ target = 'production', dryRun = false } = {}) {
  if (!['local', 'production'].includes(target)) throw new Error('Target must be local or production.')
  const contacts = await readSourceContacts(getLineContactsSpreadsheetId())
  const sourceSummary = {
    contacts: contacts.length,
    withPictureUrl: contacts.filter((contact) => Boolean(contact.pictureUrl)).length,
  }
  if (dryRun) return { ...sourceSummary, applied: false }

  const connectionString = await resolveDatabaseConnectionString(target)
  const database = getDatabase({ connectionString })
  const pool = database.pool
  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    await upsertContacts(client, contacts)
    const result = await client.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE picture_url <> '')::int AS with_picture_url
         FROM line_contacts`,
    )
    await client.query('COMMIT')
    return {
      ...sourceSummary,
      backendTotal: Number(result.rows[0]?.total || 0),
      backendWithPictureUrl: Number(result.rows[0]?.with_picture_url || 0),
      applied: true,
    }
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client?.release()
    await pool.end?.()
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    const options = parseLineContactsSyncArgs(process.argv.slice(2))
    const result = await syncLineContactsToDatabase(options)
    console.log(`LINE contacts ${result.applied ? 'synced' : 'dry run'}: ${JSON.stringify(result)}`)
  } catch (error) {
    console.error(`sync:line-contacts failed: ${error instanceof Error ? error.message : 'Unknown error.'}`)
    process.exitCode = 1
  }
}
