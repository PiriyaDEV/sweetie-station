import { createSign, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathToFileURL } from 'node:url'

const SOURCE_SPREADSHEET_ID = '1rCwTpxSX0dCoqa7qFBaVEOGGcpmkyVZkWbECbDNlp6s'
const TARGET_SPREADSHEET_ID = '1Y5z_jWtQd5-dxG_hWQlHYWNWtR4giR6k8tAwpmqRF5w'
const PRESERVED_SHEET_NAMES = new Set([
  'sweetie app data',
  'line contact',
  'line contacts',
  'line message',
  'line messages',
])
const API_ROOT = 'https://sheets.googleapis.com/v4'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BACKUP_DIR = resolve(REPO_ROOT, 'backups', 'replace-excel')
const BACKUP_ROW_CHUNK_SIZE = 500

function normalizeSheetName(name) {
  return String(name ?? '').trim().toLocaleLowerCase('en-US')
}

export function isPreservedSheet(name) {
  return PRESERVED_SHEET_NAMES.has(normalizeSheetName(name))
}

export function createReplacementPlan(sourceSheets, targetSheets) {
  const sourceToCopy = sourceSheets.filter(({ title }) => !isPreservedSheet(title))
  const targetToReplace = targetSheets.filter(({ title }) => !isPreservedSheet(title))
  const preserved = targetSheets.filter(({ title }) => isPreservedSheet(title))

  if (sourceToCopy.length === 0) {
    throw new Error('The master spreadsheet has no replaceable tabs; refusing to empty the demo spreadsheet.')
  }

  return { sourceToCopy, targetToReplace, preserved }
}

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

async function loadCredentials() {
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON
  const credentialsFile = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || process.env.GOOGLE_APPLICATION_CREDENTIALS
  if (!raw && credentialsFile) raw = await readFile(credentialsFile, 'utf8')

  let credentials
  if (raw) {
    try {
      credentials = JSON.parse(raw)
    } catch {
      throw new Error('Google service-account credentials are not valid JSON.')
    }
  } else if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    credentials = {
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      private_key: process.env.GOOGLE_PRIVATE_KEY,
    }
  } else {
    throw new Error(
      'Google Sheets credentials are missing. Set GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_SERVICE_ACCOUNT_FILE, or both GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY; the service account needs read access to the master and edit access to the demo spreadsheet.',
    )
  }

  if (!credentials.client_email || !credentials.private_key) {
    throw new Error('Google service-account credentials must include client_email and private_key.')
  }
  credentials.private_key = credentials.private_key.replaceAll('\\n', '\n')
  return credentials
}

async function getAccessToken(credentials) {
  const issuedAt = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = base64url(JSON.stringify({
    iss: credentials.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600,
  }))
  const unsigned = `${header}.${payload}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  signer.end()
  const assertion = `${unsigned}.${signer.sign(credentials.private_key, 'base64url')}`

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.access_token) {
    throw new Error(`Google OAuth failed (${response.status}): ${data.error_description || data.error || 'no access token returned'}`)
  }
  return data.access_token
}

function createSheetsClient(accessToken) {
  return async function sheetsRequest(path, options = {}) {
    const response = await fetch(`${API_ROOT}/${path}`, {
      ...options,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...options.headers,
      },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const message = body.error?.message || `Google Sheets API returned ${response.status}.`
      throw new Error(message)
    }
    return body
  }
}

async function getSpreadsheet(sheetsRequest, spreadsheetId) {
  const fields = encodeURIComponent('spreadsheetId,properties.title,sheets.properties(sheetId,title,index,gridProperties(rowCount,columnCount))')
  const data = await sheetsRequest(`spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${fields}`)
  return {
    id: data.spreadsheetId,
    title: data.properties?.title || '(untitled spreadsheet)',
    sheets: (data.sheets || []).map(({ properties }) => properties),
  }
}

async function batchUpdate(sheetsRequest, spreadsheetId, requests) {
  return sheetsRequest(`spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  })
}

async function copySheet(sheetsRequest, sourceId, sourceSheetId, destinationId) {
  return sheetsRequest(`spreadsheets/${encodeURIComponent(sourceId)}/sheets/${sourceSheetId}:copyTo`, {
    method: 'POST',
    body: JSON.stringify({ destinationSpreadsheetId: destinationId }),
  })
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

function quoteSheetTitle(title) {
  return `'${String(title).replaceAll("'", "''")}'`
}

async function backupTargetToJson(sheetsRequest, target) {
  const timestamp = new Date().toISOString()
  const rangeEntries = []
  const tabRecords = target.sheets.map((sheet) => ({
    sheetId: sheet.sheetId,
    title: sheet.title,
    index: sheet.index,
    gridProperties: sheet.gridProperties,
    valueRenderOption: 'FORMULA',
    dateTimeRenderOption: 'SERIAL_NUMBER',
    chunks: [],
  }))

  for (let tabIndex = 0; tabIndex < target.sheets.length; tabIndex++) {
    const sheet = target.sheets[tabIndex]
    const rowCount = Math.max(1, Number(sheet.gridProperties?.rowCount) || 1)
    const columnCount = Math.max(1, Number(sheet.gridProperties?.columnCount) || 1)
    if (rowCount > 100_000) {
      throw new Error(`Demo tab “${sheet.title}” has more than 100,000 rows; refusing to replace without a complete JSON backup.`)
    }

    for (let startRow = 1; startRow <= rowCount; startRow += BACKUP_ROW_CHUNK_SIZE) {
      const endRow = Math.min(rowCount, startRow + BACKUP_ROW_CHUNK_SIZE - 1)
      const range = `${quoteSheetTitle(sheet.title)}!A${startRow}:${columnLabel(columnCount - 1)}${endRow}`
      rangeEntries.push({ tabIndex, startRow, endRow, range })
    }
  }

  const params = new URLSearchParams({ valueRenderOption: 'FORMULA', dateTimeRenderOption: 'SERIAL_NUMBER' })
  for (const entry of rangeEntries) params.append('ranges', entry.range)
  const result = await sheetsRequest(
    `spreadsheets/${encodeURIComponent(target.id)}/values:batchGet?${params.toString()}`,
  )
  if (!Array.isArray(result.valueRanges) || result.valueRanges.length !== rangeEntries.length) {
    throw new Error('Google Sheets returned an incomplete JSON backup response; refusing to replace any tabs.')
  }
  result.valueRanges.forEach((valueRange, index) => {
    const entry = rangeEntries[index]
    tabRecords[entry.tabIndex].chunks.push({
      startRow: entry.startRow,
      endRow: entry.endRow,
      values: valueRange.values || [],
    })
  })

  const backup = {
    formatVersion: 1,
    createdAt: timestamp,
    purpose: 'Pre-replacement snapshot of the demo spreadsheet. Cell formulas are stored as formulas; formatting and other sheet metadata are not included.',
    spreadsheet: { id: target.id, title: target.title },
    tabs: tabRecords,
  }
  await mkdir(BACKUP_DIR, { recursive: true })
  const filename = `demo-${timestamp.replaceAll(':', '-').replaceAll('.', '-')}.json`
  const backupPath = resolve(BACKUP_DIR, filename)
  const temporaryPath = `${backupPath}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(backup, null, 2)}\n`, { flag: 'wx' })
  await rename(temporaryPath, backupPath)
  return backupPath
}

async function replaceTabs(sheetsRequest, source, target, plan) {
  // Keep at least one tab in the destination while old tabs are deleted and source tabs are copied.
  const markerTitle = `__replace_in_progress_${randomUUID().slice(0, 8)}`
  const marker = await batchUpdate(sheetsRequest, target.id, [
    { addSheet: { properties: { title: markerTitle, gridProperties: { rowCount: 1, columnCount: 1 } } } },
  ])
  const markerId = marker.replies?.[0]?.addSheet?.properties?.sheetId
  if (!Number.isInteger(markerId)) throw new Error('Could not create the temporary safety tab.')

  if (plan.targetToReplace.length) {
    await batchUpdate(sheetsRequest, target.id, plan.targetToReplace.map((sheet) => ({
      deleteSheet: { sheetId: sheet.sheetId },
    })))
  }

  const renameRequests = []
  for (const sourceSheet of plan.sourceToCopy) {
    const copied = await copySheet(sheetsRequest, source.id, sourceSheet.sheetId, target.id)
    if (!Number.isInteger(copied.sheetId)) throw new Error(`Could not copy master tab “${sourceSheet.title}”.`)
    renameRequests.push({
      updateSheetProperties: {
        properties: { sheetId: copied.sheetId, title: sourceSheet.title },
        fields: 'title',
      },
    })
  }
  if (renameRequests.length) await batchUpdate(sheetsRequest, target.id, renameRequests)

  await batchUpdate(sheetsRequest, target.id, [{ deleteSheet: { sheetId: markerId } }])
}

function printPlan(source, target, plan) {
  console.log(`Master source: ${source.title} (${source.id})`)
  console.log(`Demo target:   ${target.title} (${target.id})`)
  console.log(`Tabs to copy from master (${plan.sourceToCopy.length}):`)
  for (const sheet of plan.sourceToCopy) console.log(`  + ${sheet.title}`)
  console.log(`Tabs to replace in demo (${plan.targetToReplace.length}):`)
  for (const sheet of plan.targetToReplace) console.log(`  − ${sheet.title}`)
  console.log(`Tabs preserved in demo (${plan.preserved.length}):`)
  for (const sheet of plan.preserved) console.log(`  = ${sheet.title}`)
  console.log('Protected names include Sweetie App Data and LINE Contact(s)/LINE Message(s).')
}

export async function runReplacement({ apply = false } = {}) {
  if (SOURCE_SPREADSHEET_ID === TARGET_SPREADSHEET_ID) throw new Error('Source and target spreadsheet IDs must be different.')
  const credentials = await loadCredentials()
  const accessToken = await getAccessToken(credentials)
  const sheetsRequest = createSheetsClient(accessToken)
  const source = await getSpreadsheet(sheetsRequest, SOURCE_SPREADSHEET_ID)
  const target = await getSpreadsheet(sheetsRequest, TARGET_SPREADSHEET_ID)
  const plan = createReplacementPlan(source.sheets, target.sheets)

  printPlan(source, target, plan)
  const backupPath = await backupTargetToJson(sheetsRequest, target)
  console.log(`\nJSON backup saved: ${backupPath}`)

  if (!apply) {
    console.log('Dry run only; no spreadsheet data was changed. Run `npm run replace:excel -- --apply` to replace the demo tabs.')
    return { source, target, plan, backupPath, applied: false }
  }

  if (plan.targetToReplace.length === 0 && plan.sourceToCopy.length === 0) {
    console.log('Nothing to replace.')
    return { source, target, plan, backupPath, applied: true }
  }

  try {
    await replaceTabs(sheetsRequest, source, target, plan)
  } catch (error) {
    throw new Error(`Replacement stopped after a partial change. The JSON backup is at ${backupPath}. ${error.message}`)
  }

  console.log(`\nReplacement complete. Preserved ${plan.preserved.length} demo tab(s); copied ${plan.sourceToCopy.length} master tab(s).`)
  return { source, target, plan, backupPath, applied: true }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const args = process.argv.slice(2)
  const unknownArgs = args.filter((arg) => arg !== '--apply' && arg !== '--dry-run')
  if (unknownArgs.length) {
    console.error(`Unknown argument(s): ${unknownArgs.join(', ')}`)
    process.exitCode = 2
  } else {
    runReplacement({ apply: args.includes('--apply') }).catch((error) => {
      console.error(`Replace Excel failed: ${error.message}`)
      process.exitCode = 1
    })
  }
}
