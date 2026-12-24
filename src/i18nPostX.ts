// Strings for the Post to X page. Merged in i18n.ts.

const en = {
  nav: { postX: 'Post to X' },
  manage: { postX: 'Copy an Instagram post to X' },
  postX: {
    title: 'Post to X', back: 'Back to posts', recent: 'Recent Instagram posts', linkLabel: 'Instagram post link', find: 'Find', more: 'Load more', empty: 'No posts found.', retry: 'Try again', loading: 'Loading…',
    connect: 'Connect X', connected: 'Connected to @{{name}}', disconnect: 'Disconnect', connectHint: 'Sign in to the shop’s X account once.', connectFailed: 'X was not connected. Try again.', disconnectAsk: 'Disconnect X?',
    saved: 'Saved posts', emptySaved: 'Paste an Instagram link above to start.', notSaved: 'This post is not in the app yet', notSavedHint: 'Send the command below in Claude Code. Claude opens the post in Chrome and saves its caption and photos here.', openSaved: 'Saved, open it', remove: 'Delete post', removeAsk: 'Delete this post from the app?', removeText: 'Instagram and X are not touched. If it is waiting for X, it also leaves the queue.',
    photos: '{{count}} photos', videos: '{{count}} videos', posted: 'Posted', unfinished: 'Unfinished', noCaption: 'No caption',
    caption: 'Caption', hashtags: 'Hashtags', addTag: 'Add a hashtag', add: 'Add', choosePhotos: 'Photos and videos ({{count}} chosen)', photoHint: 'Tap to leave one out. The number is the post it goes in.', photoLabel: 'Photo {{number}}', videoLabel: 'Video {{number}}', skipped: '{{count}} videos will not be copied.',
    closing: 'Add the closing post (LINE + QR)', editTemplate: 'Edit hashtags and closing post', preview: 'Thread preview', part: 'Post {{number}}',
    submit: 'Post {{count}} to X', confirmTitle: 'Post to X now?', confirmText: '{{count}} posts will go live on @{{name}}. X charges for every post.', confirmAgain: 'This was already posted. It will be posted again as a new thread.', cancel: 'Cancel',
    working: 'Posting {{done}} of {{total}}… keep this page open.', done: 'The thread is live on X.', view: 'Open on X', again: 'Post again', resume: 'Continue posting', paused: '{{done}} of {{total}} posts are live.',
    unsure: 'X did not answer for post {{number}}. Check X first: is it there?', notThere: 'Not there, post it', openX: 'Check on X', forget: 'Stop and start over', forgetAsk: 'Start over? Posts already on X stay there; delete them on X if you do not want them.',
    template: 'Hashtags and closing post', setName: 'Set name', setTags: 'Hashtags in this set', addSet: 'Add a set', removeSet: 'Remove set', closingText: 'Closing post text', closingImages: 'Closing post photos (up to 4)', addImage: 'Add photo', removeImage: 'Remove photo', save: 'Save', discard: 'Your changes will be lost.',
    queue: 'Save {{count}} posts for Claude', waiting: 'Waiting', queued: '{{count}} posts are ready', queuedHint: 'Open Claude Code in this project and send the command below. Claude fills in X and asks you before it posts.', queuePosting: 'Claude is posting this', queuePostingHint: 'If Claude stopped halfway, send the command again. It checks X before posting anything.', copyCommand: 'Copy {{command}}', copied: 'Copied', unqueue: 'Take out of the queue',
    error: {
      ig_not_set: 'Instagram is not set up yet.', ig_token: 'Instagram access has expired. Create a new token.', ig_failed: 'Could not read Instagram. Try again.', posting: 'Claude is posting this. Take it out of the queue first.', ig_not_saved: 'This post is not in the app any more. Ask Claude to fetch it again.', ig_bad_link: 'This is not an Instagram post link.', ig_not_found: 'This post was not found on the shop’s Instagram.',
      x_not_set: 'X is not set up yet.', x_not_connected: 'X is not connected. Connect it again.', x_failed: 'X did not respond. Try again.', x_rejected: 'X did not accept this post.', x_limit: 'X’s posting limit was reached. Wait a while and continue.', x_credits: 'X API credits have run out. Top up, then continue.',
      image_failed: 'A photo could not be loaded.', video_api: 'Videos can only be posted by Claude in the browser. Leave the video out.', image_large: 'A photo is over 5 MB.', busy: 'This thread is being posted in another tab. Wait a moment.', exists: 'This post already has a thread.', empty: 'Add a caption or a photo.', bad_template: 'Check the hashtags: each needs a # and no spaces.', server: 'Something went wrong. Try again.',
    },
  },
}

const th: typeof en = {
  nav: { postX: 'โพสต์ลง X' },
  manage: { postX: 'คัดลอกโพสต์จาก Instagram ไปลง X' },
  postX: {
    title: 'โพสต์ลง X', back: 'กลับไปเลือกโพสต์', recent: 'โพสต์ล่าสุดใน Instagram', linkLabel: 'ลิงก์โพสต์ Instagram', find: 'ค้นหา', more: 'โหลดเพิ่ม', empty: 'ไม่พบโพสต์', retry: 'ลองอีกครั้ง', loading: 'กำลังโหลด…',
    connect: 'เชื่อมต่อ X', connected: 'เชื่อมต่อกับ @{{name}} แล้ว', disconnect: 'เลิกเชื่อมต่อ', connectHint: 'เข้าสู่ระบบบัญชี X ของร้านครั้งเดียว', connectFailed: 'เชื่อมต่อ X ไม่สำเร็จ ลองอีกครั้ง', disconnectAsk: 'เลิกเชื่อมต่อ X?',
    saved: 'โพสต์ที่ดึงมาแล้ว', emptySaved: 'วางลิงก์ Instagram ด้านบนเพื่อเริ่ม', notSaved: 'โพสต์นี้ยังไม่อยู่ในแอป', notSavedHint: 'ส่งคำสั่งด้านล่างใน Claude Code แล้ว Claude จะเปิดโพสต์ใน Chrome และเก็บแคปชั่นกับรูปมาไว้ที่นี่', openSaved: 'ดึงแล้ว เปิดดู', remove: 'ลบโพสต์', removeAsk: 'ลบโพสต์นี้ออกจากแอป?', removeText: 'ไม่กระทบโพสต์ใน Instagram และ X ถ้ารอลง X อยู่จะออกจากคิวด้วย',
    photos: '{{count}} รูป', videos: '{{count}} วิดีโอ', posted: 'โพสต์แล้ว', unfinished: 'โพสต์ค้างอยู่', noCaption: 'ไม่มีแคปชั่น',
    caption: 'แคปชั่น', hashtags: 'แฮชแท็ก', addTag: 'เพิ่มแฮชแท็ก', add: 'เพิ่ม', choosePhotos: 'รูปและวิดีโอ (เลือก {{count}})', photoHint: 'แตะเพื่อเอาออก ตัวเลขคือลำดับโพสต์ที่จะไปอยู่', photoLabel: 'รูปที่ {{number}}', videoLabel: 'วิดีโอที่ {{number}}', skipped: 'มีวิดีโอ {{count}} รายการที่จะไม่ถูกคัดลอก',
    closing: 'ใส่โพสต์ปิดท้าย (LINE + QR)', editTemplate: 'แก้แฮชแท็กและโพสต์ปิดท้าย', preview: 'ตัวอย่างเธรด', part: 'โพสต์ที่ {{number}}',
    submit: 'ลง X {{count}} โพสต์', confirmTitle: 'โพสต์ลง X เลยไหม?', confirmText: 'จะขึ้น {{count}} โพสต์ที่ @{{name}} ทันที และ X คิดค่าบริการทุกโพสต์', confirmAgain: 'โพสต์นี้เคยลงแล้ว จะลงซ้ำเป็นเธรดใหม่', cancel: 'ยกเลิก',
    working: 'กำลังโพสต์ {{done}} จาก {{total}}… อย่าเพิ่งปิดหน้านี้', done: 'เธรดขึ้น X แล้ว', view: 'เปิดดูใน X', again: 'โพสต์อีกครั้ง', resume: 'โพสต์ต่อ', paused: 'ขึ้นแล้ว {{done}} จาก {{total}} โพสต์',
    unsure: 'X ไม่ตอบกลับตอนลงโพสต์ที่ {{number}} กรุณาเช็กใน X ก่อนว่าขึ้นแล้วหรือยัง', notThere: 'ยังไม่ขึ้น ลงใหม่', openX: 'เช็กใน X', forget: 'หยุดและเริ่มใหม่', forgetAsk: 'เริ่มใหม่? โพสต์ที่ขึ้น X แล้วจะยังอยู่ ถ้าไม่ต้องการให้ลบเองใน X',
    template: 'แฮชแท็กและโพสต์ปิดท้าย', setName: 'ชื่อชุด', setTags: 'แฮชแท็กในชุดนี้', addSet: 'เพิ่มชุด', removeSet: 'ลบชุด', closingText: 'ข้อความโพสต์ปิดท้าย', closingImages: 'รูปโพสต์ปิดท้าย (สูงสุด 4)', addImage: 'เพิ่มรูป', removeImage: 'ลบรูป', save: 'บันทึก', discard: 'สิ่งที่แก้ไว้จะหายไป',
    queue: 'เก็บ {{count}} โพสต์ให้ Claude ลง', waiting: 'รอโพสต์', queued: 'พร้อมลง {{count}} โพสต์', queuedHint: 'เปิด Claude Code ในโปรเจกต์นี้แล้วส่งคำสั่งด้านล่าง Claude จะเตรียมใน X และถามก่อนกดโพสต์', queuePosting: 'Claude กำลังลงโพสต์นี้', queuePostingHint: 'ถ้า Claude หยุดกลางทาง ให้ส่งคำสั่งอีกครั้ง Claude จะเช็กใน X ก่อนลงใหม่', copyCommand: 'คัดลอก {{command}}', copied: 'คัดลอกแล้ว', unqueue: 'นำออกจากคิว',
    error: {
      ig_not_set: 'ยังไม่ได้ตั้งค่า Instagram', ig_token: 'สิทธิ์เข้าถึง Instagram หมดอายุ กรุณาสร้าง token ใหม่', ig_failed: 'อ่านข้อมูล Instagram ไม่สำเร็จ ลองอีกครั้ง', posting: 'Claude กำลังลงโพสต์นี้อยู่ นำออกจากคิวก่อนแล้วค่อยลบ', ig_not_saved: 'โพสต์นี้ไม่อยู่ในแอปแล้ว ให้ Claude ดึงมาใหม่', ig_bad_link: 'ลิงก์นี้ไม่ใช่โพสต์ Instagram', ig_not_found: 'ไม่พบโพสต์นี้ใน Instagram ของร้าน',
      x_not_set: 'ยังไม่ได้ตั้งค่า X', x_not_connected: 'ยังไม่ได้เชื่อมต่อ X กรุณาเชื่อมต่อใหม่', x_failed: 'X ไม่ตอบกลับ ลองอีกครั้ง', x_rejected: 'X ไม่รับโพสต์นี้', x_limit: 'ถึงขีดจำกัดการโพสต์ของ X แล้ว รอสักพักแล้วกดโพสต์ต่อ', x_credits: 'เครดิต X API หมด เติมแล้วกดโพสต์ต่อ',
      image_failed: 'โหลดรูปไม่สำเร็จ', image_large: 'มีรูปใหญ่เกิน 5 MB', video_api: 'วิดีโอโพสต์ได้เฉพาะผ่าน Claude ในเบราว์เซอร์ กรุณาเอาวิดีโอออก', busy: 'กำลังโพสต์เธรดนี้จากอีกหน้าต่าง รอสักครู่', exists: 'โพสต์นี้มีเธรดอยู่แล้ว', empty: 'กรุณาใส่แคปชั่นหรือรูป', bad_template: 'เช็กแฮชแท็กอีกครั้ง ต้องมี # และไม่มีเว้นวรรค', server: 'เกิดข้อผิดพลาด ลองอีกครั้ง',
    },
  },
}

export const postXResources = { en, th }
