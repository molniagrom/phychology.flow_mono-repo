import type { RefObject, FormEvent } from 'react'
import { actions, actors, outcomes } from '@/shared/config/audit'
import type { AdminCopy } from '@/shared/i18n/adminCopy'

export function AuditFilters({ params, form, c, invalid, onApply, onReset }: {
  params: URLSearchParams
  form: RefObject<HTMLFormElement | null>
  c: AdminCopy
  invalid: boolean
  onApply: (params: URLSearchParams) => void
  onReset: () => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = new URLSearchParams()
    new FormData(event.currentTarget).forEach((value, name) => {
      if (typeof value === 'string' && value.trim()) next.set(name, value.trim())
    })
    onApply(next)
  }
  return <>
    <form className="ad-filters" ref={form} onSubmit={submit}>
      {(['from','to'] as const).map(key => <label key={key}>{c[key]}<input name={key} type="date" defaultValue={params.get(key) ?? ''} /></label>)}
      {([['action', actions], ['actorType', actors], ['outcome', outcomes]] as const).map(([key, options]) =>
        <label key={key}>{c[key]}<select name={key} defaultValue={params.get(key) ?? ''}>
          <option value="">{c.all}</option>{options.map(code => <option key={code} value={code}>{c[code]}</option>)}
        </select></label>)}
      {(['actorId','requestId'] as const).map(key => <label key={key}>{c[key]}<input name={key} placeholder="UUID" defaultValue={params.get(key) ?? ''} /></label>)}
      <div className="ad-actions"><button className="ad-primary">{c.apply}</button><button type="button" onClick={onReset}>{c.reset}</button></div>
    </form>
    {invalid && <p role="alert">{c.filterError}</p>}
  </>
}
