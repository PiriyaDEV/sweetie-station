import { execFile, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { getDatabase } from '@netlify/database'
import { normalizeMasterWorkbook } from '../netlify/lib/master-transform.mjs'
import { getSpreadsheetSheetsById, readGoogleSnapshot, readLineContacts, readLineMessages, readSpreadsheetValuesById } from '../netlify/lib/google-sheets.mjs'
import { renderGeneratedCatalog } from './sheet-transform.mjs'

const execFileAsync = promisify(execFile)
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const IMAGE_EXTRACTOR = resolve(ROOT, 'scripts', 'extract-sheet-images.py')
const MASTER_TITLE = process.env.SWEETIE_MASTER_TITLE || 'รายรับ-รายจ่าย 69'
const MASTER_SPREADSHEET_ID = process.env.SWEETIE_MASTER_SPREADSHEET_ID || '1rCwTpxSX0dCoqa7qFBaVEOGGcpmkyVZkWbECbDNlp6s'
const INSERT_BATCH_SIZE = 40

function normalizedTabKey(title) {
  return String(title ?? '').trim().toLocaleLowerCase('th-TH').replace(/[^\p{L}\p{N}]+/gu, '')
}

function parseArgs(args) {
  let target = 'production'
  let dryRun = false
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument === '--dry-run') dryRun = true
    else if (argument === '--target') target = args[++index] || ''
    else if (argument.startsWith('--target=')) target = argument.slice('--target='.length)
    else throw new Error(`Unknown sync:be argument: ${argument}`)
  }
  if (!['local', 'production'].includes(target)) throw new Error('Target must be local or production.')
  return { target, dryRun }
}

export function databaseStatusArgs(target) {
  if (!['local', 'production'].includes(target)) throw new Error('Target must be local or production.')
  const args = ['database', 'status']
  if (target === 'production') args.push('--branch', 'production')
  args.push('--show-credentials', '--json')
  return args
}

function redactConnectionStrings(value) {
  return String(value || '').replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, 'postgres://[redacted]')
}

export function getProductionDatabaseConnectionString(environment = process.env) {
  const connectionString = String(environment.SWEETIE_PRODUCTION_DB_URL || '').trim()
  if (!connectionString) return null
  let parsed
  try { parsed = new URL(connectionString) } catch { throw new Error('SWEETIE_PRODUCTION_DB_URL must be a valid PostgreSQL connection URL.') }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error('SWEETIE_PRODUCTION_DB_URL must be a valid PostgreSQL connection URL.')
  }
  return connectionString
}

async function resolveDatabaseConnectionString(target) {
  if (target === 'production') {
    const override = getProductionDatabaseConnectionString()
    if (override) return override
  }
  const childEnv = { ...process.env }
  if (target === 'local') delete childEnv.NETLIFY_DB_URL
  const result = spawnSync('netlify', databaseStatusArgs(target), { encoding: 'utf8', timeout: 30_000, maxBuffer: 2 * 1024 * 1024, env: childEnv })
  if (result.error || result.status !== 0) {
    const detail = redactConnectionStrings(result.stderr || result.error?.message || '').trim()
    const guidance = target === 'production'
      ? 'Check Netlify CLI authentication, site linking, and that the production database branch has been provisioned.'
      : 'Start `npm run dev` in another terminal so its local database stays running, then retry.'
    throw new Error(`Could not resolve the ${target} Netlify Database connection. ${guidance}${detail ? ` Netlify CLI: ${detail}` : ''}`)
  }
  let status
  try { status = JSON.parse(result.stdout) } catch { throw new Error('Netlify CLI did not return database status JSON.') }
  const connectionString = status.database?.connectionString
  if (!connectionString) {
    const guidance = target === 'production'
      ? 'Deploy the app and migration first, and confirm the production branch exists.'
      : 'Start `npm run dev` in another terminal so its local database stays running, then retry.'
    throw new Error(`No ${target} Netlify Database connection is available. ${guidance}`)
  }
  return connectionString
}

async function extractMasterWorkbook() {
  if (process.env.SWEETIE_MASTER_EXPORT_JSON_FILE) {
    return JSON.parse(await readFile(process.env.SWEETIE_MASTER_EXPORT_JSON_FILE, 'utf8'))
  }
  const workbookPath = process.env.SWEETIE_MASTER_XLSX_FILE
  if (!workbookPath) throw new Error('Set SWEETIE_MASTER_XLSX_FILE in .env to a fresh XLSX export of the master spreadsheet.')
  const directory = await mkdtemp(join(tmpdir(), 'sweetie-sync-be-'))
  const output = join(directory, 'master.json')
  try {
    const result = await execFileAsync('python3', [IMAGE_EXTRACTOR, workbookPath, output], { maxBuffer: 1024 * 1024 })
    if (result.stdout.trim()) console.log(`Master XLSX parsed: ${result.stdout.trim()}`)
    return JSON.parse(await readFile(output, 'utf8'))
  } catch (error) {
    throw new Error(`Could not transform the master XLSX export. ${error instanceof Error ? error.message : 'Unknown error.'}`)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

function makeInsertQuery(table, columns, rows, jsonColumns = new Set(), suffix = '') {
  const values = []
  const tuples = rows.map((row) => `(${row.map((value, index) => {
    values.push(value == null ? null : jsonColumns.has(index) ? JSON.stringify(value) : value)
    const placeholder = `$${values.length}`
    return jsonColumns.has(index) ? `${placeholder}::jsonb` : placeholder
  }).join(',')})`)
  return { text: `INSERT INTO ${table} (${columns.join(',')}) VALUES ${tuples.join(',')} ${suffix}`, values }
}

async function insertBatches(client, table, columns, rows, { batchSize = INSERT_BATCH_SIZE, jsonColumns = new Set(), suffix = '' } = {}) {
  for (let start = 0; start < rows.length; start += batchSize) {
    const query = makeInsertQuery(table, columns, rows.slice(start, start + batchSize), jsonColumns, suffix)
    await client.query(query.text, query.values)
  }
}

async function readLegacyDemoData() {
  const [snapshot, contacts, messages] = await Promise.all([
    readGoogleSnapshot().catch(() => null),
    readLineContacts(false).catch(() => []),
    readLineMessages().catch(() => []),
  ])
  return { snapshot, contacts, messages }
}

async function seedLegacyAppData(client, legacy) {
  if (legacy.snapshot) {
    const existing = await client.query('SELECT 1 FROM app_state WHERE id=$1', ['shared'])
    if (!existing.rows.length) {
      await client.query('INSERT INTO app_state (id,snapshot,updated_at) VALUES ($1,$2::jsonb,$3)', [
        'shared', JSON.stringify(legacy.snapshot), Number(legacy.snapshot.updatedAt) || Date.now(),
      ])
    }
    const legacySheets = Array.isArray(legacy.snapshot.localSheets) ? legacy.snapshot.localSheets : []
    for (const sheet of legacySheets) {
      if (!sheet || !sheet.gid || !['sales', 'haul'].includes(sheet.kind) || !sheet.monthKey) continue
      const id = String(sheet.gid)
      const nextRow = Math.max(2, ...(legacy.snapshot.localOrdersBySheet?.[sheet.id] || []).map((order) => Number(order.sheetRow) + 1 || 2))
      await client.query(
        `INSERT INTO app_sheets (id,title,title_key,kind,month_key,year,custom_name,source_tab_id,display_order,is_active,next_row,updated_at)
         VALUES ($1,$2,'',$3,$4,$5,$2,NULL,1000,TRUE,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [id, String(sheet.customName || sheet.title || 'Custom sheet'), sheet.kind, sheet.monthKey, Number(sheet.year) || new Date().getFullYear(), nextRow, Date.now()],
      )
    }
  }
  if (legacy.contacts.length) {
    const current = await client.query('SELECT COUNT(*)::int AS count FROM line_contacts')
    if (Number(current.rows[0]?.count || 0) === 0) {
      await insertBatches(client, 'line_contacts', ['line_user_id','display_name','picture_url','updated_at'], legacy.contacts.map((item) => [
        String(item.lineUserId), String(item.displayName || ''), String(item.pictureUrl || ''), Number(item.updatedAt) || Date.now(),
      ]), { suffix: 'ON CONFLICT (line_user_id) DO NOTHING' })
    }
  }
  if (legacy.messages.length) {
    const current = await client.query('SELECT COUNT(*)::int AS count FROM line_messages')
    if (Number(current.rows[0]?.count || 0) === 0) {
      await insertBatches(client, 'line_messages', ['message_id','line_user_id','sender','text','timestamp','unsent'], legacy.messages.filter((item) => item.messageId).map((item) => [
        String(item.messageId), String(item.lineUserId || ''), String(item.sender || ''), String(item.text || ''), Number(item.timestamp) || 0, Boolean(item.unsent),
      ]), { suffix: 'ON CONFLICT (message_id) DO NOTHING' })
    }
  }
}

async function replaceMasterSnapshot(client, normalized, syncId) {
  await client.query("DELETE FROM orders WHERE source_type = 'master'")
  await client.query('DELETE FROM master_rows')

  const rawTabs = normalized.rawTabs.map((tab) => [
    tab.id, tab.title, tab.sourceSheetId, tab.sourcePosition, tab.headers, tab.imageColumns,
    tab.appSheetId, syncId, Date.now(),
  ])
  await insertBatches(client, 'master_tabs', [
    'id','title','source_sheet_id','source_position','headers','image_columns','app_sheet_id','sync_run_id','updated_at',
  ], rawTabs, {
    jsonColumns: new Set([4,5]),
    suffix: 'ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,source_sheet_id=EXCLUDED.source_sheet_id,source_position=EXCLUDED.source_position,headers=EXCLUDED.headers,image_columns=EXCLUDED.image_columns,app_sheet_id=EXCLUDED.app_sheet_id,sync_run_id=EXCLUDED.sync_run_id,updated_at=EXCLUDED.updated_at',
  })

  const rawRows = normalized.rawTabs.flatMap((tab) => tab.rows.map((row) => [tab.id, row.rowNumber, row.cells, row.images, syncId]))
  await insertBatches(client, 'master_rows', ['tab_id','row_number','cells','images','sync_run_id'], rawRows, {
    jsonColumns: new Set([2,3]), suffix: 'ON CONFLICT (tab_id,row_number) DO UPDATE SET cells=EXCLUDED.cells,images=EXCLUDED.images,sync_run_id=EXCLUDED.sync_run_id',
  })

  const rawTabByAppSheet = new Map(normalized.rawTabs.filter((tab) => tab.appSheetId).map((tab) => [tab.appSheetId, tab.id]))
  const appSheets = normalized.appSheets.map((sheet, index) => {
    const rawTab = normalized.rawTabs.find((tab) => tab.appSheetId === sheet.id)
    const nextRow = Math.max(2, ...(rawTab?.rows.map((row) => row.rowNumber + 1) || [2]))
    return [sheet.id,sheet.customName || sheet.titleKey || sheet.id,sheet.titleKey || '',sheet.kind,sheet.monthKey,sheet.year,sheet.customName || null,
      rawTabByAppSheet.get(sheet.id) || null,index,true,nextRow,Date.now()]
  })
  await insertBatches(client, 'app_sheets', ['id','title','title_key','kind','month_key','year','custom_name','source_tab_id','display_order','is_active','next_row','updated_at'], appSheets, {
    suffix: 'ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title,title_key=EXCLUDED.title_key,kind=EXCLUDED.kind,month_key=EXCLUDED.month_key,year=EXCLUDED.year,custom_name=EXCLUDED.custom_name,source_tab_id=EXCLUDED.source_tab_id,display_order=EXCLUDED.display_order,is_active=TRUE,next_row=GREATEST(app_sheets.next_row,EXCLUDED.next_row),updated_at=EXCLUDED.updated_at',
  })
  const appIds = normalized.appSheets.map((sheet) => sheet.id)
  await client.query('UPDATE app_sheets SET is_active=FALSE,updated_at=$1 WHERE source_tab_id IS NOT NULL AND NOT (id=ANY($2::text[]))', [Date.now(), appIds])
  await client.query('DELETE FROM master_tabs WHERE sync_run_id <> $1', [syncId])

  const orderRows = normalized.orders.map((order) => {
    const sourceTabId = rawTabByAppSheet.get(order.sheetId) || null
    const now = Date.now()
    return [order.id,order.sheetId,sourceTabId,order.sourceKey,'master',order.sheetRow,order.day,order.lineName,order.lineUserId,order.customerName,
      order.paymentStatus,order.shippingStatus,order.exchangeRate,order.isCampaign,order.campaignDiscount,order.grossSales,order.totalSales,
      order.bankTotal,order.depositTotal,order.profitAmount,order.profitPercent,order.quantity,syncId,now,now]
  })
  const orderColumns=['id','sheet_id','source_tab_id','source_key','source_type','sheet_row','day','line_name','line_user_id','customer_name','payment_status','shipping_status','exchange_rate','is_campaign','campaign_discount','gross_sales','total_sales','bank_total','deposit_total','profit_amount','profit_percent','quantity','sync_run_id','created_at','updated_at']
  const insertedOrderIds = new Set()
  for (let start=0;start<orderRows.length;start+=INSERT_BATCH_SIZE) {
    const query=makeInsertQuery('orders',orderColumns,orderRows.slice(start,start+INSERT_BATCH_SIZE))
    const inserted=await client.query(`${query.text} ON CONFLICT (source_key) DO NOTHING RETURNING id`,query.values)
    for(const row of inserted.rows) insertedOrderIds.add(row.id)
  }
  const lineRows=[]
  for(const order of normalized.orders){
    if(!insertedOrderIds.has(order.id)) continue
    const sourceTabId=rawTabByAppSheet.get(order.sheetId)||null
    order.lines.forEach((line,index)=>lineRows.push([
      `${order.id}:${index}`,order.id,index,sourceTabId,line.sourceRow,line.itemName,line.imageName,line.quantity,line.salePrice,line.bankAmount,
      line.depositAmount,line.profitAmount,line.profitPercent,line.costRMB,line.costTHB,null,line.attributes,
    ]))
  }
  await insertBatches(client,'order_lines',['id','order_id','line_index','source_tab_id','source_row','item_name','image_name','quantity','sale_price','bank_amount','deposit_amount','profit_amount','profit_percent','cost_rmb','cost_thb','images','attributes'],lineRows,{jsonColumns:new Set([15,16])})
  return { rawRows: rawRows.length, importedOrders: insertedOrderIds.size, importedLines: lineRows.length }
}

export async function syncMasterToDatabase({ target = 'production', dryRun = false } = {}) {
  const productionConnectionString = !dryRun && target === 'production' ? await resolveDatabaseConnectionString(target) : null
  const extracted = await extractMasterWorkbook()
  const masterMetadata = await getSpreadsheetSheetsById(MASTER_SPREADSHEET_ID)
  const canonicalSheets = new Map(masterMetadata.sheets.map((sheet) => [normalizedTabKey(sheet.title), sheet]))
  const masterValues = await readSpreadsheetValuesById(MASTER_SPREADSHEET_ID, masterMetadata.sheets)
  const valuesByTitle = new Map(masterMetadata.sheets.map((sheet, index) => [normalizedTabKey(sheet.title), masterValues[index]]))
  extracted.sheets = extracted.sheets.map((sheet) => {
    const key = normalizedTabKey(sheet.title)
    const canonical = canonicalSheets.get(key)
    if (!canonical) throw new Error(`XLSX tab “${sheet.title}” does not match a live master tab name; export the latest master workbook and retry.`)
    const values = valuesByTitle.get(key) || []
    const imageRows = sheet.imagesByRow || {}
    const rows = values.slice(1).map((cells, index) => ({ rowNumber: index + 2, cells: cells || [] }))
    const presentRows = new Set(rows.map((row) => row.rowNumber))
    for (const [rowNumber, images] of Object.entries(imageRows)) {
      const numericRow = Number(rowNumber)
      if (!presentRows.has(numericRow)) rows.push({ rowNumber: numericRow, cells: [], images })
    }
    for (const row of rows) row.images = imageRows[String(row.rowNumber)] || []
    rows.sort((a, b) => a.rowNumber - b.rowNumber)
    return { ...sheet, title: canonical.title, sourceSheetId: canonical.sheetId, headers: values[0] || sheet.headers, rows }
  })
  const normalized = normalizeMasterWorkbook(extracted, masterMetadata.title || MASTER_TITLE)
  if (!normalized.appSheets.length) throw new Error('The master XLSX has no supported order/haul tabs.')
  const counts = {
    sourceTabs: normalized.rawTabs.length,
    appSheets: normalized.appSheets.length,
    orders: normalized.orders.length,
    lines: normalized.orders.reduce((sum, order) => sum + order.lines.length, 0),
    images: normalized.rawTabs.reduce((sum, tab) => sum + tab.rows.reduce((rowSum, row) => rowSum + row.images.length, 0), 0),
  }
  console.log(`Master transformed: ${counts.sourceTabs} tabs, ${counts.appSheets} app sheets, ${counts.orders} orders, ${counts.lines} lines, ${counts.images} images.`)
  if (dryRun) return { counts, applied: false }

  const connectionString = productionConnectionString || await resolveDatabaseConnectionString(target)
  const db = getDatabase({ connectionString })
  const pool = db.pool
  const syncId = randomUUID()
  const legacy = await readLegacyDemoData()
  let client
  let runRecorded = false
  let committed = false
  try {
    client = await pool.connect()
    await client.query('INSERT INTO master_sync_runs (id,source_title,status,started_at) VALUES ($1,$2,$3,$4)', [syncId, MASTER_TITLE, 'running', Date.now()])
    runRecorded = true
    await client.query('BEGIN')
    await seedLegacyAppData(client, legacy)
    const imported = await replaceMasterSnapshot(client, normalized, syncId)
    const summary = { ...counts, ...imported, target }
    await client.query('UPDATE master_sync_runs SET status=$2,finished_at=$3,sheet_count=$4,row_count=$5,order_count=$6,line_count=$7,image_count=$8,summary=$9::jsonb WHERE id=$1', [
      syncId, 'completed', Date.now(), counts.sourceTabs, imported.rawRows, imported.importedOrders, imported.importedLines, counts.images, JSON.stringify(summary),
    ])
    await client.query('COMMIT')
    committed = true

    const catalog = normalized.appSheets.map((sheet) => ({ ...sheet, gid: sheet.id }))
    const catalogPath = resolve(ROOT, 'src', 'sheets.generated.ts')
    const tempCatalogPath = `${catalogPath}.tmp`
    await writeFile(tempCatalogPath, renderGeneratedCatalog(catalog), { flag: 'w' })
    await rename(tempCatalogPath, catalogPath)
    console.log(`Netlify Database sync completed: ${JSON.stringify(summary)}`)
    console.log(`Generated application catalog: ${catalogPath}`)
    return { syncId, summary, catalogPath, applied: true }
  } catch (error) {
    if (client && !committed) {
      await client.query('ROLLBACK').catch(() => {})
      if (runRecorded) {
        await client.query('UPDATE master_sync_runs SET status=$2,finished_at=$3,summary=$4::jsonb WHERE id=$1', [syncId, 'failed', Date.now(), JSON.stringify({ target, error: error instanceof Error ? error.message : 'Unknown error.' })]).catch(() => {})
      }
    }
    if (target === 'production' && /permission denied|read.only|readonly/i.test(error instanceof Error ? error.message : String(error))) {
      throw new Error('The production database connection is read-only. In Netlify Dashboard → Database → Access control, enable “Allow personal access tokens full access to the production database”, or set a write-enabled URL in SWEETIE_PRODUCTION_DB_URL. Retry the sync, then disable broad token access when finished.')
    }
    throw error
  } finally {
    client?.release()
    await pool.end?.()
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2))
    syncMasterToDatabase(options).catch((error) => {
      console.error(`sync:be failed: ${error.message}`)
      process.exitCode = 1
    })
  } catch (error) {
    console.error(`sync:be failed: ${error instanceof Error ? error.message : 'Unknown error.'}`)
    process.exitCode = 2
  }
}
