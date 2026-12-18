import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '@/shared/ui'
import type { Copy } from '@/shared/i18n'
import type { Panel, Site } from '@/shared/config'

function Field({ label, placeholder, name, type, icon, autoComplete, end }: {
  label: string; placeholder: string; name: string; type: string; icon: IconName; autoComplete: string; end?: ReactNode
}) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <div className="input-shell">
        <Icon name={icon} />
        <input id={name} name={name} type={type} autoComplete={autoComplete} placeholder={placeholder} pattern={name === 'name' ? '.*\\S.*' : undefined} required />
        {end}
      </div>
    </div>
  )
}

function Demo({ copy }: { copy: Copy }) {
  const [completed, setCompleted] = useState([true, true, true, false])
  const percent = completed.filter(Boolean).length / completed.length * 100
  return (
    <>
      <p>{copy.demoText}</p>
      <div className="demo-tasks">
        {copy.examples.map((task, index) => <label key={task}><input type="checkbox" checked={completed[index]} onChange={() => setCompleted(completed.map((value, i) => i === index ? !value : value))} />{task}</label>)}
      </div>
      <label className="demo-progress">{copy.progress} <b>{percent}%</b><progress max="100" value={percent} /></label>
    </>
  )
}

function PasswordRecovery({ copy }: { copy: Copy }) {
  const [submitted, setSubmitted] = useState(false)
  return (
    <form className="recovery-form" onSubmit={event => { event.preventDefault(); event.currentTarget.reset(); setSubmitted(true) }} onInput={() => setSubmitted(false)}>
      <Field name="reset-email" type="email" icon="mail" label={copy.email} placeholder={copy.enterEmail} autoComplete="email" />
      <button className="button button-gold">{copy.reset}</button>
      {submitted && <p className="form-status" role="status">{copy.resetForm}</p>}
    </form>
  )
}

export function SiteDialog({ panel, site, onClose }: { panel: Panel; site: Site; onClose: () => void }) {
  const { copy } = site
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const title = { demo: copy.demo, pricing: copy.pricing, about: copy.about, faq: copy.faq, contact: copy.contact, forgot: copy.resetTitle }[panel]
  const content = {
    demo: <Demo copy={copy} />,
    pricing: <p>{copy.prices}</p>,
    about: <p>{copy.aboutText}</p>,
    faq: <p>{copy.faqText}</p>,
    contact: <p>{copy.contactText}</p>,
    forgot: <PasswordRecovery copy={copy} />,
  }[panel]

  return (
    <dialog className="site-dialog" ref={dialog} onClose={onClose} aria-labelledby="dialog-title">
      <button className="icon-button dialog-close" type="button" onClick={() => dialog.current?.close()} aria-label={copy.close}><Icon name="close" /></button>
      <h2 id="dialog-title">{title}</h2>
      {content}
    </dialog>
  )
}
