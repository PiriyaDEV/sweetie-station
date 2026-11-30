// Reads a Thai bank transfer slip in the browser:
// 1. the slip's mini-QR (Bank of Thailand "slip verify" payload) gives the sending bank + transaction ref,
// 2. Tesseract OCR (Thai + English) reads the printed amount and date.
// The result only helps an admin review; it never confirms a payment by itself.

export type SlipReading = {
  transRef: string
  sendingBank: string
  bankName: string
  amount: number | null
  ocrText: string
  ocrConfidence: number | null
  qrFound: boolean
}

export const THAI_BANKS: Record<string, string> = {
  '002': 'ธนาคารกรุงเทพ', '004': 'ธนาคารกสิกรไทย', '006': 'ธนาคารกรุงไทย', '011': 'ธนาคารทหารไทยธนชาต',
  '014': 'ธนาคารไทยพาณิชย์', '022': 'ธนาคารซีไอเอ็มบี', '024': 'ธนาคารยูโอบี', '025': 'ธนาคารกรุงศรีอยุธยา',
  '030': 'ธนาคารออมสิน', '033': 'ธนาคารอาคารสงเคราะห์', '034': 'ธ.ก.ส.', '066': 'ธนาคารอิสลาม',
  '067': 'ธนาคารทิสโก้', '069': 'ธนาคารเกียรตินาคินภัทร', '070': 'ธนาคารไอซีบีซี', '071': 'ธนาคารไทยเครดิต', '073': 'ธนาคารแลนด์ แอนด์ เฮ้าส์',
}

const AMOUNT_PATTERN = /(\d{1,3}(?:[,.\s]\d{3})*|\d+)[.,](\d{2})(?!\d)/g

function toNumber(whole: string, cents: string) {
  const value = Number(`${whole.replace(/[,.\s]/g, '')}.${cents}`)
  return Number.isFinite(value) ? value : null
}

// Picks the transfer amount from OCR text. Lines mentioning fees are ignored.
export function extractSlipAmount(text: string, expected?: number): number | null {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const candidates: { value: number; weight: number }[] = []
  lines.forEach((line, index) => {
    if (/ค่าธรรมเนียม|fee|คงเหลือ|balance/i.test(line)) return
    const keyword = /จำนวน|ยอด|amount|บาท|thb|฿/i.test(line) || /จำนวน|amount/i.test(lines[index - 1] ?? '')
    for (const match of line.matchAll(AMOUNT_PATTERN)) {
      const value = toNumber(match[1], match[2])
      if (value != null && value > 0 && value < 10_000_000) candidates.push({ value, weight: keyword ? 2 : 1 })
    }
  })
  if (!candidates.length) return null
  if (expected != null && candidates.some((candidate) => Math.abs(candidate.value - expected) < 0.01)) return expected
  const best = candidates.filter((candidate) => candidate.weight === Math.max(...candidates.map((item) => item.weight)))
  return best[0].value
}

async function loadImage(file: Blob) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodeSlipQr(file: Blob) {
  const [{ default: jsQR }, { slipVerify }] = await Promise.all([import('jsqr'), import('promptparse/validate')])
  const image = await loadImage(file)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  for (const maxSide of [1600, 1000, 2400]) {
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const code = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })
    if (code?.data) {
      const parsed = slipVerify(code.data, true)
      if (parsed) return parsed
    }
  }
  return null
}

export async function readThaiSlip(file: Blob, expectedAmount?: number, onProgress?: (message: string) => void): Promise<SlipReading> {
  onProgress?.('กำลังสแกน QR บนสลิป…')
  const qr = await decodeSlipQr(file).catch(() => null)
  let ocrText = ''
  let ocrConfidence: number | null = null
  try {
    onProgress?.('กำลังอ่านยอดเงินบนสลิป (ครั้งแรกอาจใช้เวลาสักครู่)…')
    const tesseract = await import('tesseract.js')
    const worker = await tesseract.createWorker('tha+eng')
    try {
      const result = await worker.recognize(file)
      ocrText = result.data.text.trim()
      ocrConfidence = Math.round(result.data.confidence * 100) / 100
    } finally {
      await worker.terminate()
    }
  } catch {
    // OCR is optional; the admin still reviews the slip image.
  }
  return {
    transRef: qr?.transRef ?? '',
    sendingBank: qr?.sendingBank ?? '',
    bankName: qr ? THAI_BANKS[qr.sendingBank] ?? `ธนาคารรหัส ${qr.sendingBank}` : '',
    amount: ocrText ? extractSlipAmount(ocrText, expectedAmount) : null,
    ocrText,
    ocrConfidence,
    qrFound: Boolean(qr),
  }
}
