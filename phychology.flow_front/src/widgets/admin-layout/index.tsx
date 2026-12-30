import { useRef, useState } from 'react'
import { NavLink, Outlet, useOutletContext } from 'react-router'
import type { Admin } from '@/entities/admin-session'
import { AdminLogoutButton } from '@/features/admin-auth'
import { adminPaths } from '@/shared/config/adminPaths'
import { mark, type Site } from '@/shared/config'
import { Icon, ThemeToggle } from '@/shared/ui'
import type { AdminCopy } from '@/shared/i18n/adminCopy'

export function AdminLayout({ site, c }: { site: Site; c: AdminCopy }) {
  const admin = useOutletContext<Admin>()
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  function close() { if (open) { setOpen(false); toggle.current?.focus() } }
  return <div className="admin-shell" onKeyDown={e => { if (e.key === 'Escape') close() }}>
    <header>
      <button className="ad-menu" ref={toggle} aria-controls="ad-nav" aria-expanded={open} aria-label={c.menu} onClick={() => setOpen(!open)}><Icon name={open ? 'close' : 'menu'} /></button>
      <div className="ad-brand"><img src={mark} alt="" />Phychology Flow</div>
      <strong>{admin.displayName}</strong><ThemeToggle copy={site.copy} /><AdminLogoutButton c={c} />
    </header>
    <nav id="ad-nav" aria-label={c.menu} className={open ? 'ad-open' : ''}>
      <NavLink to={site.link(adminPaths.accounts)} onClick={close}><Icon name="user" />{c.accounts}</NavLink>
      <NavLink to={site.link(adminPaths.testTemplates)} onClick={close}><Icon name="layers" />{c.testTemplates}</NavLink>
      <NavLink to={site.link(adminPaths.logs)} onClick={close}><Icon name="calendar" />{c.logs}</NavLink>
    </nav>
    <main><Outlet context={admin} /></main>
  </div>
}
