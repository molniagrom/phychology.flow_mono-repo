import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { parseAudit } from '@/entities/audit-event'
import type { Language } from '@/shared/i18n'
import { adminCopy } from '@/shared/i18n/adminCopy'
import { AuditFilters } from './ui/AuditFilters'
import { AuditResults } from './ui/AuditResults'

export function AdminAuditPage({ language }: { language: Language }) {
  const [params] = useSearchParams()
  return <AuditView key={params.toString()} language={language} />
}

function AuditView({ language }: { language: Language }) {
  const c = adminCopy[language]
  const [params, setParams] = useSearchParams()
  const filters = parseAudit(params)
  const [invalid, setInvalid] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  function apply(next: URLSearchParams) {
    if (language === 'en') next.set('lang', 'en')
    const valid = !!parseAudit(next)
    setInvalid(!valid)
    if (valid) setParams(next)
  }
  function reset() {
    apply(new URLSearchParams())
    form.current?.reset()
  }
  if (!filters) return <>
    <h1>{c.logs}</h1>
    <div className="ad-state" role="alert">{c.filterError} <button onClick={reset}>{c.reset}</button></div>
  </>
  return <>
    <h1>{c.logs}</h1>
    <AuditFilters params={params} form={form} c={c} invalid={invalid} onApply={apply} onReset={reset} />
    <AuditResults language={language} filters={filters} reset={reset} change={page => {
      const next = new URLSearchParams(params)
      next.set('page', String(page))
      apply(next)
    }} />
  </>
}
