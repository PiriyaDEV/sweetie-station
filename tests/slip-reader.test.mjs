import assert from 'node:assert/strict'
import test from 'node:test'

const { extractSlipAmount } = await import('../src/slipReader.ts')

test('reads the transfer amount from typical Thai bank slip OCR text', () => {
  const kbank = 'โอนเงินสำเร็จ\n12 ธ.ค. 69 14:22 น.\nนาย สมชาย ใจดี\nธ.กสิกรไทย\nxxx-x-x1234-x\nจำนวน:\n1,250.00 บาท\nค่าธรรมเนียม:\n0.00 บาท'
  assert.equal(extractSlipAmount(kbank), 1250)
  const scb = 'จ่ายเงินสำเร็จ\nรหัสอ้างอิง: 2026121214221234\nจำนวนเงิน 459.50\nบันทึกช่วยจำ'
  assert.equal(extractSlipAmount(scb), 459.5)
  const english = 'Transfer successful\nAmount\nTHB 3,000.00\nFee 0.00'
  assert.equal(extractSlipAmount(english), 3000)
})

test('prefers the expected order total when it appears on the slip', () => {
  assert.equal(extractSlipAmount('ยอดคงเหลือ 9,999.00\nจำนวน 820.00 บาท\n820.00', 820), 820)
  assert.equal(extractSlipAmount('random text with no amount'), null)
})
