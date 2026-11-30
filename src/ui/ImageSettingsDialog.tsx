import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDialogAccessibility } from './hooks'

export function ImageSettingsDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useTranslation()
  const dialogRef = useRef<HTMLElement | null>(null)
  useDialogAccessibility(dialogRef, onClose)

  return (
    <div className="modal-backdrop image-preview-backdrop image-settings-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="image-settings-dialog" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}>
        <header className="image-settings-dialog-header">
          <h2 className="display">{title}</h2>
          <button type="button" className="modal-close" data-dialog-initial-focus aria-label={t('image.closeSettings')} onClick={onClose}><X size={20} /></button>
        </header>
        <div className="image-tool-settings-content">{children}</div>
        <footer className="image-settings-dialog-footer">
          <button type="button" className="image-settings-done" onClick={onClose}>{t('image.done')}</button>
        </footer>
      </section>
    </div>
  )
}
