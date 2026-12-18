import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { Icon } from '@/shared/ui'
import { Brand } from '@/widgets/site-shell'

export function LandingFooter({ site, language }: { site: Site; language: Language }) {
  const { copy, link, open } = site
  const [submitted, setSubmitted] = useState(false)
  function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.currentTarget.reset()
    setSubmitted(true)
  }
  return (
    <footer className="shell footer">
      <div className="footer-grid">
        <div><Brand to={link('/')} /><p>{copy.footerText}</p></div>
        <div className="footer-links"><h3>{copy.product}</h3><Link to={link('/#features')}>{copy.features}</Link><button className="text-button" onClick={() => open('pricing')}>{copy.pricing}</button><button className="text-button" onClick={() => open('faq')}>{copy.faq}</button></div>
        <div className="footer-links"><h3>{copy.company}</h3><button className="text-button" onClick={() => open('about')}>{copy.about}</button><button className="text-button" onClick={() => open('contact')}>{copy.contact}</button></div>
        <div>
          <h3>{copy.newsletter}</h3>
          <form className="newsletter" onSubmit={subscribe} onInput={() => setSubmitted(false)}>
            <input type="email" name="email" autoComplete="email" aria-label={copy.yourEmail} placeholder={copy.yourEmail} required />
            <button className="button button-gold" aria-label={copy.subscribe}><Icon name="arrow" /></button>
          </form>
          {submitted && <p className="footer-status" role="status">{copy.newsletterForm}</p>}
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 Phychology Flow</span>
        <div className="languages" aria-label={copy.language}>
          {(['ru', 'en'] as const).map(code => <Link key={code} to={code === 'ru' ? '/' : `/?lang=${code}`} hrefLang={code} aria-current={language === code ? 'true' : undefined}>{code.toUpperCase()}</Link>)}
        </div>
      </div>
    </footer>
  )
}
