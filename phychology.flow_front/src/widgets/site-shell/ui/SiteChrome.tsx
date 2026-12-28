import { useState } from 'react'
import { Link } from 'react-router'
import { Icon, ThemeToggle } from '@/shared/ui'
import { mark, type Page, type Site } from '@/shared/config'

export function Brand({ to }: { to: string }) {
  return <Link className="brand" to={to}><img src={mark} alt="" /><span>Phychology<br />Flow</span></Link>
}

export function Header({ page, site, authSubmitting = false }: { page: Page; site: Site; authSubmitting?: boolean }) {
  const { copy, link, open } = site
  const [menuOpen, setMenuOpen] = useState(false)
  const isRegistration = page === 'register'
  return (
    <header className="header">
      <div className="shell header-inner">
        <Brand to={link('/')} />
        {isRegistration && <span className="brand-tagline">{copy.tagline}</span>}
        <div className="header-tools"><ThemeToggle copy={copy} />
        <button className="menu-toggle" type="button" aria-label={copy.menu} aria-expanded={menuOpen} aria-controls="main-navigation" onClick={() => setMenuOpen(!menuOpen)}>
          <Icon name={menuOpen ? 'close' : 'menu'} />
        </button></div>
        <nav className={menuOpen ? 'navigation is-open' : 'navigation'} id="main-navigation" aria-label={copy.navigation} onClick={() => setMenuOpen(false)}>
          <Link to={link('/#features')}>{copy.features}</Link>
          {!isRegistration && <Link to={link('/#workflow')}>{copy.workflow}</Link>}
          {!isRegistration && <Link to={link('/#audience')}>{copy.audience}</Link>}
          <button type="button" className="text-button" onClick={() => open('pricing')}>{copy.pricing}</button>
          {isRegistration && <button type="button" className="text-button" onClick={() => open('about')}>{copy.about}</button>}
          <div className="header-actions">
            <Link className="button button-outline" to={link('/login')} aria-current={page === 'login' ? 'page' : undefined} aria-disabled={authSubmitting} tabIndex={authSubmitting ? -1 : undefined} onClick={event => { if (authSubmitting) event.preventDefault() }}>{copy.login}</Link>
            {!isRegistration && <Link className="button button-gold" to={link('/register')} aria-disabled={authSubmitting} tabIndex={authSubmitting ? -1 : undefined} onClick={event => { if (authSubmitting) event.preventDefault() }}>{copy.register}</Link>}
          </div>
        </nav>
      </div>
    </header>
  )
}

export function Orbit({ className = '' }: { className?: string }) {
  return <div className={`orbit ${className}`} aria-hidden="true" />
}
