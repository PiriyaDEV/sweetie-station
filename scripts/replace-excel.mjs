import { createSign, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { pathToFileURL } from 'node:url'
import { renderGeneratedCatalog, transformMasterSheets } from './sheet-transform.mjs'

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
const IMAGE_CELL_LIMIT = 48_000
const execFileAsync = promisify(execFile)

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
  const copiedSheets = []
  for (const sourceSheet of plan.sourceToCopy) {
    const copied = await copySheet(sheetsRequest, source.id, sourceSheet.sheetId, target.id)
    if (!Number.isInteger(copied.sheetId)) throw new Error(`Could not copy master tab “${sourceSheet.title}”.`)
    copiedSheets.push({ ...sourceSheet, sheetId: String(copied.sheetId) })
    renameRequests.push({
      updateSheetProperties: {
        properties: { sheetId: copied.sheetId, title: sourceSheet.title },
        fields: 'title',
      },
    })
  }
  if (renameRequests.length) await batchUpdate(sheetsRequest, target.id, renameRequests)

  await batchUpdate(sheetsRequest, target.id, [{ deleteSheet: { sheetId: markerId } }])
  return copiedSheets
}

function normalizedTitleKey(title) {
  return String(title ?? '').trim().toLocaleLowerCase('th-TH').replace(/[^\p{L}\p{N}]+/gu, '')
}

function normalizedHeaderKey(value) {
  return String(value ?? '').trim().toLocaleLowerCase('th-TH').replace(/[\s()（）]/g, '')
}

async function extractMasterImages() {
  const preExtractedPath = process.env.SWEETIE_MASTER_IMAGE_MAP_FILE
  if (preExtractedPath) {
    const extracted = JSON.parse(await readFile(preExtractedPath, 'utf8'))
    if (!Array.isArray(extracted.sheets)) throw new Error('Image map file is invalid.')
    return extracted
  }
  const workbookPath = process.env.SWEETIE_MASTER_XLSX_FILE
  if (!workbookPath) {
    throw new Error('Set SWEETIE_MASTER_XLSX_FILE to a fresh XLSX export of the master sheet so embedded images can be extracted.')
  }
  const tempDir = await mkdtemp(join(tmpdir(), 'sweetie-image-transform-'))
  const outputPath = join(tempDir, 'images.json')
  try {
    const { stdout } = await execFileAsync('python3', [
      resolve(REPO_ROOT, 'scripts', 'extract-sheet-images.py'),
      workbookPath,
      outputPath,
    ], { maxBuffer: 1024 * 1024 })
    if (stdout.trim()) console.log(`Embedded image extraction: ${stdout.trim()}`)
    const extracted = JSON.parse(await readFile(outputPath, 'utf8'))
    if (!Array.isArray(extracted.sheets)) throw new Error('Image extractor returned an invalid result.')
    return extracted
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown image extraction error.'
    throw new Error(`Could not extract images from the master XLSX export. ${detail}`)
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
}

function findExtractedImages(extracted, sheetTitle) {
  const key = normalizedTitleKey(sheetTitle)
  return extracted.sheets.find((sheet) => normalizedTitleKey(sheet.title) === key) || null
}

async function transformCopiedTabsForApp(sheetsRequest, spreadsheetId, copiedSheets, appDefinitions, extractedImages) {
  const definitionsByGid = new Map(appDefinitions.map((definition) => [String(definition.gid), definition]))
  const appTabs = copiedSheets.filter((sheet) => definitionsByGid.has(String(sheet.sheetId)))
  const insertRequests = []
  const headerRequests = []
  const imageWriteJobs = []
  const imageSummary = { transformedTabs: 0, imageCells: 0, imageObjects: 0 }

  for (const sheet of appTabs) {
    const definition = definitionsByGid.get(String(sheet.sheetId))
    const mediaSheet = findExtractedImages(extractedImages, sheet.title)
    const headers = mediaSheet?.headers || []
    const originalColumnCount = Math.max(1, Number(sheet.gridProperties?.columnCount) || headers.length || 1)
    const originalItemColumn = headers.findIndex((header) => normalizedHeaderKey(header) === 'รายการ')
    const itemColumn = originalItemColumn >= 0 ? originalItemColumn : Math.min(3, originalColumnCount - 1)
    const helperHeaderColumn = headers.findIndex((header) => normalizedHeaderKey(header) === 'sweetieimagedata')
    const helperColumn = helperHeaderColumn >= 0
      ? helperHeaderColumn + (helperHeaderColumn >= itemColumn ? 1 : 0)
      : originalColumnCount + 1

    insertRequests.push({
      insertDimension: {
        range: { sheetId: Number(sheet.sheetId), dimension: 'COLUMNS', startIndex: itemColumn, endIndex: itemColumn + 1 },
        inheritFromBefore: false,
      },
    })
    if (helperHeaderColumn < 0) {
      insertRequests.push({
        insertDimension: {
          range: { sheetId: Number(sheet.sheetId), dimension: 'COLUMNS', startIndex: originalColumnCount + 1, endIndex: originalColumnCount + 2 },
          inheritFromBefore: true,
        },
      })
    }

    const updatedImageColumns = Object.keys(mediaSheet?.imageColumns || {})
      .map(Number)
      .filter((column) => Number.isInteger(column) && column > 0)
      .map((column) => column - 1 + (column - 1 >= itemColumn ? 1 : 0))
      .sort((a, b) => a - b)
    const headerValues = new Map([[itemColumn, 'รายการ'], [helperColumn, 'Sweetie Image Data']])
    if (originalItemColumn >= 0) headerValues.set(originalItemColumn + 1, 'รูป')
    else {
      let imageLabel = 1
      for (const imageColumn of updatedImageColumns) {
        const originalColumn = imageColumn - (imageColumn >= itemColumn + 1 ? 1 : 0)
        if (!String(headers[originalColumn] ?? '').trim()) {
          headerValues.set(imageColumn, imageLabel === 1 ? 'รูป' : `รูป ${imageLabel}`)
          imageLabel += 1
        }
      }
    }

    for (const [columnIndex, value] of headerValues) {
      headerRequests.push({
        updateCells: {
          range: {
            sheetId: Number(sheet.sheetId), startRowIndex: 0, endRowIndex: 1,
            startColumnIndex: columnIndex, endColumnIndex: columnIndex + 1,
          },
          rows: [{ values: [{ userEnteredValue: { stringValue: value } }] }],
          fields: 'userEnteredValue',
        },
      })
    }
    headerRequests.push({
      updateDimensionProperties: {
        range: { sheetId: Number(sheet.sheetId), dimension: 'COLUMNS', startIndex: helperColumn, endIndex: helperColumn + 1 },
        properties: { hiddenByUser: true },
        fields: 'hiddenByUser',
      },
    })

    const rows = mediaSheet?.imagesByRow || {}
    const data = Object.entries(rows).map(([rowNumber, imageUrls]) => {
      const value = JSON.stringify(imageUrls)
      if (value.length > IMAGE_CELL_LIMIT) {
        throw new Error(`Image data for “${sheet.title}” row ${rowNumber} exceeds the Google Sheets cell limit.`)
      }
      return {
        range: `${quoteSheetTitle(sheet.title)}!${columnLabel(helperColumn)}${rowNumber}`,
        values: [[value]],
      }
    })
    if (data.length) imageWriteJobs.push({ sheet, data })
    imageSummary.transformedTabs += 1
    imageSummary.imageCells += data.length
    imageSummary.imageObjects += Object.values(rows).reduce((sum, urls) => sum + urls.length, 0)
    // Ensure this generated tab has the same stable model/GID that the client catalog will use.
    if (String(definition.gid) !== String(sheet.sheetId)) throw new Error(`Internal sheet mapping mismatch for “${sheet.title}”.`)
  }

  if (insertRequests.length) await batchUpdate(sheetsRequest, spreadsheetId, insertRequests)
  if (headerRequests.length) await batchUpdate(sheetsRequest, spreadsheetId, headerRequests)
  for (const job of imageWriteJobs) {
    await sheetsRequest(`spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'RAW', data: job.data }),
    })
  }
  return imageSummary
}

function printPlan(source, target, plan, appTransform) {
  console.log(`Master source: ${source.title} (${source.id})`)
  console.log(`Demo target:   ${target.title} (${target.id})`)
  console.log(`Tabs to copy from master (${plan.sourceToCopy.length}):`)
  for (const sheet of plan.sourceToCopy) console.log(`  + ${sheet.title}`)
  console.log(`Tabs to replace in demo (${plan.targetToReplace.length}):`)
  for (const sheet of plan.targetToReplace) console.log(`  − ${sheet.title}`)
  console.log(`Tabs preserved in demo (${plan.preserved.length}):`)
  for (const sheet of plan.preserved) console.log(`  = ${sheet.title}`)
  console.log('Protected names include Sweetie App Data and LINE Contact(s)/LINE Message(s).')
  console.log(`App sheet definitions generated from master titles (${appTransform.definitions.length}):`)
  for (const sheet of appTransform.definitions) console.log(`  ${sheet.kind}/${sheet.monthKey}/${sheet.year}: ${sheet.customName}`)
  if (appTransform.unsupported.length) {
    console.log(`Copied tabs not represented as app order sheets (${appTransform.unsupported.length}):`)
    for (const sheet of appTransform.unsupported) console.log(`  ! ${sheet.title} — ${sheet.reason}`)
  }
}

export async function runReplacement({ apply = false } = {}) {
  if (SOURCE_SPREADSHEET_ID === TARGET_SPREADSHEET_ID) throw new Error('Source and target spreadsheet IDs must be different.')
  const credentials = await loadCredentials()
  const accessToken = await getAccessToken(credentials)
  const sheetsRequest = createSheetsClient(accessToken)
  const source = await getSpreadsheet(sheetsRequest, SOURCE_SPREADSHEET_ID)
  const target = await getSpreadsheet(sheetsRequest, TARGET_SPREADSHEET_ID)
  const plan = createReplacementPlan(source.sheets, target.sheets)

  const appTransform = transformMasterSheets(source.title, plan.sourceToCopy)
  if (!appTransform.definitions.length) throw new Error('Master has no tabs that can be mapped to the app order model.')
  printPlan(source, target, plan, appTransform)
  const extractedImages = apply ? await extractMasterImages() : null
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
    const copiedSheets = await replaceTabs(sheetsRequest, source, target, plan)
    const transformed = transformMasterSheets(source.title, copiedSheets)
    const imageSummary = await transformCopiedTabsForApp(sheetsRequest, target.id, copiedSheets, transformed.definitions, extractedImages)
    console.log(`Image/column transform applied: ${imageSummary.transformedTabs} app tabs, ${imageSummary.imageCells} image rows, ${imageSummary.imageObjects} images.`)
    const catalogPath = resolve(REPO_ROOT, 'src', 'sheets.generated.ts')
    const temporaryCatalogPath = `${catalogPath}.tmp`
    await writeFile(temporaryCatalogPath, renderGeneratedCatalog(transformed.definitions), { flag: 'w' })
    await rename(temporaryCatalogPath, catalogPath)
    console.log(`App sheet catalog generated: ${catalogPath}`)
  } catch (error) {
    throw new Error(`Replacement stopped or app catalog generation failed. The JSON backup is at ${backupPath}. ${error.message}`)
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
