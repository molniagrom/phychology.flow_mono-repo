import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { protocolDraftSchema, type ProtocolDraft, type PublishedProtocol } from '@/entities/protocol'
import type { ProtocolCopy } from '../model/protocolCopy'

export type EditTarget = { kind: 'create' } | { kind: 'version'; protocol: PublishedProtocol }
export type PublishOutcome = 'saved' | 'invalid' | 'forbidden' | 'sessionChanged' | 'missing' | 'conflict' | 'uncertain' | 'failed'
type StageField = { key: number; title: string }

export function ProtocolEditor({ target, current, copy, pending, ready, publish, close, refresh }: {
  target: EditTarget
  current: PublishedProtocol | undefined
  copy: ProtocolCopy
  pending: boolean
  ready: boolean
  publish: (target: EditTarget, values: ProtocolDraft) => Promise<PublishOutcome>
  close: () => void
  refresh: () => void
}) {
  const baseId = useId()
  const [base, setBase] = useState(target)
  const [title, setTitle] = useState(target.kind === 'version' ? target.protocol.title : '')
  const [stages, setStages] = useState<StageField[]>(target.kind === 'version'
    ? target.protocol.stages.map((stage, key) => ({ key, title: stage.title }))
    : [{ key: 0, title: '' }])
  const sequence = useRef(stages.length)
  const sending = useRef(false)
  const stageInputs = useRef(new Map<number, HTMLInputElement>())
  const focusAfterStageChange = useRef<number | null>(null)
  useLayoutEffect(() => {
    const key = focusAfterStageChange.current
    if (key !== null) {
      focusAfterStageChange.current = null
      stageInputs.current.get(key)?.focus()
    }
  }, [stages])
  const [attempted, setAttempted] = useState(false)
  const [outcome, setOutcome] = useState<PublishOutcome | null>(null)
  const [moved, setMoved] = useState('')
  const blocked = outcome === 'conflict' || outcome === 'uncertain' || outcome === 'missing'
  const busy = pending
  const changed = base.kind === 'create' || title.trim() !== base.protocol.title ||
    stages.length !== base.protocol.stages.length ||
    stages.some((stage, i) => stage.title.trim() !== base.protocol.stages[i]?.title)
  const validTitle = (s: string) => s.trim().length >= 1 && s.trim().length <= 200 && !s.includes('\u0000')
  const latest = outcome === 'conflict' && current && base.kind === 'version' &&
    current.templateId === base.protocol.templateId && current.versionId !== base.protocol.versionId &&
    current.scope === 'PERSONAL' ? current : undefined

  function move(index: number, offset: number) {
    const destination = index + offset
    if (sending.current || busy || destination < 0 || destination >= stages.length) return
    focusAfterStageChange.current = stages[index].key
    setStages(list => {
      const next = [...list]
      const item = next[index]
      next[index] = next[destination]
      next[destination] = item
      return next
    })
    setMoved(copy.moved(destination + 1))
  }

  function removeStage(index: number) {
    if (sending.current || busy || stages.length <= 1) return
    const key = stages[index].key
    focusAfterStageChange.current = (stages[index + 1] ?? stages[index - 1]).key
    setStages(list => list.filter(stage => stage.key !== key))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current || pending || !ready || blocked || !changed) return
    setAttempted(true)
    const parsed = protocolDraftSchema.safeParse({ title, stageTitles: stages.map(stage => stage.title) })
    if (!parsed.success) { setOutcome('invalid'); return }
    sending.current = true
    setOutcome(null)
    try {
      const result = await publish(base, parsed.data)
      if (result !== 'saved') setOutcome(result)
    } finally {
      sending.current = false
    }
  }

  const error = outcome === 'invalid' ? copy.invalid : outcome === 'forbidden' ? copy.forbidden :
    outcome === 'sessionChanged' ? copy.sessionChanged : outcome === 'missing' ? copy.notFound : outcome === 'conflict' ? copy.conflict :
    outcome === 'uncertain' ? copy.uncertain : outcome === 'failed' ? copy.failed : ''

  return (
    <section className="protocols-panel protocols-editor" aria-labelledby={baseId + '-heading'}>
      <div className="protocols-item-heading">
        <h2 id={baseId + '-heading'}>{base.kind === 'create' ? copy.editorCreate : copy.editorVersion}</h2>
        <button type="button" className="button button-outline" disabled={busy} onClick={close}>{copy.cancel}</button>
      </div>
      {base.kind === 'version' && <p className="protocols-muted">{copy.version} {base.protocol.versionNumber} → {base.protocol.versionNumber + 1}</p>}
      <form className="protocols-form" aria-busy={busy} noValidate onSubmit={event => void submit(event)}>
        <label className="protocols-field">
          {copy.name}
          <input autoFocus value={title} maxLength={200} required disabled={busy} aria-invalid={attempted && !validTitle(title)}
            aria-describedby={attempted && !validTitle(title) && error ? baseId + '-validation' : undefined}
            onChange={event => setTitle(event.currentTarget.value)} />
        </label>
        <h3>{copy.stages}</h3>
        <ol className="protocols-stage-list">
          {stages.map((stage, i) => (
            <li className="protocols-stage-row" key={stage.key}>
              <label className="protocols-stage-field">
                {copy.stage} {i + 1}
                <input ref={node => { if (node) stageInputs.current.set(stage.key, node); else stageInputs.current.delete(stage.key) }} value={stage.title} required maxLength={200} disabled={busy} aria-invalid={attempted && !validTitle(stage.title)}
                  aria-describedby={attempted && !validTitle(stage.title) && error ? baseId + '-validation' : undefined}
                  onChange={event => {
                    const value = event.currentTarget.value
                    setStages(list => list.map(item => item.key === stage.key ? {...item, title: value } : item))
                  }} />
              </label>
              <div className="protocols-stage-actions">
                <button type="button" disabled={busy || i === 0} aria-label={`${copy.up}: ${copy.stage} ${i + 1}`} onClick={() => move(i, -1)}>↑</button>
                <button type="button" disabled={busy || i === stages.length - 1} aria-label={`${copy.down}: ${copy.stage} ${i + 1}`} onClick={() => move(i, 1)}>↓</button>
                <button type="button" disabled={busy || stages.length === 1} aria-label={`${copy.remove}: ${copy.stage} ${i + 1}`} onClick={() => removeStage(i)}>{copy.remove}</button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="button button-outline" disabled={busy || stages.length >= 30}
          onClick={() => { const key = sequence.current++; setStages(list => [...list, { key, title: '' }]) }}>{copy.addStage}</button>
        <p className="protocols-muted">{copy.maxStages}</p>
        {moved && <p className="protocols-status" role="status">{moved}</p>}
        {error && <p className="protocols-error" id={baseId + '-validation'} role="alert">{error}</p>}
        {outcome === 'conflict' && <p className="protocols-muted">{copy.conflictHint}</p>}
        {blocked && <button type="button" className="button button-outline" disabled={busy} onClick={refresh}>{copy.refresh}</button>}
        {latest && (
          <div className="protocols-meta">
            <h3>{copy.current}: {latest.versionNumber}</h3><p>{latest.title}</p>
            <ol className="protocols-stages">{latest.stages.map(stage => <li key={stage.id}>{stage.title}</li>)}</ol>
            <button type="button" className="button button-outline" disabled={busy}
              onClick={() => { setBase({ kind: 'version', protocol: latest }); setOutcome(null) }}>{copy.rebase}</button>
          </div>
        )}
        {!changed && <p className="protocols-muted">{copy.unchanged}</p>}
        <p className="protocols-muted">{copy.noChanges}</p>
        <button type="submit" className="button button-gold" disabled={busy || !ready || blocked || !changed}>{busy ? copy.publishing : copy.publish}</button>
      </form>
    </section>
  )
}
