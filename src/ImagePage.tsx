import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Download, ImagePlus, Pencil, Settings2, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BottomNavigation, ScreenHeader } from './ui/components'
import sweetieLogo from './assets/sweetie-logo.webp'

type TextAlignment = 'left' | 'center' | 'right'
type FontSizeChoice = 'small' | 'medium' | 'large'
type AspectMode = 'original' | 'square'
type WatermarkOrientation = 'straight' | 'diagonal'
type TextColorChoice = 'black' | 'pink'
type CaptionPosition = { x: number; y: number } | null
type CaptionDrag = { imageId: string; mode: 'move'; offsetX: number; offsetY: number } | { imageId: string; mode: 'resize'; startX: number; startWidth: number }
type LocalImage = { id: string; file: File; url: string; naturalWidth?: number; naturalHeight?: number; captionPosition?: CaptionPosition; captionWidth?: number }
type IOSSavePreview = { url: string; fileName: string }
type SavedImageSettings = { caption: string; alignment: TextAlignment; fontSizeChoice: FontSizeChoice; aspectMode: AspectMode; showLogo: boolean; showWatermark: boolean; watermarkOrientation: WatermarkOrientation; textColor: TextColorChoice }
const IMAGE_SETTINGS_KEY = 'sweetie-image-composer-settings-v3'
const PREVIOUS_IMAGE_SETTINGS_KEYS = ['sweetie-image-composer-settings-v2', 'sweetie-image-composer-settings-v1'] as const
const DEFAULT_IMAGE_SETTINGS: SavedImageSettings = { caption: '', alignment: 'center', fontSizeChoice: 'small', aspectMode: 'original', showLogo: false, showWatermark: false, watermarkOrientation: 'diagonal', textColor: 'pink' }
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
    const textWidth = context.measureText(watermarkText).width
    const stepX = Math.max(textWidth * 3.2, width * 0.3)
    const stepY = Math.max(watermarkFont * 10, height * 0.2)
    const radius = (width + height) / (2 * Math.SQRT2) + Math.max(stepX, stepY)
    context.translate(width / 2, height / 2)
    if (watermarkOrientation === 'diagonal') context.rotate(-Math.PI / 4)
    context.fillStyle = 'rgba(255, 255, 255, 0.7)'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    let row = 0
    for (let y = -radius; y <= radius; y += stepY, row += 1) {
      const offsetX = row % 2 === 0 ? 0 : stepX / 2
      for (let x = -radius; x <= radius; x += stepX) context.fillText(watermarkText, x + offsetX, y)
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

function outputFileName(name: string, index: number, aspectMode: AspectMode) {
  const base = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '') || `image-tool-${index + 1}`
  return `${base}-${aspectMode === 'square' ? 'square' : 'image'}.jpg`
}

export default function ImagePage() {
  const { t } = useTranslation()
  const isIOSHomeScreen = isIOSHomeScreenApp()
  const [images, setImages] = useState<LocalImage[]>([])
  const [initialSettings] = useState<SavedImageSettings>(readImageSettings)
  const [caption, setCaption] = useState(initialSettings.caption)
  const [alignment, setAlignment] = useState<TextAlignment>(initialSettings.alignment)
  const [fontSizeChoice, setFontSizeChoice] = useState<FontSizeChoice>(initialSettings.fontSizeChoice)
  const [aspectMode, setAspectMode] = useState<AspectMode>(initialSettings.aspectMode)
  const [showLogo, setShowLogo] = useState(initialSettings.showLogo)
  const [showWatermark, setShowWatermark] = useState(initialSettings.showWatermark)
  const [watermarkOrientation, setWatermarkOrientation] = useState<WatermarkOrientation>(initialSettings.watermarkOrientation)
  const [editingPositionImageId, setEditingPositionImageId] = useState<string | null>(null)
  const [textColor, setTextColor] = useState<TextColorChoice>(initialSettings.textColor)
  const fontScale = FONT_SCALE[fontSizeChoice]
  const [busyId, setBusyId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [iosSavePreview, setIosSavePreview] = useState<IOSSavePreview | null>(null)
  const iosPreviewUrl = useRef<string | null>(null)
  const previewFrames = useRef(new Map<string, HTMLDivElement>())
  const captionDrag = useRef<CaptionDrag | null>(null)
  const urls = useRef(new Set<string>())

  useEffect(() => () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    if (iosPreviewUrl.current) URL.revokeObjectURL(iosPreviewUrl.current)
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
      localStorage.setItem(IMAGE_SETTINGS_KEY, JSON.stringify({ caption, alignment, fontSizeChoice, aspectMode, showLogo, showWatermark, watermarkOrientation, textColor } satisfies SavedImageSettings))
    } catch {
      // Keep using in-memory settings when browser storage is unavailable.
    }
  }, [caption, alignment, fontSizeChoice, aspectMode, showLogo, showWatermark, watermarkOrientation, textColor])

  const addImages = (files: FileList | null) => {
    if (!files) return
    const additions = Array.from(files).filter((file) => file.type.startsWith('image/')).map((file) => {
      const url = URL.createObjectURL(file)
      urls.current.add(url)
      return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url, captionPosition: null, captionWidth: DEFAULT_CAPTION_WIDTH }
    })
    setImages((current) => [...current, ...additions])
    setStatus('')
  }

  const clearImages = () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
    setImages([])
    setStatus('')
  }

  const setImageDimensions = (id: string, naturalWidth: number, naturalHeight: number) => {
    setImages((current) => current.map((image) => image.id === id && (image.naturalWidth !== naturalWidth || image.naturalHeight !== naturalHeight)
      ? { ...image, naturalWidth, naturalHeight }
      : image))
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
  }

  const saveImage = async (image: LocalImage, index: number) => {
    setBusyId(image.id)
    setStatus('')
    try {
      const blob = await createCaptionedImage(image, caption, alignment, fontScale, aspectMode, textColor, showLogo, showWatermark, watermarkOrientation, image.captionPosition ?? null, image.captionWidth ?? DEFAULT_CAPTION_WIDTH)
      const fileName = outputFileName(image.file.name, index, aspectMode)
      const url = URL.createObjectURL(blob)
      if (isIOSHomeScreenApp()) {
        if (iosPreviewUrl.current) URL.revokeObjectURL(iosPreviewUrl.current)
        iosPreviewUrl.current = url
        setIosSavePreview({ url, fileName })
        return
      }
      const link = document.createElement('a')
      link.href = url
      link.download = fileName
      link.rel = 'noopener'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setStatus(t('image.downloaded'))
    } catch {
      setStatus(t('image.exportError'))
    } finally {
      setBusyId(null)
    }
  }

  const closeIOSSavePreview = () => {
    if (iosPreviewUrl.current) URL.revokeObjectURL(iosPreviewUrl.current)
    iosPreviewUrl.current = null
    setIosSavePreview(null)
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

            <label className="field image-tool-text-field">
              <span>{t('image.textLabel')}</span>
              <textarea className="textarea textarea-bordered" rows={3} value={caption} onChange={(event) => setCaption(event.target.value)} placeholder={t('image.textPlaceholder')} />
            </label>

            <div className="image-tool-upload-actions">
              <label className="image-tool-upload">
                <input type="file" accept="image/*" multiple onChange={(event) => { addImages(event.currentTarget.files); event.currentTarget.value = '' }} />
                <ImagePlus size={21} />
                <span><strong>{t('image.upload')}</strong><small>{t('image.uploadHint')}</small></span>
              </label>
              {images.length > 0 && <button type="button" className="image-tool-clear" onClick={clearImages}><Trash2 size={17} />{t('image.clearImages')}</button>}
            </div>

            <details className="image-tool-settings">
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
            </details>


            {status && <p className="image-tool-status" role="status">{status}</p>}
            {images.length > 0 && (
              <section className="image-tool-previews" aria-label={t('image.previews')}>
                {images.map((image, index) => {
                  const output = getOutputDimensions(image.naturalWidth ?? 1, image.naturalHeight ?? 1, aspectMode)
                  const ratio = output.width / output.height
                  const previewFontScale = Math.min(fontScale, 12 * ratio, 9600 / output.width)
                  const previewWidth = Math.min(output.width, 560 * ratio, 1800)
                  const isEditingPosition = editingPositionImageId === image.id
                  const imageCaptionWidth = image.captionWidth ?? DEFAULT_CAPTION_WIDTH
                  const imageCaptionPosition = image.captionPosition ?? null
                  return (
                    <article className="image-tool-card" key={image.id}>
                      <div
                        className={`image-tool-preview${aspectMode === 'square' ? ' square' : ''}`}
                        ref={(node) => { if (node) previewFrames.current.set(image.id, node); else previewFrames.current.delete(image.id) }}
                        style={{ width: `min(100%, ${previewWidth}px)`, aspectRatio: `${output.width} / ${output.height}` }}
                      >
                        <img className={`image-tool-preview-source${isIOSHomeScreen ? ' no-long-press' : ''}`} src={image.url} alt={t('image.previewAlt', { name: image.file.name })} draggable={false} onContextMenu={(event) => { if (isIOSHomeScreen) event.preventDefault() }} onLoad={(event) => setImageDimensions(image.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                        {showLogo && <img className="image-tool-preview-logo" src={sweetieLogo} alt={t('image.logoAlt')} style={{ width: `${Math.min(9, 120 / output.width * 100)}%`, top: `${4.5 * ratio}%` }} />}
                        {showWatermark && <div className={`image-tool-watermark-pattern ${watermarkOrientation}`} aria-hidden="true">{Array.from({ length: 20 }, (_, tileIndex) => { const row = Math.floor(tileIndex / 4); const col = tileIndex % 4; return <span key={tileIndex} style={{ left: `${col * 31 + (row % 2 ? 15.5 : 0) - 7.5}%`, top: `${row * 23 - 5}%`, fontSize: `${Math.min(2, 3600 / output.width)}cqw` }}>sweetie.station</span> })}</div>}
                        {caption.trim() && <div
                          className={`image-tool-caption-preview align-${alignment}${isEditingPosition ? ' editing' : ''}`}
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
                          <span className={textColor}>{caption}</span>
                          {isEditingPosition && <button
                            type="button"
                            className="image-tool-resize-handle"
                            aria-label={t('image.resizeCaption')}
                            title={t('image.resizeCaption')}
                            onPointerDown={(event) => beginCaptionResize(event, image.id, imageCaptionWidth)}
                          ><span aria-hidden="true" /></button>}
                        </div>}
                      </div>
                      {isEditingPosition && <p className="image-tool-drag-hint">{t('image.dragHint')}</p>}
                      <div className="image-tool-card-footer">
                        <span className="image-tool-file-name" title={image.file.name}>{image.file.name}</span>
                        <button type="button" className="image-tool-card-action image-tool-delete" onClick={() => removeImage(image.id)} aria-label={t('image.remove', { name: image.file.name })}><Trash2 size={17} /></button>
                        <button type="button" className={`image-tool-card-action image-tool-edit-position${isEditingPosition ? ' active' : ''}`} onClick={() => setEditingPositionImageId((current) => current === image.id ? null : image.id)} aria-pressed={isEditingPosition} aria-label={t(isEditingPosition ? 'image.finishPosition' : 'image.editPosition')} disabled={!caption.trim()}><Pencil size={17} /></button>
                        <button type="button" className="image-tool-card-action image-tool-save" onClick={() => void saveImage(image, index)} disabled={busyId !== null}>
                          {busyId === image.id ? <span className="loading loading-spinner loading-sm" aria-hidden="true" /> : <Download size={18} />}
                          {t('image.download')}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </section>
            )}
          </div>
        </div>
      </div>
      {iosSavePreview && (
        <div className="modal-backdrop image-tool-ios-save-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeIOSSavePreview() }}>
          <section className="image-tool-ios-save-dialog" role="dialog" aria-modal="true" aria-labelledby="image-tool-ios-save-title">
            <header className="image-tool-ios-save-header">
              <div><h2 id="image-tool-ios-save-title">{t('image.iosSaveTitle')}</h2><p>{t('image.iosSaveHint')}</p></div>
              <button type="button" className="modal-close" aria-label={t('image.closeSavePreview')} onClick={closeIOSSavePreview}><X size={20} /></button>
            </header>
            <div className="image-tool-ios-save-preview">
              <img src={iosSavePreview.url} alt={iosSavePreview.fileName} className="image-tool-ios-save-image" />
            </div>
            <p className="image-tool-ios-save-filename">{iosSavePreview.fileName}</p>
          </section>
        </div>
      )}
      <BottomNavigation />
    </section>
  )
}
