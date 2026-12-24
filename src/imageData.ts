/** Shrinks a photo to a small WebP data URL that fits in a database row. */
export async function imageToDataUrl(file: File) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  let maxDimension = 720
  let quality = 0.76
  try {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Image processing is unavailable.')
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL('image/webp', quality)
      if (dataUrl.length <= 44_000) return dataUrl
      if (quality > 0.46) quality = Math.max(0.46, quality - 0.1)
      else {
        maxDimension = Math.max(96, Math.floor(maxDimension * 0.78))
        quality = 0.72
      }
    }
  } finally {
    bitmap.close()
  }
  throw new Error('This image cannot be compressed enough to save in the app database.')
}

/** A clear JPEG for posting, large enough for a QR code to scan. */
export async function imageToPostDataUrl(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1350 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.8, 0.65, 0.5]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality)
      if (dataUrl.length <= 1_200_000) return dataUrl
    }
  } finally {
    bitmap.close()
  }
  throw new Error('This image is too large.')
}
