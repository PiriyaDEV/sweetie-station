import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ClipboardPaste, Copy, Download, ImagePlus, Move, Settings2, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BottomNavigation, ScreenHeader } from './ui/components'
import { ImageSettingsDialog } from './ui/ImageSettingsDialog'
import { useNavigate } from 'react-router'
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
/** `url` is a downscaled working copy of `file`; `width`/`height` are its pixel size. */
type LocalImage = { id: string; file: File; url: string; width: number; height: number; caption?: string; captionType?: CaptionType; captionPosition?: CaptionPosition; captionWidth?: number } & Partial<ImageStyleSettings>
type SavedImageSettings = { caption: string; captionType: CaptionType; alignment: TextAlignment; fontSizeChoice: FontSizeChoice; aspectMode: AspectMode; showLogo: boolean; showWatermark: boolean; watermarkOrientation: WatermarkOrientation; textColor: TextColorChoice }
type RenderSpec = ImageStyleSettings & { caption: string; captionPosition: CaptionPosition; captionWidth: number }
/** A finished render for one image. `url` is null when rendering failed. */
type ComposedPreview = { key: string; url: string | null }
type SettingsTarget = { kind: 'global' } | { kind: 'image'; imageId: string }

const IMAGE_SETTINGS_KEY = 'sweetie-image-composer-settings-v3'
const PREVIOUS_IMAGE_SETTINGS_KEYS = ['sweetie-image-composer-settings-v2', 'sweetie-image-composer-settings-v1'] as const
const DEFAULT_IMAGE_SETTINGS: SavedImageSettings = { caption: '', captionType: 'custom', alignment: 'center', fontSizeChoice: 'small', aspectMode: 'original', showLogo: false, showWatermark: false, watermarkOrientation: 'diagonal', textColor: 'pink' }
const DEFAULT_CAPTION_WIDTH = 0.92
const MAX_OUTPUT_DIMENSION = 1800
// Working copies keep the short side at the output size so square crops lose no detail,
// while the long side is capped so panoramas stay small.
const WORKING_MAX_SHORT_SIDE = MAX_OUTPUT_DIMENSION
const WORKING_MAX_LONG_SIDE = 4096
const RENDER_DEBOUNCE_MS = 300
const STATUS_DURATION_MS = 2600
const FONT_SCALE: Record<FontSizeChoice, number> = { small: 4, medium: 5.2, large: 6.6 }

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

function isTouchDevice() {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

/** Keeps only the first number in pasted or converted text ("390 บาท 2 ชิ้น" → "390"). */
function extractPrice(text: string) {
  return text.match(/\d[\d,]*/)?.[0].replace(/,/g, '') ?? ''
}

function formatPrice(digits: string) {
  return digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function downloadName(fileName: string) {
  return `${fileName.replace(/\.[^.]+$/, '') || 'image'}-sweetie.jpg`
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not export image')), type, quality)
  })
}

/** Frees the canvas backing store right away; iOS Safari caps total canvas memory and reclaims it lazily. */
function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

/** Decodes the picked photo once and returns a smaller copy, so later renders never touch the full-size original. */
async function prepareWorkingImage(file: File) {
  const originalUrl = URL.createObjectURL(file)
  try {
    const source = new Image()
    source.src = originalUrl
    await source.decode()
    const { naturalWidth, naturalHeight } = source
    const scale = Math.min(1, WORKING_MAX_SHORT_SIDE / Math.min(naturalWidth, naturalHeight), WORKING_MAX_LONG_SIDE / Math.max(naturalWidth, naturalHeight))
    if (scale === 1) return { url: originalUrl, width: naturalWidth, height: naturalHeight }

    const width = Math.max(1, Math.round(naturalWidth * scale))
    const height = Math.max(1, Math.round(naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    try {
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas is not available')
      context.imageSmoothingQuality = 'high'
      context.drawImage(source, 0, 0, width, height)
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.95)
      URL.revokeObjectURL(originalUrl)
      return { url: URL.createObjectURL(blob), width, height }
    } finally {
      releaseCanvas(canvas)
    }
  } catch (error) {
    URL.revokeObjectURL(originalUrl)
    throw error
  }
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
  const last = visible[visible.length - 1] ?? ''
  const graphemes = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(last)].map(({ segment }) => segment)
    : Array.from(last)
  while (graphemes.length && context.measureText(`${graphemes.join('')}…`).width > maxWidth) graphemes.pop()
  visible[visible.length - 1] = `${graphemes.join('')}…`
  return visible
}

async function createCaptionedImage(imageUrl: string, spec: RenderSpec) {
  const { caption, alignment, fontSizeChoice, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation, captionPosition, captionWidth } = spec
  const fontScale = FONT_SCALE[fontSizeChoice]
  const source = new Image()
  source.src = imageUrl
  await source.decode()

  const { width, height } = getOutputDimensions(source.naturalWidth, source.naturalHeight, aspectMode)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    context.imageSmoothingQuality = 'high'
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

    return await canvasToBlob(canvas, 'image/jpeg', 0.92)
  } finally {
    releaseCanvas(canvas)
  }
}

export default function ImagePage() {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [isTouch] = useState(isTouchDevice)
  const [images, setImages] = useState<LocalImage[]>([])
  const [importing, setImporting] = useState(false)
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
  const [settingsTarget, setSettingsTarget] = useState<SettingsTarget | null>(null)
  const [textColor, setTextColor] = useState<TextColorChoice>(initialSettings.textColor)
  const [status, setStatus] = useState('')
  const statusTimer = useRef<number | null>(null)
  const [composed, setComposed] = useState<Record<string, ComposedPreview>>({})
  const composedRef = useRef<Record<string, ComposedPreview>>({})
  const renderGeneration = useRef(0)
  const renderChain = useRef<Promise<void>>(Promise.resolve())
  const mounted = useRef(true)
  const previewFrames = useRef(new Map<string, HTMLDivElement>())
  const captionDrag = useRef<CaptionDrag | null>(null)
  const urls = useRef(new Set<string>())

  const getRenderSpec = (image: LocalImage): RenderSpec => {
    const multiple = captionMode === 'multiple'
    const captionValue = multiple ? image.caption ?? '' : caption
    const type = multiple ? image.captionType ?? captionType : captionType
    return {
      caption: type === 'price' && captionValue.trim() ? t('image.priceCaptionFormat', { number: formatPrice(captionValue.trim()) }) : captionValue,
      alignment: multiple ? image.alignment ?? alignment : alignment,
      fontSizeChoice: multiple ? image.fontSizeChoice ?? fontSizeChoice : fontSizeChoice,
      aspectMode: multiple ? image.aspectMode ?? aspectMode : aspectMode,
      textColor: multiple ? image.textColor ?? textColor : textColor,
      showLogo: multiple ? image.showLogo ?? showLogo : showLogo,
      showWatermark: multiple ? image.showWatermark ?? showWatermark : showWatermark,
      watermarkOrientation: multiple ? image.watermarkOrientation ?? watermarkOrientation : watermarkOrientation,
      captionPosition: image.captionPosition ?? null,
      captionWidth: image.captionWidth ?? DEFAULT_CAPTION_WIDTH,
    }
  }
  const getRenderKey = (image: LocalImage, spec: RenderSpec) => JSON.stringify([image.url, spec])
  const renderJobs = images.map((image) => {
    const spec = getRenderSpec(image)
    return { image, spec, key: getRenderKey(image, spec) }
  })
  const renderSignature = JSON.stringify(renderJobs.map(({ image, key }) => [image.id, key]))

  const showStatus = (message: string) => {
    if (statusTimer.current !== null) window.clearTimeout(statusTimer.current)
    setStatus(message)
    statusTimer.current = window.setTimeout(() => {
      setStatus('')
      statusTimer.current = null
    }, STATUS_DURATION_MS)
  }

  const replaceComposed = (next: Record<string, ComposedPreview>) => {
    composedRef.current = next
    setComposed(next)
  }

  const forgetComposed = (ids?: string[]) => {
    const next = { ...composedRef.current }
    for (const id of ids ?? Object.keys(next)) {
      const url = next[id]?.url
      if (url) URL.revokeObjectURL(url)
      delete next[id]
    }
    replaceComposed(next)
  }

  useEffect(() => {
    mounted.current = true
    const ownedUrls = urls.current
    return () => {
      mounted.current = false
      renderGeneration.current += 1
      ownedUrls.forEach((url) => URL.revokeObjectURL(url))
      ownedUrls.clear()
      Object.values(composedRef.current).forEach(({ url }) => { if (url) URL.revokeObjectURL(url) })
      composedRef.current = {}
      if (saveCooldownStartTimer.current !== null) window.clearTimeout(saveCooldownStartTimer.current)
      if (saveCooldownEndTimer.current !== null) window.clearTimeout(saveCooldownEndTimer.current)
      if (statusTimer.current !== null) window.clearTimeout(statusTimer.current)
    }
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

  // Re-render only the images whose settings changed, one at a time, after typing settles.
  // Any newer change bumps the generation, which stops the queue before its next image.
  useEffect(() => {
    const generation = ++renderGeneration.current
    if (editingPositionImageId) return
    const jobs = renderJobs.filter(({ image, key }) => composedRef.current[image.id]?.key !== key)
    if (jobs.length === 0) return

    const timer = window.setTimeout(() => {
      renderChain.current = renderChain.current.then(async () => {
        for (const job of jobs) {
          if (renderGeneration.current !== generation) return
          let url: string | null = null
          try {
            url = URL.createObjectURL(await createCaptionedImage(job.image.url, job.spec))
          } catch {
            url = null
          }
          if (renderGeneration.current !== generation) {
            if (url) URL.revokeObjectURL(url)
            return
          }
          const previousUrl = composedRef.current[job.image.id]?.url
          if (previousUrl) URL.revokeObjectURL(previousUrl)
          replaceComposed({ ...composedRef.current, [job.image.id]: { key: job.key, url } })
        }
      })
    }, RENDER_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
    // renderSignature captures every input of renderJobs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderSignature, editingPositionImageId])

  const addImages = async (files: File[]) => {
    const imageFiles = files.filter((file) => file.type.startsWith('image/'))
    if (!imageFiles.length) return
    setImporting(true)
    const additions: LocalImage[] = []
    let failures = 0
    for (const file of imageFiles) {
      try {
        const working = await prepareWorkingImage(file)
        additions.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, ...working,
          ...(captionMode === 'multiple' ? { caption: '', captionType, alignment, fontSizeChoice, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation } : {}),
          captionPosition: null,
          captionWidth: DEFAULT_CAPTION_WIDTH,
        })
      } catch {
        failures += 1
      }
    }
    if (!mounted.current) {
      additions.forEach(({ url }) => URL.revokeObjectURL(url))
      return
    }
    additions.forEach(({ url }) => urls.current.add(url))
    setImporting(false)
    if (additions.length) setImages((current) => [...current, ...additions])
    if (failures) showStatus(t('image.importError'))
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
      showStatus(t('image.copiedToClipboard'))
    } catch {
      showStatus(t('image.clipboardUnavailable'))
    }
  }

  const pasteCaption = async (currentType: CaptionType, apply: (text: string) => void) => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard read is unavailable')
      const text = await navigator.clipboard.readText()
      const value = currentType === 'price' ? extractPrice(text) : text
      if (value === '') return
      apply(value)
    } catch {
      showStatus(t('image.clipboardUnavailable'))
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
    if (type === 'price') setCaption((current) => extractPrice(current))
  }

  const changeImageCaptionType = (id: string, text: string, type: CaptionType) => {
    setImageCaption(id, type === 'price' ? extractPrice(text) : text, type)
  }

  const renderCaptionTypePicker = (value: CaptionType, onChange: (type: CaptionType) => void, name: string) => (
    <fieldset className="image-tool-caption-type">
      <legend>{t('image.captionType')}</legend>
      <div className="image-tool-radio-options">
        {(['custom', 'price'] as const).map((type) => (
          <label className="image-tool-radio-option" key={type}>
            <input type="radio" name={name} value={type} checked={value === type} onChange={() => onChange(type)} />
            <span>{t(`image.caption${type[0].toUpperCase()}${type.slice(1)}`)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )

  /** Removes the photos only; the caption is kept so it can be reused on the next batch. */
  const clearImages = () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    forgetComposed()
    setImages([])
    setEditingPositionImageId(null)
    setSettingsTarget(null)
    captionDrag.current = null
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
    forgetComposed([id])
    setImages((current) => current.filter((entry) => entry.id !== id))
    if (editingPositionImageId === id) setEditingPositionImageId(null)
    if (settingsTarget?.kind === 'image' && settingsTarget.imageId === id) setSettingsTarget(null)
  }

  const alignments: { value: TextAlignment; label: string; Icon: typeof AlignLeft }[] = [
    { value: 'left', label: t('image.alignLeft'), Icon: AlignLeft },
    { value: 'center', label: t('image.alignCenter'), Icon: AlignCenter },
    { value: 'right', label: t('image.alignRight'), Icon: AlignRight },
  ]

  const settingsImage = settingsTarget?.kind === 'image' ? images.find((image) => image.id === settingsTarget.imageId) : undefined
  const activeSettings: ImageStyleSettings = settingsImage ? {
    alignment: settingsImage.alignment ?? alignment,
    fontSizeChoice: settingsImage.fontSizeChoice ?? fontSizeChoice,
    aspectMode: settingsImage.aspectMode ?? aspectMode,
    textColor: settingsImage.textColor ?? textColor,
    showLogo: settingsImage.showLogo ?? showLogo,
    showWatermark: settingsImage.showWatermark ?? showWatermark,
    watermarkOrientation: settingsImage.watermarkOrientation ?? watermarkOrientation,
  } : { alignment, fontSizeChoice, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation }
  /** Image target: that image only. Global target: the defaults, and in multiple mode every image too. */
  const updateActiveSettings = (patch: Partial<ImageStyleSettings>) => {
    if (settingsTarget?.kind === 'image') {
      setImageStyle(settingsTarget.imageId, patch)
      return
    }
    if (patch.alignment !== undefined) setAlignment(patch.alignment)
    if (patch.fontSizeChoice !== undefined) setFontSizeChoice(patch.fontSizeChoice)
    if (patch.aspectMode !== undefined) setAspectMode(patch.aspectMode)
    if (patch.textColor !== undefined) setTextColor(patch.textColor)
    if (patch.showLogo !== undefined) setShowLogo(patch.showLogo)
    if (patch.showWatermark !== undefined) setShowWatermark(patch.showWatermark)
    if (patch.watermarkOrientation !== undefined) setWatermarkOrientation(patch.watermarkOrientation)
    if (captionMode === 'multiple') setImages((current) => current.map((image) => ({ ...image, ...patch })))
  }
  const settingsTitle = settingsTarget?.kind === 'image'
    ? t('image.settingsForImage', { number: images.findIndex((image) => image.id === settingsTarget.imageId) + 1 })
    : captionMode === 'multiple' ? t('image.settingsAll') : t('image.settings')
  const renderSettingsContent = () => (
    <>
      <fieldset className="image-tool-alignment">
        <legend>{t('image.alignment')}</legend>
        <div className="image-tool-alignment-options">
          {alignments.map(({ value, label, Icon }) => (
            <button key={value} type="button" className={`image-tool-align-button${activeSettings.alignment === value ? ' active' : ''}`} aria-pressed={activeSettings.alignment === value} onClick={() => updateActiveSettings({ alignment: value })}>
              <Icon size={18} />{label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="image-tool-alignment image-tool-font-size">
        <legend>{t('image.fontSize')}</legend>
        <div className="image-tool-alignment-options">
          {(['small', 'medium', 'large'] as const).map((size) => (
            <button key={size} type="button" className={`image-tool-align-button${activeSettings.fontSizeChoice === size ? ' active' : ''}`} aria-pressed={activeSettings.fontSizeChoice === size} onClick={() => updateActiveSettings({ fontSizeChoice: size })}>
              <span className="image-tool-size-preview" style={{ fontSize: `${Math.round(FONT_SCALE[size] * 2.5)}px` }}>A</span>{t(`image.font${size[0].toUpperCase()}${size.slice(1)}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="image-tool-alignment">
        <legend>{t('image.format')}</legend>
        <div className="image-tool-alignment-options image-tool-format-options">
          {(['original', 'square'] as const).map((format) => (
            <button key={format} type="button" className={`image-tool-align-button${activeSettings.aspectMode === format ? ' active' : ''}`} aria-pressed={activeSettings.aspectMode === format} onClick={() => updateActiveSettings({ aspectMode: format })}>{t(`image.format${format[0].toUpperCase()}${format.slice(1)}`)}</button>
          ))}
        </div>
      </fieldset>
      <fieldset className="image-tool-alignment">
        <legend>{t('image.textColor')}</legend>
        <div className="image-tool-alignment-options image-tool-format-options">
          {(['black', 'pink'] as const).map((color) => (
            <button key={color} type="button" className={`image-tool-align-button${activeSettings.textColor === color ? ' active' : ''}`} aria-pressed={activeSettings.textColor === color} onClick={() => updateActiveSettings({ textColor: color })}>
              <span className={`image-tool-color-swatch ${color}`} aria-hidden="true" />{t(`image.color${color[0].toUpperCase()}${color.slice(1)}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="image-tool-checkbox">
        <input className="checkbox checkbox-primary" type="checkbox" checked={activeSettings.showLogo} onChange={(event) => updateActiveSettings({ showLogo: event.target.checked })} />
        <span>{t('image.showLogo')}</span>
      </label>
      <label className="image-tool-checkbox">
        <input className="checkbox checkbox-primary" type="checkbox" checked={activeSettings.showWatermark} onChange={(event) => updateActiveSettings({ showWatermark: event.target.checked })} />
        <span>{t('image.showWatermark')}</span>
      </label>
      {activeSettings.showWatermark && <fieldset className="image-tool-alignment">
        <legend>{t('image.watermarkOrientation')}</legend>
        <div className="image-tool-alignment-options image-tool-format-options">
          {(['straight', 'diagonal'] as const).map((orientation) => (
            <button key={orientation} type="button" className={`image-tool-align-button${activeSettings.watermarkOrientation === orientation ? ' active' : ''}`} aria-pressed={activeSettings.watermarkOrientation === orientation} onClick={() => updateActiveSettings({ watermarkOrientation: orientation })}>
              {t(`image.watermark${orientation[0].toUpperCase()}${orientation.slice(1)}`)}
            </button>
          ))}
        </div>
      </fieldset>}
    </>
  )

  return (
    <section className="app-screen image-tool-screen" aria-label={t('image.title')}>
      <ScreenHeader onBack={() => navigate('/admin/manage')} backLabel={t('nav.backToManage')} subtitle={t('image.title')} />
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
                <div className="image-tool-radio-options">
                  {(['normal', 'multiple'] as const).map((mode) => (
                    <label key={mode} className="image-tool-radio-option">
                      <input type="radio" name="image-caption-mode" value={mode} checked={captionMode === mode} onChange={() => switchCaptionMode(mode)} />
                      <span>{t(`image.mode${mode[0].toUpperCase()}${mode.slice(1)}`)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {captionMode === 'normal' ? <div className="image-tool-normal-caption">
                {renderCaptionTypePicker(captionType, changeNormalCaptionType, 'image-caption-type-normal')}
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
                </div>
              </div> : <p className="image-tool-multiple-hint">{t('image.multipleModeHint')}</p>}

              <div className="image-tool-upload-actions">
                <label className={`image-tool-upload${importing ? ' busy' : ''}`} aria-busy={importing}>
                  <input type="file" accept="image/*" multiple disabled={importing} onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void addImages(files) }} />
                  <ImagePlus size={21} />
                  <span><strong>{t('image.upload')}</strong><small>{importing ? t('image.importing') : t('image.uploadHint')}</small></span>
                </label>
                <button type="button" className="image-tool-clear" onClick={clearImages} disabled={images.length === 0 || importing}><Trash2 size={17} />{t('image.clearImages')}</button>
              </div>

              <button type="button" className="image-tool-settings-trigger" onClick={() => setSettingsTarget({ kind: 'global' })}>
                <Settings2 size={18} /><span>{captionMode === 'multiple' ? t('image.settingsAll') : t('image.settings')}</span>
              </button>
            </div>
            {images.length > 0 && (
              <section className="image-tool-previews" aria-label={t('image.previews')}>
                {renderJobs.map(({ image, spec, key }, index) => {
                  const output = getOutputDimensions(image.width, image.height, spec.aspectMode)
                  const ratio = output.width / output.height
                  const previewFontScale = Math.min(FONT_SCALE[spec.fontSizeChoice], 12 * ratio, 9600 / output.width)
                  const previewWidth = Math.min(output.width, 560 * ratio, 1800)
                  const isEditingPosition = editingPositionImageId === image.id
                  const imageCaptionWidth = spec.captionWidth
                  const imageCaptionValue = captionMode === 'multiple' ? image.caption ?? '' : caption
                  const imageCaptionType = captionMode === 'multiple' ? image.captionType ?? captionType : captionType
                  const imageCaption = spec.caption
                  const imageCaptionPosition = spec.captionPosition
                  const entry = composed[image.id]
                  const isCurrent = entry?.key === key
                  const composedUrl = isCurrent ? entry.url ?? undefined : undefined
                  const renderFailed = isCurrent && entry.url === null
                  const isPending = !isCurrent && !isEditingPosition
                  return (
                    <article className="image-tool-card" key={image.id}>
                      <div
                        className={`image-tool-preview${spec.aspectMode === 'square' ? ' square' : ''}`}
                        ref={(node) => { if (node) previewFrames.current.set(image.id, node); else previewFrames.current.delete(image.id) }}
                        style={{ width: `min(100%, ${previewWidth}px)`, aspectRatio: `${output.width} / ${output.height}` }}
                      >
                        {composedUrl && !isEditingPosition ? (
                          <img className="image-tool-composed-preview" src={composedUrl} alt={t('image.previewAlt', { name: image.file.name })} draggable={false} onContextMenu={startSaveCooldown} />
                        ) : <>
                          <img className="image-tool-preview-source no-long-press" src={image.url} alt={t('image.previewAlt', { name: image.file.name })} draggable={false} onContextMenu={(event) => event.preventDefault()} />
                          {spec.showLogo && <img className="image-tool-preview-logo" src={sweetieLogo} alt={t('image.logoAlt')} style={{ width: `${Math.min(9, 120 / output.width * 100)}%`, top: `${4.5 * ratio}%` }} />}
                          {spec.showWatermark && <div className={`image-tool-watermark-pattern ${spec.watermarkOrientation}`} aria-hidden="true">{[20, 50, 80].map((left) => <span key={left} style={{ left: `${left}%`, top: '50%', fontSize: `${Math.min(2, 3600 / output.width)}cqw` }}>sweetie.station</span>)}</div>}
                          {imageCaption.trim() && <div
                            className={`image-tool-caption-preview align-${spec.alignment}${isEditingPosition ? ' editing' : ''}`}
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
                            <span className={spec.textColor}>{imageCaption}</span>
                            {isEditingPosition && <button
                              type="button"
                              className="image-tool-resize-handle"
                              aria-label={t('image.resizeCaption')}
                              title={t('image.resizeCaption')}
                              onPointerDown={(event) => beginCaptionResize(event, image.id, imageCaptionWidth)}
                            ><span aria-hidden="true" /></button>}
                          </div>}
                        </>}
                        {isPending && <div className="image-tool-preview-pending" role="status" aria-live="polite">{t('image.preparingPreview')}</div>}
                        {renderFailed && !isEditingPosition && <div className="image-tool-preview-error" role="alert">{t('image.renderError')}</div>}
                      </div>
                      {composedUrl && !isEditingPosition && (isTouch
                        ? <p className="image-tool-save-hint">{t('image.longPressSaveHint')}</p>
                        : <a className="image-tool-download" href={composedUrl} download={downloadName(image.file.name)}><Download size={16} />{t('image.downloadImage')}</a>)}
                      {isEditingPosition && <p className="image-tool-drag-hint">{t('image.dragHint')}</p>}
                      <div className="image-tool-card-footer">
                        <span className="image-tool-file-name" title={image.file.name}>{image.file.name}</span>
                        <button type="button" className="image-tool-card-action image-tool-delete" onClick={() => removeImage(image.id)} aria-label={t('image.remove', { name: image.file.name })}><Trash2 size={17} /></button>
                        {imageCaption.trim() && <button type="button" className={`image-tool-card-action image-tool-edit-position${isEditingPosition ? ' active' : ''}`} onClick={() => setEditingPositionImageId((current) => current === image.id ? null : image.id)} aria-pressed={isEditingPosition} aria-label={t(isEditingPosition ? 'image.finishPosition' : 'image.moveCaption')} title={t(isEditingPosition ? 'image.finishPosition' : 'image.moveCaption')}><Move size={17} /><span className="image-tool-card-action-label">{t(isEditingPosition ? 'image.done' : 'image.moveCaption')}</span></button>}
                      </div>
                      {captionMode === 'multiple' && <div className="image-tool-caption-card">
                        {renderCaptionTypePicker(imageCaptionType, (type) => changeImageCaptionType(image.id, imageCaptionValue, type), `image-caption-type-${image.id}`)}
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
                      {captionMode === 'multiple' && <button type="button" className="image-tool-settings-trigger image-tool-item-settings" onClick={() => setSettingsTarget({ kind: 'image', imageId: image.id })}>
                        <Settings2 size={18} /><span>{t('image.settingsForImage', { number: index + 1 })}</span>
                      </button>}
                    </article>
                  )
                })}
              </section>
            )}
          </div>
        </div>
      </div>
      {settingsTarget && (settingsTarget.kind === 'global' || settingsImage) && <ImageSettingsDialog title={settingsTitle} onClose={() => setSettingsTarget(null)}>
        {renderSettingsContent()}
      </ImageSettingsDialog>}
      {status && <p className="app-toast image-tool-toast" role="status">{status}</p>}
      {saveCooldown && <div className="image-tool-save-cooldown" aria-hidden="true" />}
      <BottomNavigation />
    </section>
  )
}
