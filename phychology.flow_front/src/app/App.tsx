import { useState } from 'react'
import { SiteDialog } from '@/widgets/site-shell'
import { type Panel, type Site } from '@/shared/config'
import { AppRoutes } from './routes'
import { useSiteLocale } from './useSiteLocale'
import './styles/App.css'
import './styles/theme.css'

export default function App() {
  const [panel, setPanel] = useState<Panel | null>(null)
  const { language, copy, link } = useSiteLocale()
  const site: Site = { copy, link, open: setPanel }

  return (
    <>
      <AppRoutes site={site} language={language} />
      {panel && <SiteDialog panel={panel} site={site} onClose={() => setPanel(null)} />}
    </>
  )
}
