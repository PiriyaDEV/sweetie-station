# Sync Master Excel to Netlify Database

`npm run sync:be` imports the Real Master Data workbook into Netlify Database. The application reads and writes orders, item images, settings, expenses, and LINE contacts through Netlify Database; it no longer uses either Google Sheet as its live order backend. The demo spreadsheet is kept as a separate mirror/test workbook.

## Data model

- `master_tabs` and `master_rows`: preserve the imported workbook tab/row structure, including tabs that are not order sheets.
- `app_sheets`: app-visible monthly sales and haul sheets.
- `orders` and `order_lines`: normalized app order records; item names, amounts, statuses, costs, images, and attributes are stored separately.
- `app_state`: shared settings, expenses, and custom app-sheet metadata.
- `line_contacts`: imported once with `npm run sync:line-contacts`; after that, application profile updates are stored in Netlify Database through LINE webhooks.

- `line_messages`: imported from the preserved demo tab once.

The contacts importer reads only the `LINE Contacts` tab once and writes only to the Netlify Database `line_contacts` table. It does not modify Google Sheets. The app’s `/api/line-contacts` reads from Netlify Database, and the LINE webhook saves refreshed profiles there.

```bash
npm run sync:line-contacts -- --dry-run
npm run sync:line-contacts
```

The sync is idempotent for master-sourced rows. App-created orders and app overrides are not deleted by later master syncs.

## Requirements

1. Use Node.js 22.12 or newer (`nvm use` reads `.nvmrc`).
2. Keep the service account values in the ignored `.env` file. The account needs read access to the Google Sheets files used for the initial migration.
3. Export the latest master Google Sheet as **Microsoft Excel (.xlsx)** and set its local path in `.env`:

   ```dotenv
   SWEETIE_MASTER_XLSX_FILE="/absolute/path/to/master-export.xlsx"
   ```

4. Install the Python image extraction dependencies once:

   ```bash
   python3 -m pip install -r scripts/requirements-image-transform.txt
   ```

5. For local development, apply the schema once with `npm run db:migrate:local`. Local sync needs a running Netlify Dev process because its database connection is only available while that process is alive.

Netlify applies `netlify/database/migrations` when the application is deployed. The production database branch is not available until Netlify has deployed/provisioned the database.

## Commands

### Preview the transform without writing

```bash
npm run sync:be:local -- --dry-run
```

### Sync the master workbook to the local Netlify Database

In terminal 1, start Netlify Dev and leave it running:

```bash
npm run dev
```

In terminal 2, run the local sync (it connects to that live local database and does not save the temporary connection URL into `.env`):

```bash
npm run sync:be:local
```

### Sync the master workbook to the production Netlify Database

```bash
npm run sync:be
```

By default, Netlify CLI/API credentials are read-only for the production branch. A Team Owner can either enable **Allow personal access tokens full access to the production database** in the Netlify dashboard, or put a write-enabled connection string in the ignored local `.env` file as `SWEETIE_PRODUCTION_DB_URL="postgresql://…"`. The script validates the URL shape, keeps it in memory, and never logs it. Do not commit or paste this value into chat. If broad token access is enabled for a one-time sync, turn it off after the sync. The production branch and migrations must already exist; deploy the app/migration first if they do not.

For subsequent master updates: export a fresh XLSX file, update `SWEETIE_MASTER_XLSX_FILE` if the file path changed, then run `npm run sync:be` again. The master workbook is read-only; the command writes to Netlify Database, not to the master or demo spreadsheet.

## Demo spreadsheet

`npm run replace:excel -- --apply` remains available to refresh the demo spreadsheet mirror. It does not update the Netlify Database or the app catalog. Do not use it as the app's production data sync.

## Safety and files

- Local Netlify DB connection strings, Google credentials, XLSX exports, and backups belong in ignored local files and must not be committed.
- Each DB sync records a run in `master_sync_runs` and imports in one database transaction.
- The script writes the refreshed `src/sheets.generated.ts` catalog after a successful sync. Build the app after syncing so the bundle includes the current catalog.
