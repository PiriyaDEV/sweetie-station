import { BarChart3, ChevronRight, ImagePlus, Send, Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { BottomNavigation, ScreenHeader } from './ui/components'

const ITEMS = [
  { key: 'analytics', path: '/admin/analytics', icon: BarChart3 },
  { key: 'image', path: '/admin/image', icon: ImagePlus },
  { key: 'postX', path: '/admin/post-x', icon: Send },
  { key: 'settings', path: '/admin/settings', icon: Settings },
] as const

/** The tools that do not need a tab of their own: analytics, the image maker and settings. */
export default function ManagePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <section className="app-screen manage-screen" aria-label={t('nav.manage')}>
      <ScreenHeader title={t('nav.manage')} />
      <div className="screen-surface">
        <div className="surface-scroll">
          <ul className="manage-list">
            {ITEMS.map(({ key, path, icon: Icon }) => (
              <li key={key}>
                <button type="button" className="manage-item" onClick={() => navigate(path)}>
                  <span className={`manage-icon ${key}`}><Icon size={22} aria-hidden="true" /></span>
                  <span className="manage-text"><strong>{t(`nav.${key}`)}</strong><small>{t(`manage.${key}`)}</small></span>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <BottomNavigation />
    </section>
  )
}
