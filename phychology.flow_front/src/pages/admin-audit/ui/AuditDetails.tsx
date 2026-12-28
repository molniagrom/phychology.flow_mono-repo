import { useEffect, useRef } from 'react'
import type { AuditEvent } from '@/entities/audit-event'
import type { Language } from '@/shared/i18n'
import { actionName, adminCopy, localTime } from '@/shared/i18n/adminCopy'

export function AuditDetails({ item, language, close }: { item: AuditEvent; language: Language; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const c = adminCopy[language]
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const fields = [
    [c.eventId, item.id], [c.time, localTime(language, item.createdAt)],
    [c.actorType, c[item.actorType]], [c.actorId, item.actorId],
    [c.resource, item.resourceType === 'ADMIN' || item.resourceType === 'USER' ? c[item.resourceType] : item.resourceType],
    [c.resourceId, item.resourceId], [c.action, actionName(c, item.action)], [c.outcome, c[item.outcome]],
    ['HTTP', item.httpStatus], [c.error, item.errorCode], [c.requestId, item.requestId],
  ]
  return <dialog ref={ref} aria-labelledby="event-title" onCancel={close} onKeyDown={e => {
    if (e.key === 'Tab') {
      e.preventDefault()
      e.currentTarget.querySelector('button')?.focus()
    }
  }}>
    <div className="ad-heading"><h2 id="event-title">{c.details}</h2><button onClick={close}>{c.close}</button></div>
    <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
  </dialog>
}
