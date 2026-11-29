import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, ClipboardPaste, Copy, ImagePlus, Pencil, Settings2, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BottomNavigation, ScreenHeader } from './ui/components'
import sweetieLogo from './assets/sweetie-logo.webp'

type TextAlignment = 'left' | 'center' | 'right'
type CaptionMode = 'normal' | 'multiple'
type CaptionType = 'custom' | 'price'
type FontSizeChoice = 'small' | 'medium' | 'large'
type AspectMode = 'original' | 'square'
type WatermarkOrientation = 'straight' | 'diagonal'
type TextColorChoice = 'black' | 'pink'
type CaptionPosition = { x: number; y: number } | null
type ImageStyleSettings = { alignment: TextAlignment; fontSizeChoice: FontSizeChoice; aspectMode: AspectMode; textColor: TextColorChoice; showLogo: boolean; showWatermark: boolean; watermarkOrientation: WatermarkOrientation }
type CaptionDrag = { imageId: string; mode: 'move'; offsetX: number; offsetY: number } | { imageId: string; mode: 'resize'; startX: number; startWidth: number }
type LocalImage = { id: string; file: File; url: string; caption?: string; captionType?: CaptionType; captionPosition?: CaptionPosition; captionWidth?: number } & Partial<ImageStyleSettings>
type SavedImageSettings = { caption: string; captionType: CaptionType; alignment: TextAlignment; fontSizeChoice: FontSizeChoice; aspectMode: AspectMode; showLogo: boolean; showWatermark: boolean; watermarkOrientation: WatermarkOrientation; textColor: TextColorChoice }
const IMAGE_SETTINGS_KEY = 'sweetie-image-composer-settings-v3'
const PREVIOUS_IMAGE_SETTINGS_KEYS = ['sweetie-image-composer-settings-v2', 'sweetie-image-composer-settings-v1'] as const
const DEFAULT_IMAGE_SETTINGS: SavedImageSettings = { caption: '', captionType: 'custom', alignment: 'center', fontSizeChoice: 'small', aspectMode: 'original', showLogo: false, showWatermark: false, watermarkOrientation: 'diagonal', textColor: 'pink' }
const DEFAULT_CAPTION_WIDTH = 0.92

function readImageSettings(): SavedImageSettings {
  try {
    const currentSettings = localStorage.getItem(IMAGE_SETTINGS_KEY)
    const previousSettings = PREVIOUS_IMAGE_SETTINGS_KEYS.map((key) => localStorage.getItem(key)).find((value) => value !== null) ?? null
    const isMigratingDefaults = currentSettings === null && previousSettings !== null
    const saved: unknown = JSON.parse(currentSettings ?? previousSettings ?? 'null')
    if (!saved || typeof saved !== 'object') return DEFAULT_IMAGE_SETTINGS
    const candidate = saved as Partial<SavedImageSettings>
    return {
      caption: typeof candidate.caption === 'string' && !['รูปจะอยู่บนอุปกรณ์นี้เท่านั้น และจะไม่บันทึกลง Google Sheets หรือ Excel', 'Photos stay on this device and are not saved to Google Sheets or Excel.'].includes(candidate.caption.trim()) ? candidate.caption : DEFAULT_IMAGE_SETTINGS.caption,
      captionType: candidate.captionType === 'price' ? 'price' : 'custom',
      alignment: candidate.alignment === 'left' || candidate.alignment === 'right' ? candidate.alignment : 'center',
      fontSizeChoice: isMigratingDefaults ? 'small' : candidate.fontSizeChoice === 'small' || candidate.fontSizeChoice === 'large' ? candidate.fontSizeChoice : 'medium',
      aspectMode: candidate.aspectMode === 'square' ? 'square' : 'original',
      showLogo: candidate.showLogo === true,
      showWatermark: candidate.showWatermark === true,
      watermarkOrientation: candidate.watermarkOrientation === 'straight' ? 'straight' : 'diagonal',
      textColor: isMigratingDefaults ? 'pink' : candidate.textColor === 'pink' ? 'pink' : 'black',
    }
  } catch {
    return DEFAULT_IMAGE_SETTINGS
  }
}
const MAX_OUTPUT_DIMENSION = 1800
const FONT_SCALE: Record<FontSizeChoice, number> = { small: 4, medium: 5.2, large: 6.6 }

function getOutputDimensions(naturalWidth: number, naturalHeight: number, aspectMode: AspectMode) {
  if (aspectMode === 'square') {
    const side = Math.max(1, Math.round(Math.min(MAX_OUTPUT_DIMENSION, naturalWidth, naturalHeight)))
    return { width: side, height: side }
  }
  const scale = Math.min(1, MAX_OUTPUT_DIMENSION / Math.max(naturalWidth, naturalHeight))
  return {
    width: Math.max(1, Math.round(naturalWidth * scale)),
    height: Math.max(1, Math.round(naturalHeight * scale)),
  }
}

function isIOSHomeScreenApp() {
  const ua = navigator.userAgent
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  return isIOS && isStandalone
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function drawRoundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2)
  context.beginPath()
  context.moveTo(x + r, y)
  context.lineTo(x + width - r, y)
  context.quadraticCurveTo(x + width, y, x + width, y + r)
  context.lineTo(x + width, y + height - r)
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height)
  context.lineTo(x + r, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - r)
  context.lineTo(x, y + r)
  context.quadraticCurveTo(x, y, x + r, y)
  context.closePath()
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].map(({ segment }) => segment)
    : Array.from(text)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line + word
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate
      continue
    }
    if (line.trim()) lines.push(line.trimEnd())
    line = ''
    if (context.measureText(word).width <= maxWidth) {
      line = word.trimStart()
      continue
    }
    const characters = typeof Intl.Segmenter === 'function'
      ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)].map(({ segment }) => segment)
      : Array.from(word)
    for (const character of characters) {
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line.trimEnd())
        line = ''
      }
      line += character
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines
}

function fitCaptionLines(context: CanvasRenderingContext2D, lines: string[], maxLines: number, maxWidth: number) {
  if (lines.length <= maxLines) return lines
  const visible = lines.slice(0, maxLines)
  let last = visible[visible.length - 1] ?? ''
  const graphemes = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(last)].map(({ segment }) => segment)
    : Array.from(last)
  while (graphemes.length && context.measureText(`${graphemes.join('')}…`).width > maxWidth) graphemes.pop()
  visible[visible.length - 1] = `${graphemes.join('')}…`
  return visible
}

async function createCaptionedImage(image: LocalImage, caption: string, alignment: TextAlignment, fontScale: number, aspectMode: AspectMode, textColor: TextColorChoice, showLogo: boolean, showWatermark: boolean, watermarkOrientation: WatermarkOrientation, captionPosition: CaptionPosition, captionWidth: number) {
  const source = new Image()
  source.src = image.url
  await source.decode()

  const { width, height } = getOutputDimensions(source.naturalWidth, source.naturalHeight, aspectMode)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is not available')
  if (aspectMode === 'square') {
    const cropSide = Math.min(source.naturalWidth, source.naturalHeight)
    const cropX = (source.naturalWidth - cropSide) / 2
    const cropY = (source.naturalHeight - cropSide) / 2
    context.drawImage(source, cropX, cropY, cropSide, cropSide, 0, 0, width, height)
  } else {
    context.drawImage(source, 0, 0, width, height)
  }

  const fontFamily = getComputedStyle(document.body).fontFamily || 'Arial, sans-serif'

  if (showWatermark) {
    const watermarkFont = Math.max(10, Math.round(width * 0.02))
    const watermarkText = 'sweetie.station'
    context.save()
    context.font = `500 ${watermarkFont}px ${fontFamily}`
    try {
      if (document.fonts?.load) await document.fonts.load(context.font, watermarkText)
    } catch {
      // Use the browser's fallback font if the selected font is unavailable.
    }
    context.translate(width / 2, height / 2)
    if (watermarkOrientation === 'diagonal') context.rotate(-Math.PI / 4)
    context.fillStyle = 'rgba(255, 255, 255, 0.76)'
    context.strokeStyle = 'rgba(0, 0, 0, 0.44)'
    context.lineWidth = Math.max(1, Math.round(watermarkFont * 0.08))
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const x of [-width * 0.3, 0, width * 0.3]) {
      context.strokeText(watermarkText, x, 0)
      context.fillText(watermarkText, x, 0)
    }
    context.restore()
  }

  if (caption.trim()) {
    const fontSize = Math.max(1, Math.min(width * fontScale / 100, height * 0.12, 96))
    const paddingX = Math.max(1, Math.round(fontSize * 0.32))
    const paddingY = Math.max(1, Math.round(fontSize * 0.16))
    const gap = Math.max(2, Math.round(fontSize * 0.04))
    const marginX = Math.max(1, Math.round(width * 0.04))
    const marginY = Math.max(1, Math.round(height * 0.04))
    const textBoxWidth = Math.min(width - marginX * 2, width * captionWidth)
    const maxTextWidth = Math.max(1, textBoxWidth - paddingX * 2)
    const lineHeight = Math.max(1, Math.round(fontSize * 1.25))
    context.font = `700 ${fontSize}px ${fontFamily}`
    try {
      if (document.fonts?.load) await document.fonts.load(context.font, caption)
    } catch {
      // Use the browser's fallback font if the selected font is unavailable.
    }
    context.textBaseline = 'middle'

    const wrappedLines = caption.split('\n').flatMap((paragraph) => paragraph.trim() ? wrapText(context, paragraph, maxTextWidth) : [' '])
    const boxHeight = lineHeight + paddingY * 2
    const maxLines = Math.max(1, Math.floor((height * 0.44 + gap) / (boxHeight + gap)))
    const lines = fitCaptionLines(context, wrappedLines, maxLines, maxTextWidth)
    const lineWidths = lines.map((line) => Math.min(maxTextWidth, context.measureText(line).width) + paddingX * 2)
    const blockWidth = textBoxWidth
    const blockHeight = lines.length * boxHeight + Math.max(0, lines.length - 1) * gap
    const desiredLeft = captionPosition ? captionPosition.x * width : (width - blockWidth) / 2
    const desiredTop = captionPosition ? captionPosition.y * height : height - marginY - blockHeight
    const blockLeft = clamp(desiredLeft, marginX, width - marginX - blockWidth)
    const blockTop = clamp(desiredTop, marginY, height - marginY - blockHeight)

    lines.forEach((line, index) => {
      const boxWidth = lineWidths[index]
      const x = alignment === 'left' ? blockLeft
        : alignment === 'right' ? blockLeft + blockWidth - boxWidth
          : blockLeft + (blockWidth - boxWidth) / 2
      const y = blockTop + index * (boxHeight + gap)
      context.fillStyle = '#ffffff'
      drawRoundedRect(context, x, y, boxWidth, boxHeight, Math.max(4, Math.round(fontSize * 0.14)))
      context.fill()
      context.fillStyle = textColor === 'pink' ? '#dd5f86' : '#111111'
      context.textAlign = alignment
      const textX = alignment === 'left' ? x + paddingX : alignment === 'right' ? x + boxWidth - paddingX : x + boxWidth / 2
      context.fillText(line, textX, y + boxHeight / 2, maxTextWidth)
    })
  }

  if (showLogo) {
    const logo = new Image()
    logo.src = sweetieLogo
    await logo.decode()
    const logoWidth = Math.min(width * 0.09, 120)
    const logoHeight = logoWidth * (logo.naturalHeight / logo.naturalWidth)
    const inset = Math.max(8, Math.round(width * 0.045))
    context.drawImage(logo, width - inset - logoWidth, inset, logoWidth, logoHeight)
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not export image')), 'image/jpeg', 0.92)
  })
}

export default function ImagePage() {
  const { t } = useTranslation()
  const isIOSHomeScreen = isIOSHomeScreenApp()
  const [images, setImages] = useState<LocalImage[]>([])
  const [imageDimensions, setImageDimensionsMap] = useState<Record<string, { width: number; height: number }>>({})
  const [initialSettings] = useState<SavedImageSettings>(readImageSettings)
  const [caption, setCaption] = useState(initialSettings.caption)
  const [captionType, setCaptionType] = useState<CaptionType>(initialSettings.captionType)
  const [captionMode, setCaptionMode] = useState<CaptionMode>('normal')
  const [saveCooldown, setSaveCooldown] = useState(false)
  const saveCooldownStartTimer = useRef<number | null>(null)
  const saveCooldownEndTimer = useRef<number | null>(null)
  const [alignment, setAlignment] = useState<TextAlignment>(initialSettings.alignment)
  const [fontSizeChoice, setFontSizeChoice] = useState<FontSizeChoice>(initialSettings.fontSizeChoice)
  const [aspectMode, setAspectMode] = useState<AspectMode>(initialSettings.aspectMode)
  const [showLogo, setShowLogo] = useState(initialSettings.showLogo)
  const [showWatermark, setShowWatermark] = useState(initialSettings.showWatermark)
  const [watermarkOrientation, setWatermarkOrientation] = useState<WatermarkOrientation>(initialSettings.watermarkOrientation)
  const [editingPositionImageId, setEditingPositionImageId] = useState<string | null>(null)
  const [textColor, setTextColor] = useState<TextColorChoice>(initialSettings.textColor)
  const fontScale = FONT_SCALE[fontSizeChoice]
  const [status, setStatus] = useState('')
  const [composedPreviewUrls, setComposedPreviewUrls] = useState<Record<string, string>>({})
  const [composedPreviewKey, setComposedPreviewKey] = useState('')
  const previewImageUrls = useRef(new Map<string, string>())
  const previewFrames = useRef(new Map<string, HTMLDivElement>())
  const captionDrag = useRef<CaptionDrag | null>(null)
  const urls = useRef(new Set<string>())
  const previewRenderKey = JSON.stringify([
    captionMode, caption, captionType, alignment, fontScale, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation,
    images.map(({ id, caption: imageCaption, captionType: imageCaptionType, captionPosition, captionWidth, alignment: imageAlignment, fontSizeChoice: imageFontSize, aspectMode: imageAspectMode, textColor: imageTextColor, showLogo: imageShowLogo, showWatermark: imageShowWatermark, watermarkOrientation: imageWatermarkOrientation }) => [id, imageCaption ?? '', imageCaptionType ?? 'custom', captionPosition, captionWidth, imageAlignment, imageFontSize, imageAspectMode, imageTextColor, imageShowLogo, imageShowWatermark, imageWatermarkOrientation]),
  ])
  const previewIsCurrent = composedPreviewKey === previewRenderKey

  useEffect(() => () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    previewImageUrls.current.forEach((url) => URL.revokeObjectURL(url))
    previewImageUrls.current.clear()
    if (saveCooldownStartTimer.current !== null) window.clearTimeout(saveCooldownStartTimer.current)
    if (saveCooldownEndTimer.current !== null) window.clearTimeout(saveCooldownEndTimer.current)
  }, [])

  useEffect(() => {
    if (!editingPositionImageId) return
    const handleOutsidePointerDown = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('.image-tool-caption-preview') || target.closest('.image-tool-edit-position')) return
      captionDrag.current = null
      setEditingPositionImageId(null)
    }
    document.addEventListener('pointerdown', handleOutsidePointerDown)
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown)
  }, [editingPositionImageId])

  useEffect(() => {
    try {
      localStorage.setItem(IMAGE_SETTINGS_KEY, JSON.stringify({ caption, captionType, alignment, fontSizeChoice, aspectMode, showLogo, showWatermark, watermarkOrientation, textColor } satisfies SavedImageSettings))
    } catch {
      // Keep using in-memory settings when browser storage is unavailable.
    }
  }, [caption, captionType, alignment, fontSizeChoice, aspectMode, showLogo, showWatermark, watermarkOrientation, textColor])

  useEffect(() => {
    let cancelled = false

    if (images.length === 0) {
      previewImageUrls.current.forEach((url) => URL.revokeObjectURL(url))
      previewImageUrls.current.clear()
      return
    }
    if (editingPositionImageId) return

    void Promise.all(images.map(async (image) => {
      try {
        const imageCaptionValue = captionMode === 'multiple' ? image.caption ?? '' : caption
        const imageCaptionType = captionMode === 'multiple' ? image.captionType ?? captionType : captionType
        const imageCaption = imageCaptionType === 'price' && imageCaptionValue.trim()
          ? t('image.priceCaptionFormat', { number: imageCaptionValue.trim() })
          : imageCaptionValue
        const imageAlignment = captionMode === 'multiple' ? image.alignment ?? alignment : alignment
        const imageFontScale = FONT_SCALE[captionMode === 'multiple' ? image.fontSizeChoice ?? fontSizeChoice : fontSizeChoice]
        const imageAspectMode = captionMode === 'multiple' ? image.aspectMode ?? aspectMode : aspectMode
        const imageTextColor = captionMode === 'multiple' ? image.textColor ?? textColor : textColor
        const imageShowLogo = captionMode === 'multiple' ? image.showLogo ?? showLogo : showLogo
        const imageShowWatermark = captionMode === 'multiple' ? image.showWatermark ?? showWatermark : showWatermark
        const imageWatermarkOrientation = captionMode === 'multiple' ? image.watermarkOrientation ?? watermarkOrientation : watermarkOrientation
        const blob = await createCaptionedImage(image, imageCaption, imageAlignment, imageFontScale, imageAspectMode, imageTextColor, imageShowLogo, imageShowWatermark, imageWatermarkOrientation, image.captionPosition ?? null, image.captionWidth ?? DEFAULT_CAPTION_WIDTH)
        return [image.id, URL.createObjectURL(blob)] as const
      } catch {
        return null
      }
    })).then((results) => {
      if (cancelled) {
        results.forEach((result) => { if (result) URL.revokeObjectURL(result[1]) })
        return
      }

      previewImageUrls.current.forEach((url) => URL.revokeObjectURL(url))
      previewImageUrls.current.clear()
      results.forEach((result) => { if (result) previewImageUrls.current.set(result[0], result[1]) })
      setComposedPreviewUrls(Object.fromEntries(previewImageUrls.current))
      setComposedPreviewKey(previewRenderKey)
      if (results.some((result) => result === null)) setStatus(t('image.exportError'))
    })

    return () => { cancelled = true }
  }, [images, caption, captionType, captionMode, alignment, fontScale, fontSizeChoice, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation, editingPositionImageId, previewRenderKey, t])

  const clearComposedPreviews = () => {
    previewImageUrls.current.forEach((url) => URL.revokeObjectURL(url))
    previewImageUrls.current.clear()
    setComposedPreviewUrls({})
    setComposedPreviewKey('')
  }

  const addImages = (files: FileList | null) => {
    if (!files) return
    const additions = Array.from(files).filter((file) => file.type.startsWith('image/')).map((file) => {
      const url = URL.createObjectURL(file)
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url,
        ...(captionMode === 'multiple' ? { caption: '', captionType, alignment, fontSizeChoice, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation } : {}),
        captionPosition: null,
        captionWidth: DEFAULT_CAPTION_WIDTH,
      }
    })
    if (!additions.length) return

    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    clearComposedPreviews()
    additions.forEach(({ url }) => urls.current.add(url))
    setImages(additions)
    setImageDimensionsMap({})
    setEditingPositionImageId(null)
    captionDrag.current = null
    setStatus('')
  }

  const switchCaptionMode = (mode: CaptionMode) => {
    setCaptionMode(mode)
    if (mode === 'multiple') {
      setImages((current) => current.map((image) => ({
        ...image,
        caption: image.caption ?? caption,
        captionType: image.captionType ?? captionType,
        alignment: image.alignment ?? alignment,
        fontSizeChoice: image.fontSizeChoice ?? fontSizeChoice,
        aspectMode: image.aspectMode ?? aspectMode,
        textColor: image.textColor ?? textColor,
        showLogo: image.showLogo ?? showLogo,
        showWatermark: image.showWatermark ?? showWatermark,
        watermarkOrientation: image.watermarkOrientation ?? watermarkOrientation,
      })))
    }
  }

  const setImageCaption = (id: string, text: string, type?: CaptionType) => {
    setImages((current) => current.map((image) => image.id === id ? { ...image, caption: text, ...(type ? { captionType: type } : {}) } : image))
  }

  const setImageStyle = (id: string, patch: Partial<ImageStyleSettings>) => {
    setImages((current) => current.map((image) => image.id === id ? { ...image, ...patch } : image))
  }

  const copyImageCaption = async (text: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard write is unavailable')
      await navigator.clipboard.writeText(text)
      setStatus(t('image.copiedToClipboard'))
    } catch {
      setStatus(t('image.clipboardUnavailable'))
    }
  }

  const pasteCaption = async (currentType: CaptionType, apply: (text: string) => void) => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard read is unavailable')
      const text = await navigator.clipboard.readText()
      if (text === '') return
      apply(currentType === 'price' ? text.replace(/\D/g, '') : text)
      setStatus('')
    } catch {
      setStatus(t('image.clipboardUnavailable'))
    }
  }

  const startSaveCooldown = () => {
    if (saveCooldownStartTimer.current !== null) window.clearTimeout(saveCooldownStartTimer.current)
    if (saveCooldownEndTimer.current !== null) window.clearTimeout(saveCooldownEndTimer.current)
    // Let iOS present its native Save Image menu first, then briefly block accidental page movement.
    saveCooldownStartTimer.current = window.setTimeout(() => {
      setSaveCooldown(true)
      saveCooldownEndTimer.current = window.setTimeout(() => {
        setSaveCooldown(false)
        saveCooldownEndTimer.current = null
      }, 700)
      saveCooldownStartTimer.current = null
    }, 100)
  }

  const changeNormalCaptionType = (type: CaptionType) => {
    setCaptionType(type)
    if (type === 'price') setCaption((current) => current.replace(/\D/g, ''))
  }

  const changeImageCaptionType = (id: string, text: string, type: CaptionType) => {
    setImageCaption(id, type === 'price' ? text.replace(/\D/g, '') : text, type)
  }

  const renderCaptionTypePicker = (value: CaptionType, onChange: (type: CaptionType) => void) => (
    <label className="image-tool-caption-type">
      <span>{t('image.captionType')}</span>
      <select className="select select-bordered" value={value} onChange={(event) => onChange(event.target.value as CaptionType)}>
        <option value="custom">{t('image.captionCustom')}</option>
        <option value="price">{t('image.captionPrice')}</option>
      </select>
    </label>
  )

  const clearImages = () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    clearComposedPreviews()
    setImages([])
    setImageDimensionsMap({})
    setCaption('')
    setCaptionType('custom')
    setEditingPositionImageId(null)
    captionDrag.current = null
    setStatus('')
  }

  const setImageDimensions = (id: string, width: number, height: number) => {
    setImageDimensionsMap((current) => current[id]?.width === width && current[id]?.height === height
      ? current
      : { ...current, [id]: { width, height } })
  }

  const beginCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>, imageId: string) => {
    if (editingPositionImageId !== imageId) return
    const frame = previewFrames.current.get(imageId)
    if (!frame) return
    event.preventDefault()
    const frameRect = frame.getBoundingClientRect()
    const captionRect = event.currentTarget.getBoundingClientRect()
    captionDrag.current = { imageId, mode: 'move', offsetX: event.clientX - captionRect.left, offsetY: event.clientY - captionRect.top }
    event.currentTarget.setPointerCapture(event.pointerId)
    const currentPosition = images.find((image) => image.id === imageId)?.captionPosition ?? { x: (frameRect.width - captionRect.width) / (2 * frameRect.width), y: (frameRect.height * 0.96 - captionRect.height) / frameRect.height }
    setImages((current) => current.map((image) => image.id === imageId ? { ...image, captionPosition: currentPosition } : image))
  }

  const moveCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>, imageId: string) => {
    const drag = captionDrag.current
    if (drag?.imageId !== imageId) return
    const frame = previewFrames.current.get(imageId)
    if (!frame) return
    const frameRect = frame.getBoundingClientRect()
    if (drag.mode === 'resize') {
      const startWidthPx = drag.startWidth * frameRect.width
      const newWidth = clamp((startWidthPx + event.clientX - drag.startX) / frameRect.width, 0.28, 0.92)
      setImages((current) => current.map((image) => image.id === imageId ? { ...image, captionWidth: newWidth } : image))
      return
    }
    const captionRect = event.currentTarget.getBoundingClientRect()
    const marginX = frameRect.width * 0.04
    const marginY = frameRect.height * 0.04
    const left = clamp(event.clientX - frameRect.left - drag.offsetX, marginX, frameRect.width - marginX - captionRect.width)
    const top = clamp(event.clientY - frameRect.top - drag.offsetY, marginY, frameRect.height - marginY - captionRect.height)
    const position = { x: left / frameRect.width, y: top / frameRect.height }
    setImages((current) => current.map((image) => image.id === imageId ? { ...image, captionPosition: position } : image))
  }

  const beginCaptionResize = (event: ReactPointerEvent<HTMLButtonElement>, imageId: string, width: number) => {
    event.preventDefault()
    event.stopPropagation()
    captionDrag.current = { imageId, mode: 'resize', startX: event.clientX, startWidth: width }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const endCaptionDrag = (event: ReactPointerEvent<HTMLDivElement>, imageId: string) => {
    if (captionDrag.current?.imageId !== imageId) return
    captionDrag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  const removeImage = (id: string) => {
    const image = images.find((entry) => entry.id === id)
    if (image) {
      URL.revokeObjectURL(image.url)
      urls.current.delete(image.url)
    }
    setImages((current) => current.filter((entry) => entry.id !== id))
    setImageDimensionsMap((current) => { const next = { ...current }; delete next[id]; return next })
  }

  const alignments: { value: TextAlignment; label: string; Icon: typeof AlignLeft }[] = [
    { value: 'left', label: t('image.alignLeft'), Icon: AlignLeft },
    { value: 'center', label: t('image.alignCenter'), Icon: AlignCenter },
    { value: 'right', label: t('image.alignRight'), Icon: AlignRight },
  ]

  return (
    <section className="app-screen image-tool-screen" aria-label={t('image.title')}>
      <ScreenHeader subtitle={t('image.title')} />
      <div className="screen-surface">
        <div className="surface-scroll image-tool-scroll">
          <div className="image-tool-content">
            <div className="image-tool-intro">
              <h2 className="sheet-context-heading">{t('image.heading')}</h2>
              <p>{t('image.description')}</p>
            </div>

            <div className="image-tool-composer-panel">
              <fieldset className="image-tool-alignment image-tool-mode-picker">
              <legend>{t('image.mode')}</legend>
              <div className="image-tool-alignment-options image-tool-format-options">
                {(['normal', 'multiple'] as const).map((mode) => (
                  <button key={mode} type="button" className={`image-tool-align-button${captionMode === mode ? ' active' : ''}`} aria-pressed={captionMode === mode} onClick={() => switchCaptionMode(mode)}>
                    {t(`image.mode${mode[0].toUpperCase()}${mode.slice(1)}`)}
                  </button>
                ))}
              </div>
            </fieldset>

            {captionMode === 'normal' ? <div className="image-tool-normal-caption">
              {renderCaptionTypePicker(captionType, changeNormalCaptionType)}
              <label className="field image-tool-text-field">
                <span>{t('image.textLabel')}</span>
                {captionType === 'price' ? (
                  <input className="input input-bordered" type="text" inputMode="numeric" pattern="[0-9]*" value={caption} onChange={(event) => setCaption(event.target.value.replace(/\D/g, ''))} placeholder={t('image.pricePlaceholder')} />
                ) : <textarea className="textarea textarea-bordered" rows={3} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder={t('image.textPlaceholder')} />}
              </label>
              <div className="image-tool-caption-actions">
                <button type="button" className="image-tool-caption-action" onClick={() => void copyImageCaption(caption)}>
                  <Copy size={16} />{t('image.copyText')}
                </button>
                <button type="button" className="image-tool-caption-action" onClick={() => void pasteCaption(captionType, setCaption)}>
                  <ClipboardPaste size={16} />{t('image.pasteText')}
                </button>
                <button type="button" className="image-tool-caption-action image-tool-reset-action" onClick={clearImages} disabled={images.length === 0 && caption.trim() === ''}>
                  <Trash2 size={16} />{t('image.clearImages')}
                </button>
              </div>
            </div> : <p className="image-tool-multiple-hint">{t('image.multipleModeHint')}</p>}

            <div className="image-tool-upload-actions">
              <label className="image-tool-upload">
                <input type="file" accept="image/*" multiple onChange={(event) => { addImages(event.currentTarget.files); event.currentTarget.value = '' }} />
                <ImagePlus size={21} />
                <span><strong>{t('image.upload')}</strong><small>{t('image.uploadHint')}</small></span>
              </label>
              {captionMode === 'multiple' && <button type="button" className="image-tool-clear" onClick={clearImages} disabled={images.length === 0 && caption.trim() === ''}><Trash2 size={17} />{t('image.clearImages')}</button>}
            </div>

            {captionMode === 'normal' && <details className="image-tool-settings">
              <summary>
                <span><Settings2 size={18} />{t('image.settings')}</span>
                <ChevronDown size={18} className="image-tool-settings-chevron" />
              </summary>
              <div className="image-tool-settings-content">
                <fieldset className="image-tool-alignment">
                  <legend>{t('image.alignment')}</legend>
                  <div className="image-tool-alignment-options">
                    {alignments.map(({ value, label, Icon }) => (
                      <button key={value} type="button" className={`image-tool-align-button${alignment === value ? ' active' : ''}`} aria-pressed={alignment === value} onClick={() => setAlignment(value)}>
                        <Icon size={18} />{label}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="image-tool-alignment image-tool-font-size">
                  <legend>{t('image.fontSize')}</legend>
                  <div className="image-tool-alignment-options">
                    {(['small', 'medium', 'large'] as const).map((size) => (
                      <button key={size} type="button" className={`image-tool-align-button${fontSizeChoice === size ? ' active' : ''}`} aria-pressed={fontSizeChoice === size} onClick={() => setFontSizeChoice(size)}>
                        <span className="image-tool-size-preview" style={{ fontSize: `${Math.round(FONT_SCALE[size] * 2.5)}px` }}>A</span>{t(`image.font${size[0].toUpperCase()}${size.slice(1)}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="image-tool-alignment">
                  <legend>{t('image.format')}</legend>
                  <div className="image-tool-alignment-options image-tool-format-options">
                    {(['original', 'square'] as const).map((format) => (
                      <button key={format} type="button" className={`image-tool-align-button${aspectMode === format ? ' active' : ''}`} aria-pressed={aspectMode === format} onClick={() => setAspectMode(format)}>
                        {t(`image.format${format[0].toUpperCase()}${format.slice(1)}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="image-tool-alignment">
                  <legend>{t('image.textColor')}</legend>
                  <div className="image-tool-alignment-options image-tool-format-options">
                    {(['black', 'pink'] as const).map((color) => (
                      <button key={color} type="button" className={`image-tool-align-button${textColor === color ? ' active' : ''}`} aria-pressed={textColor === color} onClick={() => setTextColor(color)}>
                        <span className={`image-tool-color-swatch ${color}`} aria-hidden="true" />{t(`image.color${color[0].toUpperCase()}${color.slice(1)}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <label className="image-tool-checkbox">
                  <input className="checkbox checkbox-primary" type="checkbox" checked={showLogo} onChange={(event) => setShowLogo(event.target.checked)} />
                  <span>{t('image.showLogo')}</span>
                </label>
                <label className="image-tool-checkbox">
                  <input className="checkbox checkbox-primary" type="checkbox" checked={showWatermark} onChange={(event) => setShowWatermark(event.target.checked)} />
                  <span>{t('image.showWatermark')}</span>
                </label>
                {showWatermark && <fieldset className="image-tool-alignment">
                  <legend>{t('image.watermarkOrientation')}</legend>
                  <div className="image-tool-alignment-options image-tool-format-options">
                    {(['straight', 'diagonal'] as const).map((orientation) => (
                      <button key={orientation} type="button" className={`image-tool-align-button${watermarkOrientation === orientation ? ' active' : ''}`} aria-pressed={watermarkOrientation === orientation} onClick={() => setWatermarkOrientation(orientation)}>
                        {t(`image.watermark${orientation[0].toUpperCase()}${orientation.slice(1)}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>}
              </div>
            </details>}


              {status && <p className="image-tool-status" role="status">{status}</p>}
            </div>
            {images.length > 0 && (
              <section className="image-tool-previews" aria-label={t('image.previews')}>
                {images.map((image, index) => {
                  const imageAlignment = captionMode === 'multiple' ? image.alignment ?? alignment : alignment
                  const imageFontSizeChoice = captionMode === 'multiple' ? image.fontSizeChoice ?? fontSizeChoice : fontSizeChoice
                  const imageFontScale = FONT_SCALE[imageFontSizeChoice]
                  const imageAspectMode = captionMode === 'multiple' ? image.aspectMode ?? aspectMode : aspectMode
                  const imageTextColor = captionMode === 'multiple' ? image.textColor ?? textColor : textColor
                  const imageShowLogo = captionMode === 'multiple' ? image.showLogo ?? showLogo : showLogo
                  const imageShowWatermark = captionMode === 'multiple' ? image.showWatermark ?? showWatermark : showWatermark
                  const imageWatermarkOrientation = captionMode === 'multiple' ? image.watermarkOrientation ?? watermarkOrientation : watermarkOrientation
                  const output = getOutputDimensions(imageDimensions[image.id]?.width ?? 1, imageDimensions[image.id]?.height ?? 1, imageAspectMode)
                  const ratio = output.width / output.height
                  const previewFontScale = Math.min(imageFontScale, 12 * ratio, 9600 / output.width)
                  const previewWidth = Math.min(output.width, 560 * ratio, 1800)
                  const isEditingPosition = editingPositionImageId === image.id
                  const imageCaptionWidth = image.captionWidth ?? DEFAULT_CAPTION_WIDTH
                  const imageCaptionValue = captionMode === 'multiple' ? image.caption ?? '' : caption
                  const imageCaptionType = captionMode === 'multiple' ? image.captionType ?? captionType : captionType
                  const imageCaption = imageCaptionType === 'price' && imageCaptionValue.trim()
                    ? t('image.priceCaptionFormat', { number: imageCaptionValue.trim() })
                    : imageCaptionValue
                  const imageCaptionPosition = image.captionPosition ?? null
                  const composedPreviewUrl = previewIsCurrent ? composedPreviewUrls[image.id] : undefined
                  return (
                    <article className="image-tool-card" key={image.id}>
                      <div
                        className={`image-tool-preview${imageAspectMode === 'square' ? ' square' : ''}`}
                        ref={(node) => { if (node) previewFrames.current.set(image.id, node); else previewFrames.current.delete(image.id) }}
                        style={{ width: `min(100%, ${previewWidth}px)`, aspectRatio: `${output.width} / ${output.height}` }}
                      >
                        {composedPreviewUrl && !isEditingPosition ? (
                          <img className="image-tool-composed-preview" src={composedPreviewUrl} alt={t('image.previewAlt', { name: image.file.name })} draggable={false} onContextMenu={startSaveCooldown} onLoad={(event) => setImageDimensions(image.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                        ) : <>
                          <img className={`image-tool-preview-source${isIOSHomeScreen ? ' no-long-press' : ''}`} src={image.url} alt={t('image.previewAlt', { name: image.file.name })} draggable={false} onContextMenu={(event) => { if (isIOSHomeScreen || isEditingPosition || !composedPreviewUrl) event.preventDefault() }} onLoad={(event) => setImageDimensions(image.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                          {imageShowLogo && <img className="image-tool-preview-logo" src={sweetieLogo} alt={t('image.logoAlt')} style={{ width: `${Math.min(9, 120 / output.width * 100)}%`, top: `${4.5 * ratio}%` }} />}
                          {imageShowWatermark && <div className={`image-tool-watermark-pattern ${imageWatermarkOrientation}`} aria-hidden="true">{[20, 50, 80].map((left) => <span key={left} style={{ left: `${left}%`, top: '50%', fontSize: `${Math.min(2, 3600 / output.width)}cqw` }}>sweetie.station</span>)}</div>}
                          {imageCaption.trim() && <div
                            className={`image-tool-caption-preview align-${imageAlignment}${isEditingPosition ? ' editing' : ''}`}
                            style={{
                              left: imageCaptionPosition ? `${imageCaptionPosition.x * 100}%` : '50%',
                              top: imageCaptionPosition ? `${imageCaptionPosition.y * 100}%` : '96%',
                              transform: imageCaptionPosition ? 'none' : 'translate(-50%, -100%)',
                              width: `${imageCaptionWidth * 100}%`,
                              fontSize: `${previewFontScale}cqw`,
                              pointerEvents: 'auto',
                            }}
                            onClick={() => { if (!isEditingPosition) setEditingPositionImageId(image.id) }}
                            onPointerDown={(event) => beginCaptionDrag(event, image.id)}
                            onPointerMove={(event) => moveCaptionDrag(event, image.id)}
                            onPointerUp={(event) => endCaptionDrag(event, image.id)}
                            onPointerCancel={(event) => endCaptionDrag(event, image.id)}
                          >
                            <span className={imageTextColor}>{imageCaption}</span>
                            {isEditingPosition && <button
                              type="button"
                              className="image-tool-resize-handle"
                              aria-label={t('image.resizeCaption')}
                              title={t('image.resizeCaption')}
                              onPointerDown={(event) => beginCaptionResize(event, image.id, imageCaptionWidth)}
                            ><span aria-hidden="true" /></button>}
                          </div>}
                        </>}
                        {!previewIsCurrent && !isEditingPosition && <div className="image-tool-preview-pending" role="status" aria-live="polite" onContextMenu={(event) => event.preventDefault()}>{t('image.preparingPreview')}</div>}
                      </div>
                      {composedPreviewUrl && !isEditingPosition && <p className="image-tool-save-hint">{t('image.longPressSaveHint')}</p>}
                      {isEditingPosition && <p className="image-tool-drag-hint">{t('image.dragHint')}</p>}
                      <div className="image-tool-card-footer">
                        <span className="image-tool-file-name" title={image.file.name}>{image.file.name}</span>
                        <button type="button" className="image-tool-card-action image-tool-delete" onClick={() => removeImage(image.id)} aria-label={t('image.remove', { name: image.file.name })}><Trash2 size={17} /></button>
                        <button type="button" className={`image-tool-card-action image-tool-edit-position${isEditingPosition ? ' active' : ''}`} onClick={() => setEditingPositionImageId((current) => current === image.id ? null : image.id)} aria-pressed={isEditingPosition} aria-label={t(isEditingPosition ? 'image.finishPosition' : 'image.editPosition')} disabled={!imageCaption.trim()}><Pencil size={17} /></button>
                      </div>
                      {captionMode === 'multiple' && <div className="image-tool-caption-card">
                        {renderCaptionTypePicker(imageCaptionType, (type) => changeImageCaptionType(image.id, imageCaptionValue, type))}
                        <label className="field image-tool-text-field">
                          <span>{t('image.captionForImage', { number: index + 1 })}</span>
                          {imageCaptionType === 'price' ? (
                            <input className="input input-bordered" type="text" inputMode="numeric" pattern="[0-9]*" value={imageCaptionValue} onChange={(event) => setImageCaption(image.id, event.target.value.replace(/\D/g, ''))} placeholder={t('image.pricePlaceholder')} />
                          ) : <textarea className="textarea textarea-bordered" rows={3} value={imageCaptionValue} onChange={(event) => setImageCaption(image.id, event.target.value)} placeholder={t('image.textPlaceholder')} />}
                        </label>
                        <div className="image-tool-caption-actions">
                          <button type="button" className="image-tool-caption-action" onClick={() => void copyImageCaption(imageCaptionValue)}>
                            <Copy size={16} />{t('image.copyText')}
                          </button>
                          <button type="button" className="image-tool-caption-action" onClick={() => void pasteCaption(imageCaptionType, (text) => setImageCaption(image.id, text))}>
                            <ClipboardPaste size={16} />{t('image.pasteText')}
                          </button>
                        </div>
                      </div>}
                      {captionMode === 'multiple' && <details className="image-tool-settings image-tool-item-settings">
                        <summary>
                          <span><Settings2 size={18} />{t('image.settingsForImage', { number: index + 1 })}</span>
                          <ChevronDown size={18} className="image-tool-settings-chevron" />
                        </summary>
                        <div className="image-tool-settings-content">
                          <fieldset className="image-tool-alignment">
                            <legend>{t('image.alignment')}</legend>
                            <div className="image-tool-alignment-options">
                              {alignments.map(({ value, label, Icon }) => (
                                <button key={value} type="button" className={`image-tool-align-button${imageAlignment === value ? ' active' : ''}`} aria-pressed={imageAlignment === value} onClick={() => setImageStyle(image.id, { alignment: value })}>
                                  <Icon size={18} />{label}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                          <fieldset className="image-tool-alignment image-tool-font-size">
                            <legend>{t('image.fontSize')}</legend>
                            <div className="image-tool-alignment-options">
                              {(['small', 'medium', 'large'] as const).map((size) => (
                                <button key={size} type="button" className={`image-tool-align-button${imageFontSizeChoice === size ? ' active' : ''}`} aria-pressed={imageFontSizeChoice === size} onClick={() => setImageStyle(image.id, { fontSizeChoice: size })}>
                                  <span className="image-tool-size-preview" style={{ fontSize: `${Math.round(FONT_SCALE[size] * 2.5)}px` }}>A</span>{t(`image.font${size[0].toUpperCase()}${size.slice(1)}`)}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                          <fieldset className="image-tool-alignment">
                            <legend>{t('image.format')}</legend>
                            <div className="image-tool-alignment-options image-tool-format-options">
                              {(['original', 'square'] as const).map((format) => (
                                <button key={format} type="button" className={`image-tool-align-button${imageAspectMode === format ? ' active' : ''}`} aria-pressed={imageAspectMode === format} onClick={() => setImageStyle(image.id, { aspectMode: format })}>
                                  {t(`image.format${format[0].toUpperCase()}${format.slice(1)}`)}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                          <fieldset className="image-tool-alignment">
                            <legend>{t('image.textColor')}</legend>
                            <div className="image-tool-alignment-options image-tool-format-options">
                              {(['black', 'pink'] as const).map((color) => (
                                <button key={color} type="button" className={`image-tool-align-button${imageTextColor === color ? ' active' : ''}`} aria-pressed={imageTextColor === color} onClick={() => setImageStyle(image.id, { textColor: color })}>
                                  <span className={`image-tool-color-swatch ${color}`} aria-hidden="true" />{t(`image.color${color[0].toUpperCase()}${color.slice(1)}`)}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                          <label className="image-tool-checkbox">
                            <input className="checkbox checkbox-primary" type="checkbox" checked={imageShowLogo} onChange={(event) => setImageStyle(image.id, { showLogo: event.target.checked })} />
                            <span>{t('image.showLogo')}</span>
                          </label>
                          <label className="image-tool-checkbox">
                            <input className="checkbox checkbox-primary" type="checkbox" checked={imageShowWatermark} onChange={(event) => setImageStyle(image.id, { showWatermark: event.target.checked })} />
                            <span>{t('image.showWatermark')}</span>
                          </label>
                          {imageShowWatermark && <fieldset className="image-tool-alignment">
                            <legend>{t('image.watermarkOrientation')}</legend>
                            <div className="image-tool-alignment-options image-tool-format-options">
                              {(['straight', 'diagonal'] as const).map((orientation) => (
                                <button key={orientation} type="button" className={`image-tool-align-button${imageWatermarkOrientation === orientation ? ' active' : ''}`} aria-pressed={imageWatermarkOrientation === orientation} onClick={() => setImageStyle(image.id, { watermarkOrientation: orientation })}>
                                  {t(`image.watermark${orientation[0].toUpperCase()}${orientation.slice(1)}`)}
                                </button>
                              ))}
                            </div>
                          </fieldset>}
                        </div>
                      </details>}
                    </article>
                  )
                })}
              </section>
            )}
          </div>
        </div>
      </div>
      {saveCooldown && <div className="image-tool-save-cooldown" aria-hidden="true" />}
      <BottomNavigation />
    </section>
  )
}
