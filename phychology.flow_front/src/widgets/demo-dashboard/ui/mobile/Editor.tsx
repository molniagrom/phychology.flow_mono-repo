import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Icon } from '@/shared/ui'
import type { MobileCopy } from '../../model/mobileCopy'
import type { Client, Snapshot, Task } from '../../model/types'
export type Editor = { kind: 'client'; client?: Client } | { kind: 'task'; task?: Task; title?: string } | { kind: 'profile' } | { kind: 'templates' }
export function Modal({ title, close, children, copy, busy = false, className = 'mobile-dialog mobile-ui' }: { title: string; close: () => void; children: ReactNode; copy: MobileCopy; busy?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])
  return <dialog ref={ref} className={className} aria-labelledby="mobile-dialog-title" onClose={close} onCancel={event => { if (busy) event.preventDefault() }}><div className="mobile-heading"><h2 id="mobile-dialog-title">{title}</h2><button className="mobile-icon" disabled={busy} onClick={() => ref.current?.close()} aria-label={copy.close}><Icon name="close" /></button></div>{children}</dialog>
}
export function EditorForm({ editor, data, copy, busy, save, remove }: { editor: Extract<Editor, { kind: 'client' | 'task' }>; data: Snapshot; copy: MobileCopy; busy: boolean; save: (input: { name: string; session: string; title: string; clientId: string; day: Task['day'] }) => Promise<void>; remove: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false)
  const isClient = editor.kind === 'client'
  const [name, setName] = useState(isClient ? editor.client?.name ?? '' : '')
  const [session, setSession] = useState(isClient ? editor.client?.session ?? '' : '')
  const [title, setTitle] = useState(!isClient ? editor.task?.title ?? editor.title ?? '' : '')
  const [clientId, setClientId] = useState(!isClient ? editor.task?.clientId ?? data.clients[0]?.id ?? '' : '')
  const [day, setDay] = useState<Task['day']>(!isClient ? editor.task?.day ?? 'today' : 'today')
  const [invalid, setInvalid] = useState(false)
  const existing = isClient ? !!editor.client : !!editor.task
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!(isClient ? name : title).trim()) { setInvalid(true); return }
    void save({ name, session, title, clientId, day })
  }
  return <form onSubmit={submit} className="mobile-form" aria-busy={busy}>
    {isClient ? <><label>{copy.name}<input autoFocus required maxLength={60} value={name} onChange={e => { setName(e.target.value); setInvalid(false) }} aria-invalid={invalid} /></label><label>{copy.session}<input type="date" max="9999-12-31" value={session} onChange={e => setSession(e.target.value)} /></label></> : <><label>{copy.title}<input autoFocus required maxLength={100} value={title} onChange={e => { setTitle(e.target.value); setInvalid(false) }} aria-invalid={invalid} /></label><label>{copy.client}<select required value={clientId} onChange={e => setClientId(e.target.value)}>{data.clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>{copy.day}<select value={day} onChange={e => setDay(e.target.value as Task['day'])}><option value="today">{copy.today}</option><option value="tomorrow">{copy.tomorrow}</option></select></label>{!data.clients.length && <p>{copy.noClients}</p>}</>}
    {invalid && <p role="alert">{copy.required}</p>}
    <button className="mobile-primary" disabled={busy || (!isClient && !data.clients.length)}>{busy ? copy.saving : copy.save}</button>
    {existing && <>{isClient && confirm && <p>{copy.removeHint}</p>}<button className="mobile-delete" type="button" disabled={busy} onClick={() => { if (confirm) void remove(); else setConfirm(true) }}>{confirm ? copy.confirmRemove : copy.remove}</button></>}
  </form>
}



