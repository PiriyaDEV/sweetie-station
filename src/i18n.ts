import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { flowResources } from './i18nFlow'
import { postXResources } from './i18nPostX'
import { workResources } from './i18nWork'

const resources = {
  en: {
    translation: {
      language: 'Language',
      screen: { splash: 'Loading splash screen', home: 'Sheets home', sheetOrders: 'Orders in sheet', detail: 'Order details', analytics: 'Analytics', image: 'Image', settings: 'Settings', admin: 'Admin sign in' },
      splash: { tagline: 'Pre-order your favorites\nfrom around the world', continue: 'Skip loading and open home', loading: 'Preparing your workspace…', logoAlt: 'Sweetie Station logo' },
      sheets: {
        kicker: 'Sweetie preorder shop', title: 'Sheets', sheetCountShort: '{{count}} sheets', unpaidCount: '{{count}} owing', current: 'Current month', chips: { all: 'All', sales: 'Sales', haul: 'Haul', unpaid: 'Unpaid' }, chooseMonth: 'Choose a month', sheetCount: '{{count}} sheets · tap one to view its orders',
        allSheets: 'All sheets', showControls: 'Show search and filters', hideControls: 'Hide search and filters', orderCount: '{{count}} orders', partialOrderCount: '{{count}}+ orders loaded', loadingMore: 'loading more', loadMoreFailed: 'load incomplete — open to retry', profit: 'Profit', partialProfit: 'Partial profit', monthSummary: '{{orders}} orders · ฿{{total}}', search: 'Search sheets', noMatch: 'No sheets match this search.', empty: 'No orders yet. This month’s sheet is created with its first order.',
        kind: { sales: 'SALES', haul: 'HAUL' },
        jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', june: 'June', haulJul: 'Guangzhou · 4–18 Jul', july: 'July', aug: 'August', sep: 'September',
        haulSep: 'Guangzhou · 16–23 Sep', oct: 'October', nov: 'November', dec: 'December',
      },
      orders: {
        title: 'Orders', orders: 'orders', statSales: 'Sales', statProfit: 'Net profit', refresh: 'Refresh', refreshing: 'Updating', pullToRefresh: 'Pull down to refresh', releaseToRefresh: 'Release to refresh', open: 'Open order', showSummary: 'Show month summary', hideSummary: 'Hide month summary',
        item: 'item', items: 'items', oneItem: '1 item', manyItems: '{{count}} items', itemCount: '{{count}} items', resultCount: '{{shown}} of {{total}} orders', resultCountPartial: '{{shown}} shown · {{total}}+ loaded', search: 'Search customer or item', closeSearch: 'Close search', searchItems: 'Search items', noMatch: 'No matching orders', compactView: 'Compact list', cardView: 'Detailed cards', edit: 'Edit', editSaved: 'Order changes saved.', loadingMore: 'Loading more orders…', endOfList: 'You’re all caught up.', profit: 'Profit', profitUnavailable: '—',
      },
      details: { title: 'Order details', summary: 'Order summary', status: 'Order status', statusHint: 'Update payment and shipping here.', saving: 'Saving status…', itemCount: '{{count}} items' },
      lineContacts: { loading: 'Loading LINE contacts…' },
      settings: { title: 'Settings', kicker: 'Sweetie Station', subtitle: 'Manage your preferences and account.', preferences: 'Preferences', data: '(For Developer)', backupHint: 'Download a copy of your order and app data.', account: 'Account', displayLanguage: 'Display language' },
      image: { importing: 'Preparing photos…', importError: 'Some photos could not be opened. Please try another photo.', renderError: 'Could not create this image. Try removing it and choosing it again.', settingsAll: 'Settings for all images', done: 'Done', moveCaption: 'Move caption', downloadImage: 'Download image', title: 'Image', heading: 'Create a product image', description: 'Add a caption to your photo, just like a ready-to-post product announcement.', settings: 'Text & image settings', format: 'Image shape', formatOriginal: 'Original', formatSquare: 'Square', textColor: 'Text color', colorBlack: 'Black', colorPink: 'Pink', showLogo: 'Show shop logo', showWatermark: 'Show watermark sweetie.station', watermarkOrientation: 'Watermark direction', watermarkStraight: 'Straight', watermarkDiagonal: 'Diagonal', logoAlt: 'Sweetie Station logo', textLabel: 'Caption text', textPlaceholder: 'Type your announcement…', pricePlaceholder: '450', captionType: 'Text type', captionCustom: 'Custom', captionPrice: 'Price', priceCaptionFormat: '{{number}}.- Free shipping', copiedToClipboard: 'Copied to clipboard.', clipboardUnavailable: 'Clipboard access is unavailable. Check browser permissions and try again.', alignment: 'Text alignment', fontSize: 'Font size', fontSmall: 'Small', fontMedium: 'Medium', fontLarge: 'Large', alignLeft: 'Left', alignCenter: 'Center', alignRight: 'Right', upload: 'Choose photos', uploadHint: 'You can select more than one image.', clearImages: 'Clear images', mode: 'Caption mode', settingsForImage: 'Settings for image {{number}}', modeNormal: 'Normal', modeMultiple: 'Multiple', multipleModeHint: 'Each image has its own caption. Copy one caption, then paste it on another image.', captionForImage: 'Caption for image {{number}}', copyText: 'Copy text', copiedText: 'Copied', pasteText: 'Paste text', longPressSaveHint: 'Touch and hold the image, then choose Save Image.', preparingPreview: 'Preparing the final image…', previews: 'Image previews', previewAlt: 'Preview of {{name}}', remove: 'Remove {{name}}', editPosition: 'Move caption', finishPosition: 'Finish editing caption', dragHint: 'Drag the caption to move it. Drag the corner handle to resize and wrap the text.', resizeCaption: 'Resize caption box', download: 'Save image', downloaded: 'Image download started. Check your Downloads folder.', iosSaveTitle: 'Save this image', iosSaveHint: 'This preview includes the final text. Touch and hold it, then choose Save to Photos.', closeSavePreview: 'Close image preview', closeSettings: 'Close settings', exportError: 'Could not create this image. Please try another photo.' },
      sync: { idle: 'App settings not saved yet', syncing: 'Saving app settings…', synced: 'Settings saved', offline: 'Offline — changes on this device are not saved yet', syncNow: 'Save settings', storageNote: 'Orders, photos, monthly expenses, and app settings are stored in Netlify Database. The master spreadsheet is imported with npm run sync:be.' },
      backup: { download: 'Download full backup', preparing: 'Preparing download…', success: 'Full backup downloaded.', error: 'Could not download the full backup.', rangeTitle: 'Export orders by date range', rangeHint: 'Choose a start and end date. Defaults to the past year through today.', dateFrom: 'From', dateTo: 'To', exportRange: 'Export orders', rangePreparing: 'Preparing export…', rangeSuccess: 'Orders for this date range downloaded.', rangeError: 'Could not export orders for this date range.', invalidRange: 'Choose a valid date range.', exportMonthly: 'Export', reportSuccess: 'Monthly report downloaded.', reportError: 'Could not export the monthly report.' },
      auth: { kicker: 'Sweetie Station admin', title: 'Admin sign in', username: 'Username', password: 'Password', showPassword: 'Show password', hidePassword: 'Hide password', signIn: 'Sign in', signingIn: 'Signing in…', logout: 'Log out', invalid: 'Incorrect username or password.', connectionError: 'Could not connect. Please try again.', secureSession: 'Your session is protected.' },
      detail: {
        orderDay: '{{day}}', quantity: '{{count}} {{unit}}', piece: 'pc', pieces: 'pcs', paymentFull: 'Paid in full', paymentDeposit: 'Deposit', paymentUnpaid: 'Unpaid',
        shippingNotOrdered: 'Not ordered', shippingOrdered: 'Ordered', shippingInbound: 'Waiting for Thailand', shippingSent: 'Shipped', shippingArrived: 'Arrived in Thailand', shippingReady: 'Ready to ship', notSet: 'Not listed', lineName: 'LINE name', customer: 'Customer', mockCustomerImage: 'Mock customer avatar',
        items: 'Items', itemNumber: 'Order item {{number}}', itemImage: 'Order item {{number}}, photo {{image}}', photoName: 'Photo name', profitMargin: 'Profit margin', itemProfit: 'Profit', itemProfitPerUnit: 'Profit / item', previewImage: 'View full-size image', imagePreview: 'Product image preview', closeImagePreview: 'Close image preview', campaign: 'Campaign', discount: 'Campaign discount', saveCampaign: 'Save campaign', savingCampaign: 'Saving…', totalBeforeDiscount: 'Before discount', totalAfterDiscount: 'After discount',
        totalSales: 'Sales total', totalProfit: 'Total profit', bank: 'Paid so far', deposit: 'Deposit due',
      },
      detailFields: {
        discount: 'Discount', chinaPrice: 'China price', costTHB: 'Cost (฿)', profit: 'Profit', shipping: 'Shipping',
        extraShipping: 'Extra shipping', productCostY: 'Product cost (Y)', productCostB: 'Product cost (B)', costRMB: 'Cost (RMB)',
        chinaShipping: 'China shipping', netProfit: 'Net profit',
      },
      createOrder: {
        title: 'Create an order', increase: 'Increase quantity', decrease: 'Decrease quantity', editTitle: 'Edit order', update: 'Save changes', open: 'Create order', close: 'Close create order', discardUnsaved: 'Discard unsaved order changes?', orderInfo: 'Order information', stepInfo: 'Details', stepItems: 'Items', stepReview: 'Review', stepProgress: 'Step {{current}} of {{total}}', next: 'Next', back: 'Back', create: 'Create order', requiredFieldsNote: 'Required fields are marked *', fulfillmentPayment: 'Payment & shipping', statusHint: 'These statuses can be updated later.', campaignSummary: 'Campaign & totals', liveSummary: 'Totals update as you edit', linePlaceholder: 'LINE account or handle', useNewLine: 'Use “{{name}}” (new)',
        customerPlaceholder: 'Customer name', day: 'Order date', itemNumber: 'Item {{number}}', itemName: 'Item name', photoName: 'Name this photo', optional: 'optional', photoNamePlaceholder: 'e.g. Blue ribbon pouch',
        quantity: 'Quantity', price: 'Sale total (฿)', bank: 'Amount paid (฿)', costRMB: 'Unit cost (CNY)', exchangeRate: 'Exchange rate (THB per CNY)', exchangeRateHint: 'Default rate is saved on this device; adjust it when needed.', depositDue: 'Item deposit due', orderDepositDue: 'Order deposit due', costTHBPreview: 'Cost total', estimatedProfit: 'Estimated profit', isCampaign: 'Campaign order', campaignDiscount: 'Discount amount (฿)', afterDiscount: 'Total after discount', paymentStatusPreview: 'Payment status preview', paymentStatus: 'Payment status',
        shippingStatus: 'Shipping status', uploadPhoto: 'Upload item photo', chooseMonthImage: 'Use this month’s photo', imagePrefillHint: 'Choosing a saved photo fills in its item name and sale price.', preparingImage: 'Preparing image…',
        sheet: 'Sheet', lineAccount: 'LINE account', accountSearch: 'Search LINE account', changeAccount: 'Change', accountRequired: 'Choose a LINE account.', chooseFromStock: 'Choose from stock', insufficientStock: 'Not enough stock: {{items}}. Lower the quantity or restock first.', stockLeft: '{{name}} ({{count}} left)', searchStock: 'Search stock', noStock: 'No products in stock yet. Add them on the Stock page.', stockPrefillHint: 'Pick a product from stock to fill in its name, photo, price and cost.', monthOnlyImages: 'Photos from {{month}} only', filterMonthImages: 'Filter this month’s photos', noMonthImages: 'No item photos in this sheet yet.',
        selectedImage: 'Selected item photo', removeImage: 'Remove photo', addItem: 'Add another item', remove: 'Remove',
        cancel: 'Cancel', save: 'Save order', localOnly: 'Saved to the app database.', saving: 'Saving…', saveError: 'Could not save this order.',
        savedNotice: 'Order saved.', imageTypeError: 'Choose an image file.', imageReadError: 'This image could not be prepared.',
      },
      expenses: { title: 'Monthly expenses', settingsTitle: 'Monthly expenses settings', open: 'Expenses', close: 'Close monthly expenses', done: 'Done', save: 'Save expenses', savePrompt: 'Review your changes, then save them for this month.', note: 'Outside product costs', add: 'Add expense', remove: 'Remove expense', category: 'Expense category', description: 'Description / note', amount: 'Amount (฿)', empty: 'No monthly expenses yet.', discardUnsaved: 'Discard unsaved monthly expense changes?', shipping: 'Shipping', packaging: 'Packaging', ads: 'Ads', other: 'Other' },
      createSheet: { open: 'Create sheet', title: 'Create a sheet', close: 'Close create sheet', name: 'Sheet name', namePlaceholder: 'e.g. Special orders', month: 'Month', year: 'Year', preview: 'New sheet preview', destination: 'A new app sheet will be added to Netlify Database.', create: 'Create sheet', localOnly: 'Creates an app sheet in Netlify Database.', creating: 'Creating sheet…', createError: 'Could not create the sheet.', validation: 'Enter a sheet name and a year between 2000 and 2100.', discardUnsaved: 'Discard your unsaved sheet details?' },
      analytics: {
        title: 'Analytics', moreMetrics: 'More performance metrics', currentMonth: 'Current month overview', monthPicker: 'Month', monthOverview: 'Monthly overview', selectedMonthSales: 'Sales for selected month', itemProfit: 'Item profit', partialItemProfit: 'Partial product profit', topItems: 'Top items this month', topItemsHint: 'Ranked by units sold', topItemsEmpty: 'No identifiable item sales this month.', unnamedItem: 'Unlabeled item', unitsSold: '{{count}} sold', itemSalesValue: 'Sales', sales: 'Sales', orders: 'Orders', items: 'Items', shipped: 'Shipped', totalSales: 'Total sales', totalProfit: 'Net profit', currentScopeProfit: 'For this month', filteredScopeProfit: 'Filtered order profit before monthly expenses', netProfitNote: 'After ฿{{amount}} monthly expenses', partialProfitNote: 'Partial profit from {{known}}/{{total}} items; monthly expenses not deducted', monthlyChange: 'Monthly sales change', yearlyChange: 'Year-over-year sales change', changeContext: 'Compared with {{month}} for the same period and status filter', yearlyContext: 'Compared with {{year}} (full-month sales)', noComparison: 'No comparable previous-month baseline', noYearlyComparison: 'No same-month prior-year data', noPeriodProfit: 'Add product cost or profit data to order items to calculate net profit.', noPeriodProfitShort: 'Cost/profit data needed',
        salesProfitGraph: 'Monthly sales & net profit', chartProfitNote: 'Lighter profit bars are partial: some items in that month have no cost recorded yet.', partialDataNote: 'Some monthly sheets could not be fully loaded; graph values may be partial.', statusTitle: 'Order status', monthlySales: 'Sales by month', allSheets: 'All sheets', thisMonth: 'Sales this month', filteredSales: 'Sales matching status', averageSales: 'Average monthly sales', averageProfit: 'Average profit / item', averageMonths: 'Across {{count}} populated months', profitSample: 'From {{count}} items with cost or profit data', profitCoverage: '{{known}} of {{total}} items have profit data', noProfitData: 'No profit data in linked sheets',
      },
      filters: { sheetType: 'Sheet type', allSheets: 'All types', sortSheets: 'Sort sheets', monthOrder: 'Month order', salesHigh: 'Sales: high to low', salesHighShort: 'Top sales', salesLow: 'Sales: low to high', salesLowShort: 'Low sales', ordersHigh: 'Orders: most first', nameAZ: 'Name: A to Z', nameAZShort: 'A–Z', status: 'Filter by status', allStatuses: 'All statuses', sort: 'Sort by', statusAZ: 'Status', newest: 'Newest first', oldest: 'Oldest first', unlisted: 'Status not listed', sortItems: 'Sort items', sheetControls: 'Sheet search and filters', activeCount: '{{count}} active filters', clear: 'Clear filters', show: 'Filter', hide: 'Hide' },
      sheet: {
        loading: 'Loading workbook sheets…', loadingShort: 'Loading…', loadingMoreData: 'Downloading more orders…', loadMoreError: 'Could not download the next batch.', empty: 'No orders in this sheet yet.',
        error: 'Could not load this sheet.', errorShort: 'Unavailable', retry: 'Retry',
      },
      fulfillment: {
        label: 'Item type', ready: 'Ready to ship', preorder: 'Preorder',
        readyHint: 'In hand now: add its cost before saving.', preorderHint: 'Cost can wait: add it when you mark the order as bought.', fromStockHint: 'Picked from stock, so it is ready to ship.',
      },
      progress: {
        title: 'Order steps', created: 'Order created', paid: 'Customer paid', markPaid: 'Tick once paid in full', paidDone: 'Paid in full',
        purchased: 'Bought for customer', markPurchased: 'Mark as bought', costIntro: 'Add each preorder item’s cost and the rate you paid.', confirmPurchased: 'Save as bought', purchasedNote: 'Rate {{rate}} THB/CNY',
        arrived: 'Arrived in Thailand', markArrived: 'Mark as arrived',
        shipped: 'Shipped', markShipped: 'Mark as shipped', trackingNo: 'Tracking no.', trackingPlaceholder: 'e.g. TH1234567890', confirmShipped: 'Save as shipped',
        undo: 'Undo', copy: 'Copy',
      },
      chat: {
        title: 'Chat', refresh: 'Refresh chats', search: 'Search name or message', clearSearch: 'Clear search', filter: 'Filter chats', all: 'All', unreadOnly: 'Unread', loading: 'Loading chats…', loadError: 'Could not load chats.', empty: 'No LINE chats yet. New customer messages will show up here.', noMatch: 'No chats match this search.', noUnread: 'All caught up — no unread chats.', unknownCustomer: 'LINE customer', peekStillUnread: 'Preview only · still {{count}} unread', peekRead: 'Preview', peekClose: 'Close', peekOpen: 'Open chat', unreadCount: '{{count}} unread', unreadCustomers: '{{count}} customers with unread messages', you: 'You',
        preview: { image: '📷 Photo', video: '🎬 Video', audio: '🎤 Voice message', sticker: 'Sticker', location: '📍 Location', file: '📎 File', unknown: 'Unsupported message' },
        threadWith: 'Chat with {{name}}', back: 'Back to chats', createOrder: 'Create order', orderCount: '{{count}} orders', balanceDue: 'Due ฿{{amount}}', due: 'Due {{amount}}', allPaid: 'All paid',
        loadEarlier: 'Load earlier messages', loadingEarlier: 'Loading…', noMessages: 'No messages yet.', today: 'Today', yesterday: 'Yesterday', unsent: 'This message was unsent', openImage: 'Open photo', closeImage: 'Close photo', openMap: 'Open in Google Maps', openFile: 'Download file',
        sending: 'Sending…', failed: 'Not sent', retry: 'Retry', discard: 'Delete', composerPlaceholder: 'Type a reply…', send: 'Send', quickReplies: 'Quick replies',
        quick: { greeting: 'Hello 💕 Thank you for your message!', checking: 'Got it — let me check and get back to you.', paid: 'Payment received, thank you so much 🙏', shipped: 'Your order has been shipped 📦', address: 'Please send your name, address and phone number for delivery.', thanks: 'Thank you for ordering 💕' },
        sendSummary: 'Send the order summary to the customer on LINE', summaryFailed: 'Order saved, but the LINE summary could not be sent.',
      },
      push: { promptTitle: 'Get notified of new LINE messages', promptHint: 'Turn on notifications on this device so you never miss a customer.', installHint: 'On iPhone, tap Share, then “Add to Home Screen”, and open Sweetie from the Home Screen to turn on notifications.', enable: 'Turn on', dismiss: 'Hide', settingTitle: 'LINE chat notifications', on: 'On', off: 'Off', denied: 'Blocked', needsInstall: 'Add to Home Screen first', unsupported: 'Not supported', deniedHint: 'Notifications are blocked. Allow them for this site in your browser or device settings.', test: 'Send a test notification', testSent: 'Test sent — it should appear in a moment.', error: 'Could not update notifications. Please try again.' },
      stock: { title: 'Stock', products: 'Products', units: 'Units in stock', outOfStock: 'Sold out', search: 'Search products', filter: 'Filter stock', filters: { all: 'All', in: 'In stock', out: 'Sold out' }, empty: 'No products yet. Tap + to add your first product.', noMatch: 'No products match this search.', loadError: 'Could not load products.', inStock: '{{count}} in stock', soldOut: 'Sold out', add: 'Add product', edit: 'Edit product', close: 'Close', photo: 'Product photo', name: 'Product name', price: 'Price per piece (฿)', quantity: 'In stock', cost: 'Cost per piece (CNY)', note: 'Note', save: 'Save product', delete: 'Delete', confirmDelete: 'Delete “{{name}}” from stock?', saveError: 'Could not save this product.', deleteError: 'Could not delete this product.', discardUnsaved: 'Discard your unsaved product changes?' },
      nav: {
        logout: 'Log out', label: 'Main navigation', home: 'Home', orders: 'Orders', stock: 'Stock', chat: 'Chat', analytics: 'Analytics', image: 'Image', settings: 'Settings', backToSheets: 'Back to all sheets',
        allSheets: 'All sheets', backToOrders: 'Back to orders', backToChat: 'Back to chat', manage: 'Manage', backToManage: 'Back to Manage',
      },
    },
  },
  th: {
    translation: {
      language: 'ภาษา',
      screen: { splash: 'หน้าจอเริ่มต้น', home: 'หน้ารวมชีต', sheetOrders: 'รายการออเดอร์ในชีต', detail: 'รายละเอียดออเดอร์', analytics: 'วิเคราะห์ข้อมูล', image: 'รูปภาพ', settings: 'ตั้งค่า', admin: 'เข้าสู่ระบบผู้ดูแล' },
      splash: { tagline: 'พรีออเดอร์ของน่ารักจากทั่วโลก\nส่งตรงถึงมือคุณ', continue: 'ข้ามหน้ารอและไปหน้าหลัก', loading: 'กำลังเตรียมพื้นที่ทำงาน…', logoAlt: 'โลโก้ Sweetie Station' },
      sheets: {
        kicker: 'จัดการพรีออเดอร์ Sweetie', title: 'ชีต', sheetCountShort: '{{count}} ชีต', unpaidCount: 'ค้างจ่าย {{count}}', current: 'เดือนปัจจุบัน', chips: { all: 'ทั้งหมด', sales: 'ยอดขาย', haul: 'หิ้วสินค้า', unpaid: 'ค้างจ่าย' }, chooseMonth: 'เลือกเดือน', sheetCount: '{{count}} ชีต · แตะเพื่อดูออเดอร์',
        allSheets: 'ชีตทั้งหมด', showControls: 'แสดงช่องค้นหาและตัวกรอง', hideControls: 'ซ่อนช่องค้นหาและตัวกรอง', orderCount: '{{count}} ออเดอร์', partialOrderCount: 'โหลดแล้วอย่างน้อย {{count}} ออเดอร์', loadingMore: 'กำลังโหลดเพิ่ม', loadMoreFailed: 'โหลดไม่ครบ — แตะเพื่อไปลองอีกครั้ง', profit: 'กำไรสุทธิ', partialProfit: 'กำไรบางส่วน', monthSummary: '{{orders}} ออเดอร์ · ฿{{total}}', search: 'ค้นหาชีต', noMatch: 'ไม่พบชีตที่ตรงกับคำค้นหา', empty: 'ยังไม่มีออเดอร์ ชีตของเดือนนี้จะถูกสร้างเมื่อสร้างออเดอร์แรก',
        kind: { sales: 'ยอดขาย', haul: 'หิ้วสินค้า' },
        jan: 'มกราคม', feb: 'กุมภาพันธ์', mar: 'มีนาคม', apr: 'เมษายน', may: 'พฤษภาคม', june: 'มิถุนายน', haulJul: 'กวางโจว · 4–18 ก.ค.', july: 'กรกฎาคม', aug: 'สิงหาคม', sep: 'กันยายน',
        haulSep: 'กวางโจว · 16–23 ก.ย.', oct: 'ตุลาคม', nov: 'พฤศจิกายน', dec: 'ธันวาคม',
      },
      orders: {
        title: 'รายการออเดอร์', orders: 'ออเดอร์', statSales: 'ยอดขาย', statProfit: 'กำไรสุทธิ', refresh: 'รีเฟรช', refreshing: 'กำลังอัปเดต', pullToRefresh: 'ดึงลงเพื่อรีเฟรช', releaseToRefresh: 'ปล่อยเพื่อรีเฟรช', open: 'เปิดออเดอร์', showSummary: 'แสดงสรุปรายเดือน', hideSummary: 'ซ่อนสรุปรายเดือน',
        item: 'ชิ้น', items: 'ชิ้น', oneItem: '1 ชิ้น', manyItems: '{{count}} ชิ้น', itemCount: '{{count}} รายการ', resultCount: 'แสดง {{shown}} จาก {{total}} ออเดอร์', resultCountPartial: 'แสดง {{shown}} · โหลดแล้ว {{total}}+ ออเดอร์', search: 'ค้นหาลูกค้าหรือสินค้า', closeSearch: 'ปิดช่องค้นหา', searchItems: 'ค้นหารายการสินค้า', noMatch: 'ไม่พบออเดอร์ที่ตรงกัน', compactView: 'รายการแบบย่อ', cardView: 'การ์ดแบบละเอียด', edit: 'แก้ไข', editSaved: 'บันทึกการแก้ไขออเดอร์แล้ว', loadingMore: 'กำลังโหลดออเดอร์เพิ่ม…', endOfList: 'แสดงครบแล้ว', profit: 'กำไร', profitUnavailable: '—',
      },
      details: { title: 'รายละเอียดออเดอร์', summary: 'สรุปออเดอร์', status: 'สถานะออเดอร์', statusHint: 'เปลี่ยนสถานะชำระเงินและจัดส่งได้ที่นี่', saving: 'กำลังบันทึกสถานะ…', itemCount: '{{count}} ชิ้น' },
      lineContacts: { loading: 'กำลังโหลดรายชื่อ LINE…' },
      settings: { title: 'ตั้งค่า', kicker: 'Sweetie Station', subtitle: 'จัดการภาษาและบัญชีของคุณ', preferences: 'การตั้งค่า', data: 'เอกสาร (สำหรับ Developer)', backupHint: 'ดาวน์โหลดสำเนาข้อมูลออเดอร์และการตั้งค่าแอป', account: 'บัญชี', displayLanguage: 'ภาษาที่แสดง' },
      image: { importing: 'กำลังเตรียมรูป…', importError: 'เปิดรูปบางรูปไม่ได้ กรุณาลองเลือกรูปอื่น', renderError: 'สร้างรูปนี้ไม่สำเร็จ ลองนำรูปออกแล้วเลือกใหม่', settingsAll: 'ตั้งค่าทุกรูป', done: 'เสร็จ', moveCaption: 'ย้ายข้อความ', downloadImage: 'ดาวน์โหลดรูป', title: 'รูปภาพ', heading: 'สร้างรูปพร้อมข้อความ', description: 'เพิ่มข้อความบนรูปสินค้า พร้อมจัดแนวข้อความได้ตามต้องการ', settings: 'ตั้งค่าข้อความและรูป', format: 'รูปแบบรูปภาพ', formatOriginal: 'ขนาดเดิม', formatSquare: 'สี่เหลี่ยมจัตุรัส', textColor: 'สีข้อความ', colorBlack: 'ดำ', colorPink: 'ชมพู', showLogo: 'แสดงโลโก้ร้าน', showWatermark: 'แสดงลายน้ำ sweetie.station', watermarkOrientation: 'แนวลายน้ำ', watermarkStraight: 'ตรง', watermarkDiagonal: 'เอียง', logoAlt: 'โลโก้ Sweetie Station', textLabel: 'ข้อความบนรูป', textPlaceholder: 'พิมพ์ข้อความประกาศ…', pricePlaceholder: '450', captionType: 'ประเภทข้อความ', captionCustom: 'กำหนดเอง', captionPrice: 'ราคา', priceCaptionFormat: '{{number}}.- ส่งฟรี', copiedToClipboard: 'คัดลอกไปยังคลิปบอร์ดแล้ว', clipboardUnavailable: 'เข้าถึงคลิปบอร์ดไม่ได้ กรุณาอนุญาตสิทธิ์ในเบราว์เซอร์แล้วลองอีกครั้ง', alignment: 'จัดแนวข้อความ', fontSize: 'ขนาดตัวอักษร', fontSmall: 'เล็ก', fontMedium: 'กลาง', fontLarge: 'ใหญ่', alignLeft: 'ชิดซ้าย', alignCenter: 'กึ่งกลาง', alignRight: 'ชิดขวา', upload: 'เลือกรูปภาพ', uploadHint: 'เลือกได้มากกว่าหนึ่งรูป', clearImages: 'ล้างรูป', mode: 'โหมดข้อความ', settingsForImage: 'ตั้งค่ารูปและข้อความที่ {{number}}', modeNormal: 'ปกติ', modeMultiple: 'หลายอัน', multipleModeHint: 'แต่ละรูปมีข้อความแยกกัน กดคัดลอกข้อความจากรูปหนึ่ง แล้วกดวางในอีกรูปได้', captionForImage: 'ข้อความบนรูปที่ {{number}}', copyText: 'คัดลอกข้อความ', copiedText: 'คัดลอกแล้ว', pasteText: 'วางข้อความ', longPressSaveHint: 'แตะค้างที่รูป แล้วเลือก “บันทึกรูปภาพ”', preparingPreview: 'กำลังเตรียมรูปสำหรับบันทึก…', previews: 'ตัวอย่างรูป', previewAlt: 'ตัวอย่าง {{name}}', remove: 'นำ {{name}} ออก', editPosition: 'ย้ายข้อความ', finishPosition: 'เสร็จสิ้นการแก้ไขข้อความ', dragHint: 'ลากข้อความเพื่อย้ายตำแหน่ง หรือลากมุมเพื่อย่อ/ขยายและตัดบรรทัด', resizeCaption: 'ปรับความกว้างข้อความ', download: 'บันทึกรูป', downloaded: 'เริ่มดาวน์โหลดรูปแล้ว ตรวจสอบในแอปไฟล์หรือโฟลเดอร์ดาวน์โหลด', iosSaveTitle: 'บันทึกรูปลงเครื่อง', iosSaveHint: 'รูปนี้รวมข้อความแล้ว แตะค้างที่รูป แล้วเลือก “บันทึกรูปภาพ” เพื่อบันทึกรูปสุดท้ายลงเครื่อง', closeSavePreview: 'ปิดตัวอย่างรูป', closeSettings: 'ปิดหน้าตั้งค่า', exportError: 'สร้างรูปไม่สำเร็จ กรุณาลองเลือกรูปอื่น' },
      sync: { idle: 'ยังไม่ได้บันทึกการตั้งค่าแอป', syncing: 'กำลังบันทึกการตั้งค่าแอป…', synced: 'บันทึกการตั้งค่าแล้ว', offline: 'ออฟไลน์อยู่ — การเปลี่ยนแปลงในเครื่องยังไม่ถูกบันทึก', syncNow: 'บันทึกการตั้งค่า', storageNote: 'ออเดอร์ รูป รายจ่ายรายเดือน และการตั้งค่าแอปเก็บใน Netlify Database โดย sync ข้อมูลจาก master ด้วย npm run sync:be' },
      backup: { download: 'ดาวน์โหลดข้อมูลสำรองทั้งหมด', preparing: 'กำลังเตรียมไฟล์…', success: 'ดาวน์โหลดข้อมูลสำรองแล้ว', error: 'ดาวน์โหลดข้อมูลสำรองไม่สำเร็จ', rangeTitle: 'Export ออเดอร์', rangeHint: 'เลือกวันที่เริ่มต้นและสิ้นสุด ค่าเริ่มต้นคือย้อนหลัง 1 ปีถึงวันนี้', dateFrom: 'ตั้งแต่วันที่', dateTo: 'ถึงวันที่', exportRange: 'เอ็กซ์พอร์ตออเดอร์', rangePreparing: 'กำลังเตรียมไฟล์…', rangeSuccess: 'ดาวน์โหลดออเดอร์ตามช่วงวันที่แล้ว', rangeError: 'ส่งออกออเดอร์ตามช่วงวันที่ไม่สำเร็จ', invalidRange: 'กรุณาเลือกช่วงวันที่ให้ถูกต้อง', exportMonthly: 'ส่งออก', reportSuccess: 'ดาวน์โหลดรายงานรายเดือนแล้ว', reportError: 'ส่งออกรายงานรายเดือนไม่สำเร็จ' },
      auth: { kicker: 'ผู้ดูแล Sweetie Station', title: 'เข้าสู่ระบบผู้ดูแล', username: 'ชื่อผู้ใช้', password: 'รหัสผ่าน', showPassword: 'แสดงรหัสผ่าน', hidePassword: 'ซ่อนรหัสผ่าน', signIn: 'เข้าสู่ระบบ', signingIn: 'กำลังเข้าสู่ระบบ…', logout: 'ออกจากระบบ', invalid: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', connectionError: 'เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง', secureSession: 'เซสชันของคุณได้รับการปกป้อง' },
      detail: {
        orderDay: '{{day}}', quantity: '{{count}} {{unit}}', piece: 'ชิ้น', pieces: 'ชิ้น', paymentFull: 'จ่ายเต็มแล้ว', paymentDeposit: 'มัดจำ', paymentUnpaid: 'ยังไม่ได้ชำระ',
        shippingNotOrdered: 'ยังไม่ได้สั่ง', shippingOrdered: 'สั่งแล้ว', shippingInbound: 'รอเข้าไทย', shippingSent: 'ส่งแล้ว', shippingArrived: 'ถึงไทยแล้ว', shippingReady: 'รอส่ง', notSet: 'ไม่มีข้อมูล', lineName: 'ชื่อไลน์', customer: 'ชื่อลูกค้า', mockCustomerImage: 'รูปโปรไฟล์ตัวอย่าง',
        items: 'รายการสินค้า', itemNumber: 'รายการที่ {{number}}', itemImage: 'รายการที่ {{number}} รูปที่ {{image}}', photoName: 'ชื่อรูปภาพ', profitMargin: 'อัตรากำไร', itemProfit: 'กำไรสินค้า', itemProfitPerUnit: 'กำไร/ชิ้น', previewImage: 'ดูรูปสินค้าแบบเต็มขนาด', imagePreview: 'ตัวอย่างรูปสินค้า', closeImagePreview: 'ปิดรูปสินค้า', campaign: 'แคมเปญ', discount: 'ส่วนลดแคมเปญ', saveCampaign: 'บันทึกแคมเปญ', savingCampaign: 'กำลังบันทึก…', totalBeforeDiscount: 'ก่อนหักส่วนลด', totalAfterDiscount: 'หลังหักส่วนลด',
        totalSales: 'ยอดขายรวม', totalProfit: 'กำไรรวม', bank: 'ยอดที่โอนแล้ว', deposit: 'ยอดมัดจำที่เหลือ',
      },
      detailFields: {
        discount: 'ส่วนลด', chinaPrice: 'ราคาจีน', costTHB: 'ต้นทุน (฿)', profit: 'กำไร', shipping: 'ค่าส่ง',
        extraShipping: 'ค่าส่งเพิ่มเติม', productCostY: 'ค่าสินค้า (Y)', productCostB: 'ค่าสินค้า (B)', costRMB: 'ต้นทุน (หยวน)',
        chinaShipping: 'ค่าส่งจีน', netProfit: 'กำไรสุทธิ',
      },
      createOrder: {
        title: 'สร้างออเดอร์', increase: 'เพิ่มจำนวน', decrease: 'ลดจำนวน', editTitle: 'แก้ไขออเดอร์', update: 'บันทึกการแก้ไข', open: 'สร้างออเดอร์', close: 'ปิดหน้าสร้างออเดอร์', discardUnsaved: 'มีข้อมูลออเดอร์ที่ยังไม่บันทึก ต้องการละทิ้งหรือไม่?', orderInfo: 'ข้อมูลออเดอร์', stepInfo: 'ข้อมูล', stepItems: 'สินค้า', stepReview: 'ยืนยัน', stepProgress: 'ขั้นตอน {{current}} จาก {{total}}', next: 'ถัดไป', back: 'ย้อนกลับ', create: 'สร้างออเดอร์', requiredFieldsNote: 'ช่องที่ต้องกรอกมีเครื่องหมาย *', fulfillmentPayment: 'การชำระเงินและจัดส่ง', statusHint: 'เปลี่ยนสถานะภายหลังได้', campaignSummary: 'แคมเปญและยอดรวม', liveSummary: 'ยอดจะอัปเดตตามข้อมูลที่กรอก', linePlaceholder: 'บัญชีหรือชื่อ LINE', useNewLine: 'ใช้ “{{name}}” (ใหม่)',
        customerPlaceholder: 'ชื่อลูกค้า', day: 'วันที่สั่งซื้อ', itemNumber: 'สินค้า {{number}}', itemName: 'ชื่อสินค้า', photoName: 'ตั้งชื่อรูปภาพ', optional: 'ไม่บังคับ', photoNamePlaceholder: 'เช่น กระเป๋าริบบิ้นสีฟ้า',
        quantity: 'จำนวน', price: 'ยอดขาย (฿)', bank: 'ยอดที่โอนแล้ว (฿)', costRMB: 'ต้นทุนต่อชิ้น (หยวน)', exchangeRate: 'เรทหยวนเป็นบาท', exchangeRateHint: 'ใช้เรทตั้งต้นที่บันทึกไว้ในอุปกรณ์ และแก้ไขได้ตามต้องการ', depositDue: 'ยอดค้างจ่ายของรายการนี้', orderDepositDue: 'ยอดค้างจ่ายของออเดอร์', costTHBPreview: 'ต้นทุนรวม', estimatedProfit: 'กำไรโดยประมาณ', isCampaign: 'ออเดอร์แคมเปญ', campaignDiscount: 'ส่วนลด (฿)', afterDiscount: 'ยอดหลังหักส่วนลด', paymentStatusPreview: 'สถานะชำระเงินอัตโนมัติ', paymentStatus: 'สถานะชำระเงิน',
        shippingStatus: 'สถานะจัดส่ง', uploadPhoto: 'อัปโหลดรูปสินค้า', chooseMonthImage: 'ใช้รูปจากเดือนนี้', imagePrefillHint: 'เมื่อเลือกรูปที่มีอยู่ ระบบจะเติมชื่อสินค้าและยอดขายให้อัตโนมัติ', preparingImage: 'กำลังเตรียมรูป…',
        sheet: 'ชีต', lineAccount: 'บัญชี LINE', accountSearch: 'ค้นหาบัญชี LINE', changeAccount: 'เปลี่ยน', accountRequired: 'กรุณาเลือกบัญชี LINE', chooseFromStock: 'เลือกจากสต็อก', insufficientStock: 'สต็อกไม่พอ: {{items}} ลดจำนวนหรือเติมสต็อกก่อน', stockLeft: '{{name}} (เหลือ {{count}})', searchStock: 'ค้นหาสินค้าในสต็อก', noStock: 'ยังไม่มีสินค้าในสต็อก เพิ่มได้ที่หน้าสต็อก', stockPrefillHint: 'เลือกสินค้าจากสต็อก ระบบจะเติมชื่อ รูป ราคา และต้นทุนให้', monthOnlyImages: 'เลือกรูปจาก {{month}} เท่านั้น', filterMonthImages: 'ค้นหารูปในเดือนนี้', noMonthImages: 'ยังไม่มีรูปสินค้าในชีตนี้',
        selectedImage: 'รูปสินค้าที่เลือก', removeImage: 'ลบรูป', addItem: 'เพิ่มสินค้า', remove: 'ลบ',
        cancel: 'ยกเลิก', save: 'บันทึกออเดอร์', localOnly: 'ออเดอร์นี้จะบันทึกใน Netlify Database',
        savedNotice: 'บันทึกออเดอร์แล้ว', imageTypeError: 'กรุณาเลือกไฟล์รูปภาพ', imageReadError: 'เตรียมรูปภาพนี้ไม่สำเร็จ',
      },
      expenses: { title: 'รายจ่ายประจำเดือน', settingsTitle: 'ตั้งค่ารายจ่ายประจำเดือน', open: 'รายจ่าย', close: 'ปิดรายจ่ายประจำเดือน', done: 'เสร็จสิ้น', save: 'บันทึกรายจ่าย', savePrompt: 'ตรวจสอบรายการ แล้วกดยืนยันเพื่อบันทึกรายจ่ายของเดือนนี้', note: 'รายจ่ายนอกเหนือจากต้นทุนสินค้า', add: 'เพิ่มรายจ่าย', remove: 'ลบรายจ่าย', category: 'หมวดรายจ่าย', description: 'รายละเอียด / หมายเหตุ', amount: 'จำนวนเงิน (฿)', empty: 'ยังไม่มีรายจ่ายประจำเดือน', discardUnsaved: 'ต้องการละทิ้งรายการรายจ่ายที่ยังไม่บันทึกหรือไม่?', shipping: 'ค่าขนส่ง', packaging: 'ค่าแพ็กเกจจิ้ง', ads: 'ค่าโฆษณา', other: 'อื่น ๆ' },
      createSheet: { open: 'สร้างชีต', title: 'สร้างชีตใหม่', close: 'ปิดหน้าสร้างชีต', name: 'ชื่อชีต', namePlaceholder: 'เช่น ออเดอร์พิเศษ', month: 'เดือน', year: 'ปี', preview: 'ตัวอย่างชีตใหม่', destination: 'ระบบจะเพิ่มชีตใหม่ใน Netlify Database', create: 'สร้างชีต', localOnly: 'สร้างชีตใหม่ใน Netlify Database', creating: 'กำลังสร้างชีต…', createError: 'สร้างชีตไม่สำเร็จ', validation: 'กรุณาใส่ชื่อชีตและปีระหว่าง 2000–2100', discardUnsaved: 'ต้องการละทิ้งข้อมูลชีตที่ยังไม่บันทึกหรือไม่?' },
      analytics: {
        title: 'วิเคราะห์ข้อมูล', moreMetrics: 'ดูตัวชี้วัดเพิ่มเติม', currentMonth: 'ภาพรวมเดือนปัจจุบัน', monthPicker: 'เดือน', monthOverview: 'ภาพรวมรายเดือน', selectedMonthSales: 'ยอดขายเดือนที่เลือก', itemProfit: 'กำไรสินค้า', partialItemProfit: 'กำไรสินค้าบางส่วน', topItems: 'สินค้าขายดีประจำเดือน', topItemsHint: 'เรียงตามจำนวนชิ้นที่ขายได้', topItemsEmpty: 'เดือนนี้ยังไม่มีข้อมูลสินค้าที่ระบุชื่อหรือรูปได้', unnamedItem: 'สินค้าไม่ระบุชื่อ', unitsSold: 'ขายได้ {{count}} ชิ้น', itemSalesValue: 'ยอดขาย', sales: 'ยอดขาย', orders: 'ออเดอร์', items: 'จำนวนสินค้า', shipped: 'ส่งแล้ว', totalSales: 'ยอดขายทั้งหมด', totalProfit: 'กำไรสุทธิหลังหักรายจ่าย', currentScopeProfit: 'ของเดือนนี้', filteredScopeProfit: 'กำไรจากออเดอร์ที่กรอง (ยังไม่หักรายจ่ายรายเดือน)', netProfitNote: 'หักรายจ่ายรายเดือน ฿{{amount}}แล้ว', partialProfitNote: 'มีข้อมูลกำไร {{known}}/{{total}} รายการ; ยังไม่หักรายจ่ายรายเดือน', monthlyChange: 'การเปลี่ยนแปลงยอดขายรายเดือน', yearlyChange: 'การเปลี่ยนแปลงยอดขายเทียบปีที่แล้ว', changeContext: 'เทียบกับช่วงเดียวกันของ{{month}} ตามตัวกรองสถานะเดียวกัน', yearlyContext: 'เทียบกับปี {{year}} (ยอดขายทั้งเดือน)', noComparison: 'ยังไม่มีข้อมูลเดือนก่อนหน้าให้เปรียบเทียบ', noYearlyComparison: 'ไม่มีข้อมูลเดือนเดียวกันของปีก่อน', noPeriodProfit: 'กรอกต้นทุนหรือกำไรของสินค้าในออเดอร์เพื่อคำนวณกำไรสุทธิ', noPeriodProfitShort: 'ยังไม่มีข้อมูลต้นทุน/กำไร',
        salesProfitGraph: 'กราฟยอดขายและกำไรสุทธิรายเดือน', chartProfitNote: 'แท่งกำไรสีอ่อนคือกำไรบางส่วน เพราะบางรายการในเดือนนั้นยังไม่มีต้นทุน', partialDataNote: 'บางชีตโหลดข้อมูลได้ไม่ครบ กราฟจึงอาจแสดงยอดบางส่วน', statusTitle: 'สถานะออเดอร์', monthlySales: 'ยอดขายรายเดือน', allSheets: 'ดูชีตทั้งหมด', thisMonth: 'ยอดขายเดือนนี้', filteredSales: 'ยอดขายตามสถานะ', averageSales: 'ยอดขายเฉลี่ยต่อเดือน', averageProfit: 'กำไรเฉลี่ยต่อรายการ', averageMonths: 'จาก {{count}} เดือนที่มีข้อมูล', profitSample: 'จาก {{count}} รายการที่มีข้อมูลต้นทุนหรือกำไร', profitCoverage: 'มีข้อมูลกำไร {{known}} จาก {{total}} รายการ', noProfitData: 'ชีตที่เชื่อมไว้ไม่มีข้อมูลกำไร',
      },
      filters: { sheetType: 'ประเภทชีต', allSheets: 'ทุกประเภท', sortSheets: 'เรียงชีต', monthOrder: 'ตามเดือน', salesHigh: 'ยอดขาย: มากไปน้อย', salesHighShort: 'ยอดขายสูง', salesLow: 'ยอดขาย: น้อยไปมาก', salesLowShort: 'ยอดขายต่ำ', ordersHigh: 'จำนวนออเดอร์: มากไปน้อย', nameAZ: 'ชื่อ: ก ถึง ฮ', nameAZShort: 'ชื่อ A–Z', status: 'กรองตามสถานะ', allStatuses: 'ทุกสถานะ', sort: 'เรียงตาม', statusAZ: 'สถานะ', newest: 'ใหม่ไปเก่า', oldest: 'เก่าไปใหม่', unlisted: 'ไม่ระบุสถานะ', sortItems: 'เรียงสินค้า', sheetControls: 'ค้นหาและตัวกรองชีต', activeCount: 'ตัวกรองที่ใช้ {{count}} รายการ', clear: 'ล้างตัวกรอง', show: 'ตัวกรอง', hide: 'ซ่อนตัวกรอง' },
      sheet: {
        loading: 'กำลังโหลดข้อมูลทุกชีต…', loadingShort: 'กำลังโหลด…', loadingMoreData: 'กำลังดาวน์โหลดออเดอร์เพิ่ม…', loadMoreError: 'ดาวน์โหลดออเดอร์ชุดถัดไปไม่สำเร็จ', empty: 'ยังไม่มีออเดอร์ในชีตนี้',
        error: 'โหลดชีตนี้ไม่สำเร็จ', errorShort: 'โหลดไม่ได้', retry: 'ลองอีกครั้ง',
      },
      fulfillment: {
        label: 'ประเภทสินค้า', ready: 'พร้อมส่ง', preorder: 'พรีออเดอร์',
        readyHint: 'มีของอยู่แล้ว ต้องใส่ต้นทุนก่อนบันทึก', preorderHint: 'ยังไม่ต้องใส่ต้นทุน ใส่ตอนกดว่าซื้อให้แล้ว', fromStockHint: 'เลือกจากสต็อก จึงเป็นสินค้าพร้อมส่ง',
      },
      progress: {
        title: 'ขั้นตอนออเดอร์', created: 'สร้างออเดอร์แล้ว', paid: 'ลูกค้าจ่ายเงิน', markPaid: 'ติ๊กเมื่อจ่ายครบ', paidDone: 'จ่ายครบแล้ว',
        purchased: 'ซื้อให้แล้ว', markPurchased: 'กดว่าซื้อให้แล้ว', costIntro: 'ใส่ต้นทุนของสินค้าพรีออเดอร์แต่ละชิ้น และเรทที่จ่ายจริง', confirmPurchased: 'บันทึกว่าซื้อแล้ว', purchasedNote: 'เรท {{rate}} บาท/หยวน',
        arrived: 'ของถึงไทยแล้ว', markArrived: 'กดว่าของมาแล้ว',
        shipped: 'ส่งของแล้ว', markShipped: 'กดว่าส่งแล้ว', trackingNo: 'เลขพัสดุ', trackingPlaceholder: 'เช่น TH1234567890', confirmShipped: 'บันทึกว่าส่งแล้ว',
        undo: 'ย้อนกลับ', copy: 'คัดลอก',
      },
      chat: {
        title: 'แชท', refresh: 'รีเฟรชแชท', search: 'ค้นหาชื่อหรือข้อความ', clearSearch: 'ล้างคำค้นหา', filter: 'กรองแชท', all: 'ทั้งหมด', unreadOnly: 'ยังไม่อ่าน', loading: 'กำลังโหลดแชท…', loadError: 'โหลดแชทไม่สำเร็จ', empty: 'ยังไม่มีแชท LINE ข้อความใหม่จากลูกค้าจะแสดงที่นี่', noMatch: 'ไม่พบแชทที่ตรงกับคำค้นหา', noUnread: 'อ่านครบแล้ว ไม่มีแชทค้าง', unknownCustomer: 'ลูกค้า LINE', peekStillUnread: 'ดูตัวอย่าง · ยังไม่อ่าน {{count}} ข้อความ', peekRead: 'ดูตัวอย่าง', peekClose: 'ปิด', peekOpen: 'เปิดแชท', unreadCount: 'ยังไม่อ่าน {{count}} ข้อความ', unreadCustomers: 'ลูกค้ายังไม่อ่าน {{count}} คน', you: 'คุณ',
        preview: { image: '📷 รูปภาพ', video: '🎬 วิดีโอ', audio: '🎤 ข้อความเสียง', sticker: 'สติกเกอร์', location: '📍 ตำแหน่ง', file: '📎 ไฟล์', unknown: 'ข้อความที่ไม่รองรับ' },
        threadWith: 'แชทกับ {{name}}', back: 'กลับไปหน้าแชท', createOrder: 'สร้างออเดอร์', orderCount: '{{count}} ออเดอร์', balanceDue: 'ค้างจ่าย ฿{{amount}}', due: 'ค้าง {{amount}}', allPaid: 'ชำระครบแล้ว',
        loadEarlier: 'โหลดข้อความก่อนหน้า', loadingEarlier: 'กำลังโหลด…', noMessages: 'ยังไม่มีข้อความ', today: 'วันนี้', yesterday: 'เมื่อวาน', unsent: 'ข้อความนี้ถูกยกเลิกแล้ว', openImage: 'เปิดรูป', closeImage: 'ปิดรูป', openMap: 'เปิดใน Google Maps', openFile: 'ดาวน์โหลดไฟล์',
        sending: 'กำลังส่ง…', failed: 'ส่งไม่สำเร็จ', retry: 'ส่งอีกครั้ง', discard: 'ลบ', composerPlaceholder: 'พิมพ์ข้อความตอบกลับ…', send: 'ส่ง', quickReplies: 'ข้อความด่วน',
        quick: { greeting: 'สวัสดีค่ะ 💕 ขอบคุณที่ทักมานะคะ', checking: 'รับทราบค่ะ เดี๋ยวแอดมินเช็กให้นะคะ', paid: 'ได้รับยอดโอนแล้วค่ะ ขอบคุณมากนะคะ 🙏', shipped: 'จัดส่งสินค้าแล้วนะคะ 📦', address: 'รบกวนแจ้งชื่อ ที่อยู่ และเบอร์โทรสำหรับจัดส่งด้วยนะคะ', thanks: 'ขอบคุณที่สั่งซื้อนะคะ 💕' },
        sendSummary: 'ส่งสรุปออเดอร์ให้ลูกค้าทาง LINE', summaryFailed: 'บันทึกออเดอร์แล้ว แต่ส่งสรุปทาง LINE ไม่สำเร็จ',
      },
      push: { promptTitle: 'รับแจ้งเตือนเมื่อมีข้อความ LINE ใหม่', promptHint: 'เปิดการแจ้งเตือนบนอุปกรณ์นี้ จะได้ไม่พลาดข้อความลูกค้า', installHint: 'บน iPhone กดปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม” จากนั้นเปิด Sweetie จากหน้าจอโฮมเพื่อเปิดการแจ้งเตือน', enable: 'เปิด', dismiss: 'ซ่อน', settingTitle: 'แจ้งเตือนแชท LINE', on: 'เปิดอยู่', off: 'ปิดอยู่', denied: 'ถูกบล็อก', needsInstall: 'เพิ่มลงหน้าโฮมก่อน', unsupported: 'ไม่รองรับ', deniedHint: 'การแจ้งเตือนถูกบล็อก กรุณาอนุญาตการแจ้งเตือนของเว็บนี้ในการตั้งค่าเบราว์เซอร์หรือเครื่อง', test: 'ส่งแจ้งเตือนทดสอบ', testSent: 'ส่งแล้ว อีกสักครู่จะเด้งขึ้นมา', error: 'ตั้งค่าการแจ้งเตือนไม่สำเร็จ กรุณาลองอีกครั้ง' },
      stock: { title: 'สต็อกสินค้า', products: 'สินค้า', units: 'จำนวนในสต็อก', outOfStock: 'หมดสต็อก', search: 'ค้นหาสินค้า', filter: 'กรองสต็อก', filters: { all: 'ทั้งหมด', in: 'มีของ', out: 'หมด' }, empty: 'ยังไม่มีสินค้า กด + เพื่อเพิ่มสินค้าชิ้นแรก', noMatch: 'ไม่พบสินค้าที่ตรงกับคำค้นหา', loadError: 'โหลดสินค้าไม่สำเร็จ', inStock: 'เหลือ {{count}}', soldOut: 'หมด', add: 'เพิ่มสินค้า', edit: 'แก้ไขสินค้า', close: 'ปิด', photo: 'รูปสินค้า', name: 'ชื่อสินค้า', price: 'ราคาขายต่อชิ้น (฿)', quantity: 'จำนวนในสต็อก', cost: 'ต้นทุนต่อชิ้น (หยวน)', note: 'หมายเหตุ', save: 'บันทึกสินค้า', delete: 'ลบ', confirmDelete: 'ลบ “{{name}}” ออกจากสต็อก?', saveError: 'บันทึกสินค้าไม่สำเร็จ', deleteError: 'ลบสินค้าไม่สำเร็จ', discardUnsaved: 'มีข้อมูลสินค้าที่ยังไม่บันทึก ต้องการละทิ้งหรือไม่?' },
      nav: {
        logout: 'ออกจากระบบ', label: 'เมนูหลัก', home: 'หน้าหลัก', orders: 'ออเดอร์', stock: 'สต็อก', chat: 'แชท', analytics: 'วิเคราะห์', image: 'รูปภาพ', settings: 'ตั้งค่า', backToSheets: 'กลับไปชีตทั้งหมด',
        allSheets: 'ชีตทั้งหมด', backToOrders: 'กลับไปรายการออเดอร์', backToChat: 'กลับไปที่แชท', manage: 'จัดการ', backToManage: 'กลับไปหน้าจัดการ',
      },
    },
  },
} as const

const languageDefaultVersionKey = 'sweetie-language-default-th-v1'
const explicitLanguageChoiceKey = 'sweetie-language-user-selected'
let initialLanguage = 'th'
try {
  const savedLanguage = localStorage.getItem('sweetie-language')
  const explicitlySelected = localStorage.getItem(explicitLanguageChoiceKey) === '1'
  const defaultMigrated = localStorage.getItem(languageDefaultVersionKey) === '1'
  const validSavedLanguage = savedLanguage === 'th' || savedLanguage === 'en'

  // Older builds defaulted to English and copied it to the shared snapshot. Migrate that
  // implicit default once, while preserving a language the user explicitly selected.
  initialLanguage = defaultMigrated
    ? validSavedLanguage ? savedLanguage : 'th'
    : explicitlySelected && validSavedLanguage ? savedLanguage : 'th'
  localStorage.setItem('sweetie-language', initialLanguage)
  localStorage.setItem(languageDefaultVersionKey, '1')
} catch {
  // Keep Thai as the default when browser storage is unavailable.
}

if (typeof document !== 'undefined') document.documentElement.lang = initialLanguage

type Tree = { [key: string]: string | Tree }
/** Adds strings from `extra` that `base` does not have yet; existing strings win. */
function fillMissing(base: Tree, extra: Tree): Tree {
  const out: Tree = { ...base }
  for (const [key, value] of Object.entries(extra)) {
    const current = out[key]
    out[key] = current === undefined ? value : typeof current === 'object' && typeof value === 'object' ? fillMissing(current, value) : current
  }
  return out
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: fillMissing(fillMissing(resources.en.translation as unknown as Tree, flowResources.en), { ...workResources.en, ...postXResources.en }) },
    th: { translation: fillMissing(fillMissing(resources.th.translation as unknown as Tree, flowResources.th), { ...workResources.th, ...postXResources.th }) },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

export default i18n
