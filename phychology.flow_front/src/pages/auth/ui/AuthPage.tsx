import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router'
import { sessionOptions } from '@/entities/session'
import { LoginForm, RegisterForm } from '@/features/auth'
import { Header, Orbit } from '@/widgets/site-shell'
import { dashboardPath, mark, type Site } from '@/shared/config'

export function AuthPage({ page, site }: { page: 'login' | 'register'; site: Site }) {
  const { copy, link, open } = site
  const registration = page === 'register'
  const session = useQuery(sessionOptions)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [submitting, setSubmitting] = useState(false)
  useEffect(() => {
    if (session.isSuccess && session.data) navigate(link(dashboardPath), { replace: true })
  }, [session.isSuccess, session.data, navigate, link])

  return (
    <div className={`auth-page ${page}`}>
      <Header page={page} site={site} authSubmitting={submitting} />
      <main className="auth-main">
        <Orbit className="auth-orbit orbit-one" />
        <Orbit className="auth-orbit orbit-two" />
        <section className="auth-card" aria-labelledby="auth-title">
          <img className="auth-mark" src={mark} alt="" />
          <h1 id="auth-title">{registration ? copy.registerTitle : copy.loginTitle}</h1>
          {session.isPending ? <p className="loading-status" role="status">{copy.authChecking}</p> : session.isError ? <p role="alert">{copy.authSessionError} <button type="button" onClick={() => void session.refetch()}>{copy.authRetry}</button></p> : session.data ? <p className="loading-status" role="status">{copy.authChecking}</p> : registration ? <RegisterForm copy={copy} link={link} onPendingChange={setSubmitting} /> : <LoginForm copy={copy} link={link} onPendingChange={setSubmitting} />}
          {!registration && searchParams.get('registered') === '1' && <p className="form-status" role="status">{copy.authRegistered}</p>}
          {!registration && <button className="text-button forgot" type="button" onClick={() => open('forgot')}>{copy.forgot}</button>}
          <p className="switch-auth">{registration ? copy.hasAccount : copy.noAccount}{' '}<button className="text-button" type="button" disabled={submitting} onClick={() => navigate(link(registration ? '/login' : '/register'))}>{registration ? copy.login : copy.register}</button></p>
        </section>
      </main>
    </div>
  )
}
