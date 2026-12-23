import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDialogAccessibility } from './hooks'

export function ActionSheet({ title, onClose, children, labelId }: { title: string; onClose: () => void; children: ReactNode; labelId: string }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLElement | null>(null)
  useDialogAccessibility(ref, onClose)
  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="create-order-modal action-sheet" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={labelId}>
        <header className="modal-header">
          <div><h2 id={labelId}>{title}</h2></div>
          <button type="button" className="modal-close" data-dialog-initial-focus onClick={onClose} aria-label={t('stock.close')}><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  )
}
