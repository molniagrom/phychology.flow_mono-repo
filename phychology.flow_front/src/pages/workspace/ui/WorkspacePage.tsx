import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate } from 'react-router'
import { sessionOptions, SESSION_KEY, PSYCHOLOGIST_LOGOUT_KEY } from '@/entities/session'
import { clearProtocolCache } from '@/entities/protocol/protocolCache'
import { clearTemplateCache } from '@/entities/test-template/templateCache'
import { clearClientCardCache } from '@/entities/client-card/clientCardCache'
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
  useEffect(() => {
    if (!session.isFetching && (session.isSuccess || session.isError)) {
      void clearProtocolCache(queryClient, session.isSuccess ? session.data?.id : undefined)
      void clearTemplateCache(queryClient,'PSYCHOLOGIST',session.isSuccess?session.data?.id:undefined)
      void clearClientCardCache(queryClient,session.isSuccess?session.data?.id:undefined)
    }
  }, [queryClient, session.isFetching, session.isSuccess, session.isError, session.data?.id])
  const logout = useMutation({
    mutationKey: PSYCHOLOGIST_LOGOUT_KEY,
    mutationFn: logoutPsychologist,
    retry: false,
    onError: async () => {
      if (tab === 'protocols' || tab === 'tests' || tab === 'clients') await queryClient.invalidateQueries({ queryKey: SESSION_KEY })
    },
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: SESSION_KEY })
      queryClient.removeQueries({ queryKey: SESSION_KEY })
      queryClient.setQueryData(SESSION_KEY, null)
      await clearProtocolCache(queryClient)
      await clearTemplateCache(queryClient,'PSYCHOLOGIST')
      await clearClientCardCache(queryClient)
      resetMockTherapy()
      navigate(site.link('/login'), { replace: true })
    },
  })
  if (session.isPending || (session.isFetching && ((tab !== 'protocols' && tab !== 'tests' && tab !== 'clients') || !session.data))) return <main className="auth-main"><p className="loading-status" role="status">{site.copy.authChecking}</p></main>
  if (session.isError) return <main className="auth-main"><p role="alert">{site.copy.authSessionError} <button type="button" onClick={() => void session.refetch()}>{site.copy.authRetry}</button></p></main>
  if (!session.data) return <Navigate to={site.link('/login')} replace />
  const retiring = session.isFetching || logout.isPending
  const dashboard = <Dashboard key={session.data.id + ':' + tab} tab={tab} language={language} brand={<Brand to={site.link('/')} />} mark={mark} dashboardTabLink={item => site.link(dashboardTabPath(item))} userName={session.data.displayName} actorId={session.data.id} sessionVerified={!retiring} onSignOut={() => logout.mutate()} signOutPending={logout.isPending} signOutError={logout.isError} />
  return tab === 'protocols' || tab === 'tests' || tab === 'clients' ? <>{retiring && <main className="auth-main"><p className="loading-status" role="status">{logout.isPending ? site.copy.authSigningOut : site.copy.authChecking}</p></main>}<div hidden={retiring}>{dashboard}</div></> : dashboard
}
