import i18n from 'i18next'

// One app-styled confirm popup in place of the browser's window.confirm. Mount <ConfirmHost /> once.

export type ConfirmOptions = {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
  /** "danger" for deleting or throwing work away; it colours the confirm button. */
  tone?: 'danger' | 'default'
}

export type ConfirmRequest = ConfirmOptions & { resolve: (ok: boolean) => void }

let listener: ((request: ConfirmRequest | null) => void) | null = null

/** Shows the confirm popup and resolves true when the admin confirms. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  if (!listener) return Promise.resolve(window.confirm(options.message ? `${options.title}\n${options.message}` : options.title))
  return new Promise((resolve) => listener?.({ ...options, resolve }))
}

export function setConfirmListener(next: typeof listener) {
  listener = next
}

/** "Close without saving?" — resolves true when the admin chooses to discard. */
export function confirmDiscard(message: string) {
  return confirmDialog({ title: i18n.t('confirmUi.discardTitle'), message, confirmLabel: i18n.t('confirmUi.discard'), cancelLabel: i18n.t('confirmUi.keepEditing'), tone: 'danger' })
}

/** Delete / remove confirmation with the same look. */
export function confirmDelete(title: string, confirmLabel = i18n.t('confirmUi.delete')) {
  return confirmDialog({ title, confirmLabel, cancelLabel: i18n.t('confirmUi.cancel'), tone: 'danger' })
}
