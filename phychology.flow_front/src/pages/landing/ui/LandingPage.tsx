import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { Icon, type IconName } from '@/shared/ui'
import { Header, Orbit } from '@/widgets/site-shell'
import { mark, type Site } from '@/shared/config'
import type { Language } from '@/shared/i18n'
import { HeroPreview } from './HeroPreview'
import { LandingFooter } from './LandingFooter'

const stepIcons: IconName[] = ['userPlus', 'list', 'clipboard', 'chart']
const featureIcons: IconName[] = ['list', 'chart', 'users', 'shield']
const audienceIcons: IconName[] = ['brain', 'users', 'graduate']

export function Landing({ site, language }: { site: Site; language: Language }) {
  const { copy, open } = site
  const location = useLocation()
  const main = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!location.hash) return

    // Clicking the same anchor creates a navigation even when the hash stays the same.
    const section = document.getElementById(location.hash.slice(1))
    if (section && main.current?.contains(section)) section.scrollIntoView()
  }, [location])

  return (
    <div className="landing">
      <Header site={site} page="landing" />
      <main ref={main}>
        <div className="hero-surface">
          <section className="shell hero" aria-labelledby="hero-title">
            <div className="hero-copy">
              <p className="hero-badge">{copy.badge}</p>
              <h1 id="hero-title">{copy.headline.map((line, index) => <span key={line}>{line}{index < copy.headline.length - 1 && ' '}</span>)}</h1>
              <p className="hero-intro">{copy.intro}</p>
              <div className="hero-actions">
                <button className="button button-outline" type="button" onClick={() => open('demo')}><Icon name="play" />{copy.demo}</button>
              </div>
            </div>
            <HeroPreview copy={copy} />
            <ul className="hero-benefits">{copy.benefits.map(benefit => <li key={benefit}><Icon name="check" />{benefit}</li>)}</ul>
          </section>
        </div>
        <section className="workflow-section" id="workflow" aria-labelledby="workflow-title">
          <div className="shell">
            <h2 id="workflow-title">{copy.workflowTitle}</h2>
            <ol className="steps">
              {copy.steps.map(([title, body], index) => (
                <li key={title}>
                  <div className="tile step-icon"><Icon name={stepIcons[index]} /></div>
                  <div className="step-copy"><span className="step-number" aria-hidden="true">{index + 1}</span><div><h3>{title}</h3><p>{body}</p></div></div>
                  {index < copy.steps.length - 1 && <span className="step-arrow"><Icon name="arrow" /></span>}
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="shell feature-section" id="features" aria-labelledby="features-title">
          <h2 id="features-title">{copy.featuresTitle}</h2>
          <p className="features-intro">{copy.featuresIntro}</p>
          <div className="feature-grid">
            {copy.featureCards.map(([title, body], index) => (
              <article className="feature-card" key={title}><div className="feature-icon"><Icon name={featureIcons[index]} /></div><h3>{title}</h3><p>{body}</p></article>
            ))}
          </div>
        </section>
        <section className="shell">
          <div className="cta">
            <Orbit />
            <img src={mark} alt="" />
            <div><h2>{copy.cta}</h2><p>{copy.ctaBody}</p></div>
          </div>
        </section>
        <section className="shell audience-section" id="audience" aria-labelledby="audience-title">
          <h2 id="audience-title">{copy.audienceTitle}</h2>
          <div className="audience-grid">
            {copy.audiences.map(([title, body], index) => (
              <article className="audience-card" key={title}><div className="tile"><Icon name={audienceIcons[index]} /></div><div><h3>{title}</h3><p>{body}</p></div></article>
            ))}
          </div>
        </section>
      </main>
      <LandingFooter site={site} language={language} />
    </div>
  )
}
