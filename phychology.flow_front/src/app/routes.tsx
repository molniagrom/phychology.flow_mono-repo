import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router'
import { AuthPage } from '@/pages/auth'
import { adminCopy } from '@/shared/i18n/adminCopy'
import { adminPaths } from '@/shared/config/adminPaths'
import { Landing } from '@/pages/landing'
import { ProtectedWorkspace } from '@/pages/workspace'
import { dashboardPath, type Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { dashboardTabFromHash, dashboardTabPath, type DashboardTab } from '@/widgets/demo-dashboard/model/dashboardNavigation'

const AdminAccountsPage = lazy(() => import('@/pages/admin-accounts').then(m => ({ default: m.AdminAccountsPage })))
const AdminGuard = lazy(() => import('./AdminGuard').then(m => ({ default: m.AdminGuard })))
const AdminLayout = lazy(() => import('@/widgets/admin-layout').then(m => ({ default: m.AdminLayout })))
const AdminLoginPage = lazy(() => import('@/pages/admin-login').then(m => ({ default: m.AdminLoginPage })))
const AdminTestTemplatesPage = lazy(() => import('@/pages/admin-test-templates').then(m => ({ default: m.AdminTestTemplatesPage })))
const AdminAuditPage = lazy(() => import('@/pages/admin-audit').then(m => ({ default: m.AdminAuditPage })))
const ClientInvitePage = lazy(() => import('@/features/client-onboarding/ClientInvitePage').then(m => ({default:m.ClientInvitePage})))
const ClientLoginPage = lazy(() => import('@/features/client-onboarding/ClientAccountPages').then(m => ({default:m.ClientLoginPage})))
const ClientRecoveryPage = lazy(() => import('@/features/client-onboarding/ClientAccountPages').then(m => ({default:m.ClientRecoveryPage})))
const ClientAccountPage = lazy(() => import('@/features/client-onboarding/ClientAccountPages').then(m => ({default:m.ClientAccountPage})))
const PsyJulyPreview = import.meta.env.DEV ? lazy(() => import('@/pages/psy-july-preview').then(m => ({ default: m.PsyJulyPreview }))) : null

function Screen({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `Phychology Flow — ${title}`
  }, [title])

  return children
}

export function AppRoutes({ site, language }: { site: Site; language: Language }) {
  const { copy } = site
  const c = adminCopy[language]

  return (
    <Routes>
      <Route path={adminPaths.login} element={<Suspense fallback={<p role="status">{c.loading}</p>}><Outlet /></Suspense>}>
        <Route element={<AdminGuard login site={site} c={c} />}>
          <Route index element={<Screen title={c.login}><AdminLoginPage site={site} c={c} /></Screen>} />
        </Route>
        <Route element={<AdminGuard site={site} c={c} />}>
          <Route element={<AdminLayout site={site} c={c} />}>
            <Route path={adminPaths.accounts} element={<Screen title={c.accounts}><AdminAccountsPage site={site} language={language} /></Screen>} />
            <Route path={adminPaths.logs} element={<Screen title={c.logs}><AdminAuditPage language={language} /></Screen>} />
            <Route path={adminPaths.testTemplates} element={<Screen title={c.testTemplates}><AdminTestTemplatesPage language={language} /></Screen>} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate replace to={site.link(adminPaths.login)} />} />
      </Route>
      <Route path="/" element={<Screen title={copy.badge}><Landing site={site} language={language} /></Screen>} />
      <Route path="/invite" element={<Screen title={language==='ru'?'Приглашение':'Invitation'}><Suspense fallback={<p role="status">{language==='ru'?'Загрузка…':'Loading…'}</p>}><ClientInvitePage language={language} /></Suspense></Screen>} />
      <Route path="/client/login" element={<Screen title={language==='ru'?'Вход клиента':'Client sign in'}><Suspense fallback={<p role="status">{c.loading}</p>}><ClientLoginPage language={language}/></Suspense></Screen>}/>
      <Route path="/client/recovery" element={<Screen title={language==='ru'?'Восстановление доступа':'Recover access'}><Suspense fallback={<p role="status">{c.loading}</p>}><ClientRecoveryPage language={language}/></Suspense></Screen>}/>
      <Route path="/client/account" element={<Screen title={language==='ru'?'Мои подключения':'My connections'}><Suspense fallback={<p role="status">{c.loading}</p>}><ClientAccountPage language={language}/></Suspense></Screen>}/>
      <Route path="/login" element={<Screen title={copy.loginTitle}><AuthPage page="login" site={site} /></Screen>} />
      <Route path="/register" element={<Screen title={copy.registerTitle}><AuthPage page="register" site={site} /></Screen>} />
      <Route path={dashboardPath} element={<LegacyDashboardHash site={site}><Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab="home" /></Screen></LegacyDashboardHash>} />
      {(['clients', 'tasks', 'analytics', 'protocols', 'tests'] as DashboardTab[]).map(tab => <Route key={tab} path={dashboardTabPath(tab)} element={<Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab={tab} /></Screen>} />)}
      <Route path="/psychologist/mobile" element={<LegacyDashboardHash site={site}><Screen title={copy.dashboardTitle}><ProtectedWorkspace site={site} language={language} tab="home" /></Screen></LegacyDashboardHash>} />
      {import.meta.env.DEV && PsyJulyPreview && <Route path="/dev/psy-july-preview" element={<Screen title={language === 'ru' ? 'Прототип Т‑0' : 'T‑0 prototype'}><Suspense fallback={<p role="status">{language === 'ru' ? 'Загружаем прототип…' : 'Loading prototype…'}</p>}><PsyJulyPreview language={language} /></Suspense></Screen>} />}
      <Route path="*" element={<Navigate to={site.link('/')} replace />} />
    </Routes>
  )
}

function LegacyDashboardHash({ site, children }: { site: Site; children: ReactNode }) {
  const location = useLocation()
  const tab = dashboardTabFromHash(location.hash)
  return tab ? <Navigate to={site.link(dashboardTabPath(tab))} replace /> : children
}
