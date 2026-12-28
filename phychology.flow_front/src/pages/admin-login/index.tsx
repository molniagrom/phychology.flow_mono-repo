import { Brand } from '@/widgets/site-shell'
import { AdminLoginForm } from '@/features/admin-auth'
import type { AdminCopy } from '@/shared/i18n/adminCopy'
import type { Site } from '@/shared/config'

export function AdminLoginPage({ site, c }: { site: Site; c: AdminCopy }) {
  return <main className="admin-login">
    <section><Brand to={site.link('/')} /><h1>{c.login}</h1><AdminLoginForm c={c} /></section>
  </main>
}
