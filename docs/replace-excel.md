# วิธีแทนข้อมูล Google Sheets สำหรับ Sweetie Station

สคริปต์ `replace:excel` ใช้คัดลอกแท็บจาก **Real Master Data** ไปแทนแท็บใน **Demo Sheet** สำหรับทดสอบแอป

## สิ่งที่สคริปต์ทำ

- อ่านแท็บจาก Real Master Data และคัดลอกไปยัง Demo Sheet
- ลบแท็บเดิมใน Demo Sheet ที่ไม่ใช่แท็บระบบ แล้วแทนด้วยแท็บจาก master
- เก็บแท็บระบบใน Demo Sheet ไว้ ได้แก่:
  - `Sweetie App Data`
  - `LINE Contact` / `LINE Contacts`
  - `LINE Message` / `LINE Messages`
- ไม่เขียนหรือลบข้อมูลใน Real Master Data
- สร้าง JSON backup ของข้อมูลและสูตรทุกแท็บใน Demo Sheet ก่อนทำงานทุกครั้ง
- แปลงชื่อแท็บและ GID ของแท็บที่เป็นยอดขาย/หิ้วให้เป็น `SheetDefinition` ที่แอปใช้ แล้วเขียน catalog ที่ `src/sheets.generated.ts`
- ให้ parser ของแอปแปลงหัวคอลัมน์และแถวของชีตเป็นโครงสร้าง `SheetOrder`; ช่องที่ไม่มีหัวแต่มีข้อมูลจะถูกแสดงเป็น `ข้อมูลเพิ่มเติม <คอลัมน์>`
- แยกภาพในคอลัมน์ `รายการ` ออกมาเป็น WebP data URLs ที่บีบอัดแล้ว เก็บในคอลัมน์ระบบ `Sweetie Image Data` ที่ซ่อนไว้ และเปลี่ยนหัวคอลัมน์ภาพเดิมเป็น `รูป` พร้อมเพิ่มคอลัมน์ `รายการ` ว่างสำหรับชื่อสินค้า

Spreadsheet IDs ถูกกำหนดไว้ใน `scripts/replace-excel.mjs`:

- Source (master): `1rCwTpxSX0dCoqa7qFBaVEOGGcpmkyVZkWbECbDNlp6s`
- Destination (demo): `1Y5z_jWtQd5-dxG_hWQlHYWNWtR4giR6k8tAwpmqRF5w`

## เตรียม credentials

Google Sheets API ต้องใช้ service account สคริปต์รองรับรูปแบบเดียวกับ `portfolio-tracking` โดยบัญชี service account ต้องมีสิทธิ์อ่าน master และแก้ไข demo

ตั้งค่าในไฟล์ `.env` ที่ root ของโปรเจกต์ได้ 3 แบบ:

### ใช้ตัวแปรแยกแบบ portfolio tracker

```dotenv
GOOGLE_SERVICE_ACCOUNT_EMAIL=service-account@example.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

### หรือใช้ JSON credentials

```dotenv
GOOGLE_SERVICE_ACCOUNT_JSON={"client_email":"...","private_key":"..."}
```

### หรือชี้ไปยังไฟล์ service-account JSON

```dotenv
GOOGLE_SERVICE_ACCOUNT_FILE=/absolute/path/to/service-account.json
```

อย่า commit `.env`, private key หรือไฟล์ service-account ลง GitHub สคริปต์ไม่พิมพ์ค่า credentials ออกทาง terminal

### ไฟล์ XLSX สำหรับดึงรูปที่ฝังในชีต

Google Sheets Values API ไม่ส่งไฟล์รูปที่ฝังอยู่ในเซลล์ออกมา สคริปต์จึงใช้ XLSX export ของ master เป็นแหล่งอ่านรูป ตั้งค่า path ใน `.env`:

```dotenv
SWEETIE_MASTER_XLSX_FILE="/absolute/path/to/master-export.xlsx"
```

ติดตั้ง Python dependencies ครั้งแรก:

```bash
python3 -m pip install -r scripts/requirements-image-transform.txt
```

ทุกครั้งที่ต้อง sync รูปที่เปลี่ยนใหม่ ให้ดาวน์โหลด master เป็น Microsoft Excel (.xlsx) ก่อน แล้วอัปเดต path ข้างต้น ไฟล์ export มีข้อมูลออเดอร์และรูปภาพ จึงไม่ควร commit หรือแชร์ออกนอกระบบ

## วิธีใช้

รันจาก root ของ repository

### 1. Dry run — แนะนำให้ตรวจรายการก่อน

```bash
pnpm run replace:excel
```

โหมดนี้อ่านชื่อแท็บและข้อมูลสำหรับ JSON backup แต่ **ไม่เปลี่ยนข้อมูลใน Google Sheets และไม่เขียน generated catalog** ตรวจรายการ `Tabs to copy`, `Tabs to replace`, `Tabs preserved` และ `App sheet definitions generated from master titles` ก่อน

### 2. แทนข้อมูลจริง

```bash
pnpm run replace:excel --apply
```

คำสั่งนี้แทนแท็บที่ไม่ใช่แท็บระบบใน Demo Sheet ด้วยแท็บจาก master สร้าง backup ก่อนเริ่ม อัปเดต `src/sheets.generated.ts` ให้ใช้ GID ใหม่ และแปลงโครงสร้างแท็บออเดอร์ดังนี้:

- เพิ่มคอลัมน์ว่าง `รายการ` สำหรับชื่อสินค้า
- เปลี่ยนหัวคอลัมน์ภาพเดิมจาก `รายการ` เป็น `รูป` โดยรูปในชีตยังคงอยู่
- สร้างคอลัมน์ `Sweetie Image Data` แบบซ่อนไว้สำหรับรูปที่แอปแสดง
- แท็บอื่นยังถูก copy ไป Demo Sheet แต่ไม่แสดงเป็นหน้าออเดอร์ในแอป

หลัง sync ให้ build/restart เว็บเพื่อใช้ catalog ล่าสุด:

```bash
pnpm run build
```

คำสั่งเทียบเท่าด้วย npm:

```bash
npm run replace:excel -- --apply
```

> สำหรับ pnpm ให้ใช้ `pnpm run replace:excel --apply` โดยตรง อย่าใส่ `--` เพิ่มก่อน `--apply` เพราะ pnpm จะส่ง `--` ไปให้สคริปต์ด้วย

## Backup

ไฟล์ JSON ถูกบันทึกไว้ที่:

```text
backups/replace-excel/
```

โฟลเดอร์นี้ถูกเพิ่มใน `.gitignore` เพราะ backup อาจมีชื่อลูกค้าและข้อมูลออเดอร์ ห้ามนำไฟล์ backup ขึ้น GitHub โดยไม่จำเป็น JSON เก็บค่าเซลล์และสูตรของทุกแท็บ แต่ไม่เก็บ formatting, ขนาดคอลัมน์, conditional formatting หรือข้อมูลนำเสนออื่น ๆ

## รูปภาพในออเดอร์

รูปภาพจะถูกดึงจาก XLSX export ของ master และผูกกับหมายเลขแถวในแท็บนั้น จากนั้นสคริปต์เขียน data URLs ที่บีบอัดแล้วลง `Sweetie Image Data`; แอปใช้คอลัมน์นี้แสดงรูป ส่วนรูปเดิมในชีตยังอยู่ใต้หัวข้อ `รูป`

JSON backup ของค่าจาก Values API ไม่รวมรูปภาพฝังในชีต อย่างไรก็ตาม XLSX export ที่ใช้แปลงรูปต้องเก็บไว้เป็นไฟล์ส่วนตัวและไม่ commit ขึ้น GitHub

แท็บ `รองเท้า belle` ถูก copy ไป Demo Sheet ตามปกติ แต่ไม่ได้สร้าง entry ใน app catalog เพราะไม่มีโครงสร้างวันที่/ออเดอร์ที่แอปรองรับในตอนนี้
