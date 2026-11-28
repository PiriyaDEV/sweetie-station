import { useEffect, useRef, useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Download, ImagePlus, Settings2, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { BottomNavigation, ScreenHeader } from './ui/components'
import sweetieLogo from './assets/sweetie-logo.webp'

type TextAlignment = 'left' | 'center' | 'right'
type FontSizeChoice = 'small' | 'medium' | 'large'
type AspectMode = 'original' | 'square'
type TextColorChoice = 'black' | 'pink'
type LocalImage = { id: string; file: File; url: string; naturalWidth?: number; naturalHeight?: number }
type SavedImageSettings = { caption: string; alignment: TextAlignment; fontSizeChoice: FontSizeChoice; aspectMode: AspectMode; showLogo: boolean; textColor: TextColorChoice }
const IMAGE_SETTINGS_KEY = 'sweetie-image-composer-settings-v3'
const PREVIOUS_IMAGE_SETTINGS_KEYS = ['sweetie-image-composer-settings-v2', 'sweetie-image-composer-settings-v1'] as const
const DEFAULT_IMAGE_SETTINGS: SavedImageSettings = { caption: '', alignment: 'center', fontSizeChoice: 'small', aspectMode: 'original', showLogo: false, textColor: 'pink' }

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
      textColor: isMigratingDefaults ? 'pink' : candidate.textColor === 'pink' ? 'pink' : 'black',
    }
  } catch {
    return DEFAULT_IMAGE_SETTINGS
  }
}
const MAX_OUTPUT_DIMENSION = 1800
const FONT_SCALE: Record<FontSizeChoice, number> = { small: 4, medium: 5.2, large: 6.6 }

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

async function createCaptionedImage(image: LocalImage, caption: string, alignment: TextAlignment, fontScale: number, aspectMode: AspectMode, textColor: TextColorChoice, showLogo: boolean) {
  const source = new Image()
  source.src = image.url
  await source.decode()

  const canvas = document.createElement('canvas')
  let width: number
  let height: number
  if (aspectMode === 'square') {
    const cropSide = Math.min(source.naturalWidth, source.naturalHeight)
    const outputSide = Math.max(1, Math.round(Math.min(MAX_OUTPUT_DIMENSION, cropSide)))
    const cropX = (source.naturalWidth - cropSide) / 2
    const cropY = (source.naturalHeight - cropSide) / 2
    canvas.width = outputSide
    canvas.height = outputSide
    width = outputSide
    height = outputSide
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    context.drawImage(source, cropX, cropY, cropSide, cropSide, 0, 0, outputSide, outputSide)
  } else {
    const scale = Math.min(1, MAX_OUTPUT_DIMENSION / Math.max(source.naturalWidth, source.naturalHeight))
    width = Math.max(1, Math.round(source.naturalWidth * scale))
    height = Math.max(1, Math.round(source.naturalHeight * scale))
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    context.drawImage(source, 0, 0, width, height)
  }
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is not available')

  if (caption.trim()) {
    const fontSize = Math.max(1, Math.min(width * fontScale / 100, height * 0.12, 96))
    const paddingX = Math.max(1, Math.round(fontSize * 0.32))
    const paddingY = Math.max(1, Math.round(fontSize * 0.16))
    const gap = Math.max(2, Math.round(fontSize * 0.04))
    const margin = Math.max(1, Math.round(width * 0.04))
    const maxTextWidth = Math.max(1, width - margin * 2 - paddingX * 2)
    const lineHeight = Math.max(1, Math.round(fontSize * 1.25))
    context.font = `700 ${fontSize}px Arial, sans-serif`
    context.textBaseline = 'middle'

    const wrappedLines = caption.split('\n').flatMap((paragraph) => paragraph.trim() ? wrapText(context, paragraph, maxTextWidth) : [' '])
    const boxHeight = lineHeight + paddingY * 2
    const maxLines = Math.max(1, Math.floor((height * 0.44 + gap) / (boxHeight + gap)))
    const lines = fitCaptionLines(context, wrappedLines, maxLines, maxTextWidth)
    let y = height - Math.round(height * 0.035)
    for (const line of [...lines].reverse()) {
      const textWidth = Math.min(maxTextWidth, context.measureText(line).width)
      const boxWidth = textWidth + paddingX * 2
      const currentBoxHeight = boxHeight
      const x = alignment === 'left' ? margin
        : alignment === 'right' ? width - margin - boxWidth
          : Math.round((width - boxWidth) / 2)
      y -= currentBoxHeight
      context.fillStyle = '#ffffff'
      drawRoundedRect(context, x, y, boxWidth, currentBoxHeight, Math.max(4, Math.round(fontSize * 0.14)))
      context.fill()
      context.fillStyle = textColor === 'pink' ? '#dd5f86' : '#111111'
      context.textAlign = alignment
      const textX = alignment === 'left' ? x + paddingX : alignment === 'right' ? x + boxWidth - paddingX : x + boxWidth / 2
      context.fillText(line, textX, y + currentBoxHeight / 2, maxTextWidth)
      y -= gap
    }
  }

  if (showLogo) {
    const logo = new Image()
    logo.src = sweetieLogo
    await logo.decode()
    const logoWidth = Math.min(width * 0.19, 300)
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
  const [images, setImages] = useState<LocalImage[]>([])
  const [initialSettings] = useState<SavedImageSettings>(readImageSettings)
  const [caption, setCaption] = useState(initialSettings.caption)
  const [alignment, setAlignment] = useState<TextAlignment>(initialSettings.alignment)
  const [fontSizeChoice, setFontSizeChoice] = useState<FontSizeChoice>(initialSettings.fontSizeChoice)
  const [aspectMode, setAspectMode] = useState<AspectMode>(initialSettings.aspectMode)
  const [showLogo, setShowLogo] = useState(initialSettings.showLogo)
  const [textColor, setTextColor] = useState<TextColorChoice>(initialSettings.textColor)
  const fontScale = FONT_SCALE[fontSizeChoice]
  const [busyId, setBusyId] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const urls = useRef(new Set<string>())

  useEffect(() => () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url))
    urls.current.clear()
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(IMAGE_SETTINGS_KEY, JSON.stringify({ caption, alignment, fontSizeChoice, aspectMode, showLogo, textColor } satisfies SavedImageSettings))
    } catch {
      // Keep using in-memory settings when browser storage is unavailable.
    }
  }, [caption, alignment, fontSizeChoice, aspectMode, showLogo, textColor])

  const addImages = (files: FileList | null) => {
    if (!files) return
    const additions = Array.from(files).filter((file) => file.type.startsWith('image/')).map((file) => {
      const url = URL.createObjectURL(file)
      urls.current.add(url)
      return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, url }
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
      const blob = await createCaptionedImage(image, caption, alignment, fontScale, aspectMode, textColor, showLogo)
      const fileName = outputFileName(image.file.name, index, aspectMode)
      const url = URL.createObjectURL(blob)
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
              </div>
            </details>


            {status && <p className="image-tool-status" role="status">{status}</p>}
            {images.length > 0 && (
              <section className="image-tool-previews" aria-label={t('image.previews')}>
                {images.map((image, index) => (
                  <article className="image-tool-card" key={image.id}>
                    <div
                      className={`image-tool-preview${aspectMode === 'square' ? ' square' : ''}`}
                      style={{ width: `min(100%, ${aspectMode === 'square' ? 560 : Math.min(1800, 560 * ((image.naturalWidth ?? 1) / (image.naturalHeight ?? 1)))}px)`, aspectRatio: aspectMode === 'square' ? '1' : `${image.naturalWidth ?? 1} / ${image.naturalHeight ?? 1}` }}
                    >
                      <img src={image.url} alt={t('image.previewAlt', { name: image.file.name })} onLoad={(event) => setImageDimensions(image.id, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />
                      {showLogo && <img className="image-tool-preview-logo" src={sweetieLogo} alt={t('image.logoAlt')} />}
                      {caption.trim() && <div className={`image-tool-caption-preview align-${alignment}`}><span className={textColor} style={{ fontSize: `clamp(12px, ${fontScale}cqw, 96px)` }}>{caption}</span></div>}
                    </div>
                    <div className="image-tool-card-footer">
                      <span className="image-tool-file-name" title={image.file.name}>{image.file.name}</span>
                      <button type="button" className="image-tool-remove" onClick={() => removeImage(image.id)} aria-label={t('image.remove', { name: image.file.name })}><Trash2 size={17} /></button>
                      <button type="button" className="cta cta-small image-tool-save" onClick={() => void saveImage(image, index)} disabled={busyId !== null}>
                        {busyId === image.id ? <span className="loading loading-spinner loading-sm" aria-hidden="true" /> : <Download size={18} />}
                        {t('image.download')}
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            )}
          </div>
        </div>
      </div>
      <BottomNavigation />
    </section>
  )
}
