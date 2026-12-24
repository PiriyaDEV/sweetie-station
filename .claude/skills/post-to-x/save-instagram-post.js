// Runs in an open Instagram post page. Sends that post's caption, photos and videos to `x:queue receive` on this computer.
const sendTo = 'PASTE_THE_SEND_TO_ADDRESS_HERE'
const code = location.pathname.match(/\/(?:p|reels?|tv)\/([\w-]+)/)?.[1]
let post = null
const visit = (value) => {
  if (post || !value || typeof value !== 'object') return
  if (value.code === code && value.image_versions2 && value.user) { post = value; return }
  Object.values(value).forEach(visit)
}
for (const script of document.querySelectorAll('script[type="application/json"]')) {
  if (code && script.textContent.includes(code)) try { visit(JSON.parse(script.textContent)) } catch { /* not this one */ }
}
let result = { error: 'post not found in this page' }
if (post) {
  const items = post.carousel_media ?? [post]
  const download = async (url) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`photo or video: ${response.status}`)
    return response.blob()
  }
  const base64 = (blob) => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob) })
  const images = (await Promise.all(items.map(async (item) => {
    const picture = await download(item.image_versions2.candidates.reduce((best, next) => next.width > best.width ? next : best).url)
    if (item.media_type === 1) return { id: String(item.pk), type: picture.type, data: await base64(picture) }
    // The best quality that still fits the browser tool's 10 MB upload limit; a video without one is skipped.
    for (const version of (item.video_versions ?? []).toSorted((a, b) => b.width - a.width)) {
      const video = await download(version.url)
      if (video.size < 9_500_000) return { id: String(item.pk), type: 'video/mp4', data: await base64(video), cover: await base64(picture) }
    }
    return null
  }))).filter(Boolean)
  const videos = images.filter((image) => image.cover).length
  const saved = { id: String(post.pk), code, owner: post.user.username, caption: post.caption?.text ?? '', takenAt: post.taken_at, skipped: items.length - images.length, images }
  // A form, because the page then simply opens the local address with the post in it.
  const form = Object.assign(document.createElement('form'), { method: 'POST', enctype: 'multipart/form-data', action: sendTo })
  form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: 'post', value: JSON.stringify(saved) }))
  document.body.append(form)
  setTimeout(() => form.submit(), 300)
  result = { owner: saved.owner, photos: images.length - videos, videos, skippedVideos: saved.skipped, captionLength: saved.caption.length }
}
// oxlint-disable-next-line no-unused-expressions -- the last value is what javascript_tool returns
result
