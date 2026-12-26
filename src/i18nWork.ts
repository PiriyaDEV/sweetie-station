// Strings for today's work, order search, slip results, parcel status and messages to customers. Merged in i18n.ts.

const en = {
  auth: { sessionExpired: 'Your session has expired. Please sign in again.' },
  tasks: {
    title: 'To do today', none: 'All clear. No orders are waiting on you.', loading: 'Loading orders from every month…', empty: 'Nothing left here.', months: 'Months',
    sendToday: 'Send today', collect: 'Collect payment', buy: 'Buy items', arrive: 'Waiting for Thailand', pack: 'Pack', ship: 'Send out', close: 'Sent, not closed',
    hint: {
      sendToday: 'The day the customer asked for is today or has passed.', collect: 'Waiting for a payment, deposit or balance.', buy: 'Paid or deposit received; buy the items next.',
      arrive: 'Bought, on the way to Thailand.', pack: 'Items are here; choose delivery and pack.', ship: 'Packed; send and add the tracking number.', close: 'Thailand Post parcels close by themselves once delivered.',
    },
  },
  search: { orders: 'Search customer, item, tracking no. or phone', clear: 'Clear search', results: 'Orders found', noOrders: 'No orders match in any month.', more: 'Showing the first {{count}}. Type more to narrow it down.', sortMonths: 'Sort and filter months' },
  slip: {
    paid: 'Slip checked · ฿{{amount}} added', openOrder: 'Open order', amount: ' · ฿{{amount}}',
    duplicate: 'This slip was already used', invalid: 'Slip could not be verified', wrongReceiver: 'Paid to a different account', unchecked: 'Slip found, not checked yet',
    quota: 'Slip not checked: monthly quota used up', retry: 'Bank not ready. Check this slip yourself', error: 'Slip checking is not working',
    reason: { noOrder: 'Slip is real, but there is no open order', manyOrders: 'Slip is real, but matches several orders', amountMismatch: 'Slip is real, but the amount matches no order', saveFailed: 'Slip is real, but the payment was not saved' },
    addYourself: 'Record it on the order yourself',
    repeated: 'This slip was sent before, not checked yet', from: 'From {{bank}} · ref. {{ref}}',
    banks: { '002': 'Bangkok Bank', '004': 'KBank', '006': 'Krungthai', '011': 'ttb', '014': 'SCB', '022': 'CIMB Thai', '024': 'UOB', '025': 'Krungsri', '030': 'GSB', '033': 'GH Bank', '034': 'BAAC', '067': 'TISCO', '069': 'KKP', '073': 'LH Bank', truemoney: 'TrueMoney' },
  },
  parcel: {
    title: 'Parcel status', loading: 'Checking parcel…', failed: 'Could not check the parcel. Try again.', noEvents: 'Thailand Post has not scanned it yet', otherCourier: 'Sent',
    notConfigured: 'Sent · automatic tracking is not set up', openSite: 'Track', refresh: 'Check parcel again', showHistory: 'Show all {{count}} updates', hideHistory: 'Hide updates',
  },
  tracking: { invalid: 'This does not look like a tracking number. Check it again.', notThaiPost: 'Not a Thailand Post number, so it will not be tracked automatically.', sendToCustomer: 'Send tracking no. to customer' },
  stock: { readyPriceRequired: 'Enter a ready-to-ship price above ฿0.' },
  message: { openChat: 'Chat', payment: 'Ask for payment', tracking: 'Send tracking no.', to: 'LINE message to {{name}}', send: 'Send', sent: 'Message sent.', discard: 'Your changes to this message will be lost.' },
  chat: { quickPayment: 'Amount due', quickTracking: 'Tracking no.', quickSummary: 'Order summary', backToOrder: 'Back to order' },
  steps: { next: 'Next step', showDone: 'Show {{count}} finished steps', hideDone: 'Hide finished steps' },
  orders: { profitKnown: 'Cost known for {{known}} of {{total}} items' },
  sheets: { thisMonth: 'This month' },
  analytics: { changeNote: 'The % under each month compares it with the month before.' },
  orderForm: { stepCustomerItems: 'Customer & items', stepMoney: 'Money & delivery', recap: 'Items in this order' },
  createOrder: { outOfRange: 'Enter a value within the allowed range.' },
  filters: { owing: 'Owing', toBuy: 'To buy', incoming: 'On the way', toShip: 'To send', sent: 'Sent' },
  pay: { owes: 'Owes ฿{{amount}}' },
}

const th: typeof en = {
  auth: { sessionExpired: 'หมดเวลาเข้าใช้งาน กรุณาเข้าสู่ระบบใหม่' },
  tasks: {
    title: 'งานวันนี้', none: 'เคลียร์หมดแล้ว ไม่มีออเดอร์รอทำ', loading: 'กำลังโหลดออเดอร์จากทุกเดือน…', empty: 'ไม่มีงานในหมวดนี้แล้ว', months: 'รายเดือน',
    sendToday: 'นัดส่งวันนี้', collect: 'รอเก็บเงิน', buy: 'รอสั่งของ', arrive: 'รอของถึงไทย', pack: 'รอแพ็ค', ship: 'รอส่ง', close: 'ส่งแล้ว รอปิด',
    hint: {
      sendToday: 'ถึงวันที่ลูกค้านัดส่งแล้ว หรือเลยกำหนด', collect: 'รอยอดโอน มัดจำ หรือยอดที่เหลือ', buy: 'ได้รับเงินแล้ว สั่งของต่อได้เลย',
      arrive: 'สั่งแล้ว กำลังเข้าไทย', pack: 'ของพร้อมแล้ว เลือกวิธีส่งและแพ็ค', ship: 'แพ็คแล้ว ส่งของและใส่เลขพัสดุ', close: 'พัสดุไปรษณีย์ไทยจะปิดเองเมื่อถึงลูกค้า',
    },
  },
  search: { orders: 'ค้นหาลูกค้า สินค้า เลขพัสดุ หรือเบอร์โทร', clear: 'ล้างคำค้น', results: 'ออเดอร์ที่พบ', noOrders: 'ไม่พบออเดอร์ที่ตรงกันในทุกเดือน', more: 'แสดง {{count}} รายการแรก พิมพ์เพิ่มเพื่อให้แคบลง', sortMonths: 'เรียงและกรองเดือน' },
  slip: {
    paid: 'ตรวจสลิปแล้ว · บันทึก ฿{{amount}}', openOrder: 'เปิดออเดอร์', amount: ' · ฿{{amount}}',
    duplicate: 'สลิปนี้ถูกใช้ไปแล้ว', invalid: 'ตรวจสอบสลิปนี้ไม่ผ่าน', wrongReceiver: 'โอนเข้าบัญชีอื่น', unchecked: 'พบสลิป แต่ยังไม่ได้ตรวจ',
    quota: 'ยังไม่ได้ตรวจ: โควตาตรวจสลิปหมด', retry: 'ธนาคารยังไม่ตอบ กรุณาตรวจสลิปเอง', error: 'ระบบตรวจสลิปใช้งานไม่ได้',
    reason: { noOrder: 'สลิปจริง แต่ไม่มีออเดอร์ที่เปิดอยู่', manyOrders: 'สลิปจริง แต่ตรงกับหลายออเดอร์', amountMismatch: 'สลิปจริง แต่ยอดไม่ตรงกับออเดอร์', saveFailed: 'สลิปจริง แต่บันทึกยอดไม่สำเร็จ' },
    addYourself: 'กรุณาบันทึกยอดในออเดอร์เอง',
    repeated: 'เคยส่งสลิปนี้มาแล้ว ยังไม่ได้ตรวจ', from: 'จาก{{bank}} · เลขอ้างอิง {{ref}}',
    banks: { '002': 'กรุงเทพ', '004': 'กสิกรไทย', '006': 'กรุงไทย', '011': 'ทีทีบี', '014': 'ไทยพาณิชย์', '022': 'ซีไอเอ็มบี ไทย', '024': 'ยูโอบี', '025': 'กรุงศรี', '030': 'ออมสิน', '033': 'ธอส.', '034': 'ธ.ก.ส.', '067': 'ทิสโก้', '069': 'เกียรตินาคินภัทร', '073': 'แลนด์ แอนด์ เฮ้าส์', truemoney: 'ทรูมันนี่' },
  },
  parcel: {
    title: 'สถานะพัสดุ', loading: 'กำลังเช็กพัสดุ…', failed: 'เช็กพัสดุไม่สำเร็จ ลองอีกครั้ง', noEvents: 'ไปรษณีย์ไทยยังไม่ได้สแกนรับ', otherCourier: 'ส่งแล้ว',
    notConfigured: 'ส่งแล้ว · ยังไม่ได้ตั้งค่าเช็กพัสดุอัตโนมัติ', openSite: 'ติดตาม', refresh: 'เช็กพัสดุอีกครั้ง', showHistory: 'ดูทั้งหมด {{count}} สถานะ', hideHistory: 'ซ่อนประวัติ',
  },
  tracking: { invalid: 'เลขนี้ไม่เหมือนเลขพัสดุ กรุณาเช็กอีกครั้ง', notThaiPost: 'ไม่ใช่เลขไปรษณีย์ไทย ระบบจะเช็กสถานะให้อัตโนมัติไม่ได้', sendToCustomer: 'ส่งเลขพัสดุให้ลูกค้า' },
  stock: { readyPriceRequired: 'ใส่ราคาขายพร้อมส่งให้มากกว่า ฿0' },
  message: { openChat: 'แชท', payment: 'แจ้งยอด', tracking: 'ส่งเลขพัสดุ', to: 'ข้อความ LINE ถึง {{name}}', send: 'ส่ง', sent: 'ส่งข้อความแล้ว', discard: 'ข้อความที่แก้ไว้จะหายไป' },
  chat: { quickPayment: 'ยอดที่ต้องจ่าย', quickTracking: 'เลขพัสดุ', quickSummary: 'สรุปออเดอร์', backToOrder: 'กลับไปที่ออเดอร์' },
  steps: { next: 'ขั้นต่อไป', showDone: 'ดู {{count}} ขั้นที่เสร็จแล้ว', hideDone: 'ซ่อนขั้นที่เสร็จแล้ว' },
  orders: { profitKnown: 'รู้ต้นทุน {{known}} จาก {{total}} รายการ' },
  sheets: { thisMonth: 'เดือนนี้' },
  analytics: { changeNote: 'ตัวเลข % ใต้ชื่อเดือน คือเทียบกับเดือนก่อนหน้า' },
  orderForm: { stepCustomerItems: 'ลูกค้าและสินค้า', stepMoney: 'เงินและจัดส่ง', recap: 'สินค้าในออเดอร์นี้' },
  createOrder: { outOfRange: 'กรุณากรอกค่าที่อยู่ในช่วงที่กำหนด' },
  filters: { owing: 'ค้างจ่าย', toBuy: 'รอสั่งของ', incoming: 'กำลังเข้าไทย', toShip: 'รอส่ง', sent: 'ส่งแล้ว' },
  pay: { owes: 'ค้าง ฿{{amount}}' },
}

export const workResources = { en, th }
