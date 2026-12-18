import { useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { AuthPage } from '@/pages/auth'
import { Landing } from '@/pages/landing'
import { ProtectedWorkspace } from '@/pages/workspace'
import { dashboardPath, type Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { dashboardTabFromHash, dashboardTabPath, type DashboardTab } from '@/widgets/demo-dashboard/model/dashboardNavigation'

function Screen({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `Phychology Flow — ${title}`
  }, [title])

  return children
}

export function AppRoutes({ site, language }: { site: Site; language: Language }) {
  const { copy } = site

  return (
    <Routes>
      <Route path="/" element={<Screen title={copy.badge}><Landing site={site} language={language} /></Screen>} />
      <Route path="/login" element={<Screen title={copy.loginTitle}><AuthPage page="login" site={site} /></Screen>} />
      <Route path="/register" element={<Screen title={copy.registerTitle}><AuthPage page="register" site={site} /></Screen>} />
      <Route path={dashboardPath} element={<LegacyDashboardHash site={site}><Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab="home" /></Screen></LegacyDashboardHash>} />
      {(['clients', 'tasks', 'analytics'] as DashboardTab[]).map(tab => <Route key={tab} path={dashboardTabPath(tab)} element={<Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab={tab} /></Screen>} />)}
      <Route path="/psychologist/mobile" element={<LegacyDashboardHash site={site}><Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab="home" /></Screen></LegacyDashboardHash>} />
      <Route path="*" element={<Navigate to={site.link('/')} replace />} />
    </Routes>
  )
}

function LegacyDashboardHash({ site, children }: { site: Site; children: ReactNode }) {
  const location = useLocation()
  const tab = dashboardTabFromHash(location.hash)
  return tab ? <Navigate to={site.link(dashboardTabPath(tab))} replace /> : children
}
