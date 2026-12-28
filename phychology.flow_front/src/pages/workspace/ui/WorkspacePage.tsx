import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router'
import { sessionOptions, SESSION_KEY } from '@/entities/session'
import { logoutPsychologist } from '@/features/auth'
import { Dashboard, resetMockTherapy } from '@/widgets/demo-dashboard'
import { Brand } from '@/widgets/site-shell'
import { mark, type Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { dashboardTabPath, type DashboardTab } from '@/widgets/demo-dashboard/model/dashboardNavigation'

export function ProtectedWorkspace({ site, language, tab }: { site: Site; language: Language; tab: DashboardTab }) {
  const session = useQuery(sessionOptions)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const logout = useMutation({
    mutationFn: logoutPsychologist,
    retry: false,
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: SESSION_KEY })
      queryClient.removeQueries({ queryKey: SESSION_KEY })
      queryClient.setQueryData(SESSION_KEY, null)
      resetMockTherapy()
      navigate(site.link('/login'), { replace: true })
    },
  })
  if (session.isPending || session.isFetching) return <main className="auth-main"><p className="loading-status" role="status">{site.copy.authChecking}</p></main>
  if (session.isError) return <main className="auth-main"><p role="alert">{site.copy.authSessionError} <button type="button" onClick={() => void session.refetch()}>{site.copy.authRetry}</button></p></main>
  if (!session.data) return <Navigate to={site.link('/login')} replace />
  return <Dashboard key={tab} tab={tab} language={language} brand={<Brand to={site.link('/')} />} mark={mark} dashboardTabLink={item => site.link(dashboardTabPath(item))} userName={session.data.displayName} onSignOut={() => logout.mutate()} signOutPending={logout.isPending} signOutError={logout.isError} />
}
