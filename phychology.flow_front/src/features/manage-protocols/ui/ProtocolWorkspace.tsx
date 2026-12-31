import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/http'
import { SESSION_KEY, PSYCHOLOGIST_LOGOUT_KEY, type SessionUser } from '@/entities/session'
import { clearProtocolCache, createProtocol, protocolKey, protocolPageOptions, PROTOCOLS_LIMIT, publishProtocolVersion, type ProtocolDraft, type PublishedProtocol } from '@/entities/protocol'
import type { Language } from '@/shared/i18n'
import { ProtocolEditor, type EditTarget, type PublishOutcome } from './ProtocolEditor'
import { protocolCopy, type ProtocolCopy } from '../model/protocolCopy'
import {StageRecommendationsWorkspace} from '@/features/manage-stage-transition/ui/StageRecommendationsWorkspace'
import '../protocols.css'

const isAccessBoundary = (error: unknown): error is ApiError => error instanceof ApiError &&
  (error.status === 401 || error.status === 403 || (error.status === 409 && error.code === 'SESSION_CHANGED'))

function ProtocolGroup({ scope, items, copy, editing, open, recommendations }: {
  scope: PublishedProtocol['scope']
  items: PublishedProtocol[]
  copy: ProtocolCopy
  editing: boolean
  open: (protocol: PublishedProtocol) => void
  recommendations: (protocol: PublishedProtocol) => void
}) {
  const personal = scope === 'PERSONAL'
  return (
    <section className="protocols-panel" aria-label={personal ? copy.personal : copy.global}>
      <h2>{personal ? copy.personal : copy.global}</h2>
      <p className="protocols-muted">{personal ? copy.personalHint : copy.globalHint}</p>
      {!items.length ? <p className="protocols-muted">{copy.noItems}</p> :
        <ul className="protocols-list">
          {items.map(protocol => (
            <li className="protocols-item" key={protocol.templateId}>
              <div className="protocols-item-heading">
                <h3>{protocol.title}</h3><span className="protocols-badge">{copy.version} {protocol.versionNumber}</span>
              </div>
              <ol className="protocols-stages">{protocol.stages.map(stage => <li key={stage.id}>{stage.title}</li>)}</ol>
              <div className="protocols-actions">
                <button className="button button-outline" type="button" disabled={editing} onClick={()=>recommendations(protocol)}>{copy.recommendations}</button>
              {personal &&
                <button className="button button-outline" type="button" disabled={editing} onClick={() => open(protocol)}>{copy.edit}</button>}
              </div>
            </li>
          ))}
        </ul>}
    </section>
  )
}

export function ProtocolWorkspace({ actorId, language, verified }: { actorId: string; language: Language; verified: boolean }) {
  const copy = protocolCopy[language]
  const client = useQueryClient()
  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<EditTarget | null>(null)
  const [recommendationTarget,setRecommendationTarget]=useState<PublishedProtocol|null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [saved, setSaved] = useState(false)
  const mounted = useRef(false)
  const authRecheck = useRef(false)
  const live = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const [checkingIdentity, setCheckingIdentity] = useState(false)
  const [identityEpoch, setIdentityEpoch] = useState(0)
  const pageOptions = protocolPageOptions(actorId, page)
  const query = useQuery({ ...pageOptions, queryKey: [...pageOptions.queryKey, identityEpoch], enabled: verified && !checkingIdentity })
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const recheckIdentity = useCallback(async () => {
    if (authRecheck.current) return
    authRecheck.current = true
    live.current = false
    setSaved(false)
    setRecommendationTarget(null)
    setCheckingIdentity(true)
    try {
      await clearProtocolCache(client)
      await client.invalidateQueries({ queryKey: SESSION_KEY })
    } finally {
      if (mounted.current && client.getQueryState(SESSION_KEY)?.status === 'success' && client.getQueryData<SessionUser | null>(SESSION_KEY)?.id === actorId) {
        setIdentityEpoch(epoch => epoch + 1)
        setCheckingIdentity(false)
      }
    }
  }, [actorId, client])
  useEffect(() => {
    if (query.isSuccess && !query.isFetching && !checkingIdentity) authRecheck.current = false
    if (isAccessBoundary(query.error)) {
      void recheckIdentity()
    }
  }, [checkingIdentity, query.error, query.isSuccess, query.isFetching, recheckIdentity])

  const mutation = useMutation({
    mutationKey: [...protocolKey(actorId), 'publish'],
    mutationFn: ({ mode, draft }: { mode: EditTarget; draft: ProtocolDraft }) =>
      mode.kind === 'create' ? createProtocol(actorId, draft) : publishProtocolVersion(actorId, mode.protocol.templateId, mode.protocol.versionId, draft),
    retry: false,
    gcTime: 0,
    networkMode: 'always',
  })
  function open(mode: EditTarget) {
    setSaved(false)
    setEditorKey(n => n + 1)
    setTarget(mode)
  }
  const privacyBlocked = !verified || checkingIdentity || isAccessBoundary(query.error) || isAccessBoundary(mutation.error)
  const ready = !privacyBlocked && query.isSuccess && !query.isFetching
  useLayoutEffect(() => { live.current = ready; return () => { live.current = false } }, [ready])
  const items = ready ? query.data.items : []
  const canAct = () => mounted.current && live.current && !authRecheck.current &&
    client.isMutating({ mutationKey: PSYCHOLOGIST_LOGOUT_KEY, exact: true }) === 0 &&
    client.getQueryState(SESSION_KEY)?.fetchStatus === 'idle' &&
    client.getQueryData<SessionUser | null>(SESSION_KEY)?.id === actorId
  function closeEditor() { setTarget(null); heading.current?.focus() }
  async function publish(mode: EditTarget, draft: ProtocolDraft): Promise<PublishOutcome> {
    if (!canAct()) return 'forbidden'
    setSaved(false)
    try {
      await mutation.mutateAsync({ mode, draft })
      if (!canAct()) return 'uncertain'
      closeEditor(); setSaved(true)
      setPage(1)
      void client.invalidateQueries({ queryKey: protocolKey(actorId) })
      return 'saved'
    } catch (error) {
      if (isAccessBoundary(error)) {
        if (mounted.current && client.isMutating({ mutationKey: PSYCHOLOGIST_LOGOUT_KEY, exact: true }) === 0) {
          await recheckIdentity()
        }
        mutation.reset()
        return error.status === 403 ? 'forbidden' : 'sessionChanged'
      }
      if (!canAct()) return 'uncertain'
      if (error instanceof ApiError) {
        if (error.status === 404) return 'missing'
        if (error.status === 409 && error.code === 'VERSION_CONFLICT') {
          void client.invalidateQueries({ queryKey: protocolKey(actorId) })
          return 'conflict'
        }
        if (error.status === 422 || error.status === 400) return 'invalid'
        if (error.status >= 500) return 'uncertain'
        return 'failed'
      }
      // A network failure or malformed success might happen after a committed write.
      return 'uncertain'
    }
  }
  const current = target?.kind === 'version' ? items.find(item => item.templateId === target.protocol.templateId) : undefined
  const pageCount = ready ? Math.max(1, Math.ceil(query.data.total / PROTOCOLS_LIMIT)) : 1

  return (
    <div className="protocols-workspace">
      <header className="protocols-header">
        <div><h1 ref={heading} tabIndex={-1}>{copy.title}</h1><p className="protocols-muted">{copy.intro}</p></div>
        <button className="button button-gold" type="button" disabled={!!target || !!recommendationTarget || !ready} onClick={() => open({ kind: 'create' })}>{copy.create}</button>
      </header>
      {!privacyBlocked && saved && <p role="status" className="protocols-status">{copy.published}</p>}
      {target && <div hidden={privacyBlocked}><ProtocolEditor key={editorKey} target={target} current={current} copy={copy} pending={mutation.isPending} ready={ready}
        publish={publish} close={closeEditor} refresh={() => { if (!privacyBlocked) void query.refetch() }} /></div>}
      {(query.isFetching || query.isPending || !verified || checkingIdentity || isAccessBoundary(mutation.error)) && <p role="status" className="protocols-muted">{copy.loading}</p>}
      {verified && !checkingIdentity && query.isError && !query.isFetching && <p className="protocols-error" role="alert">
        {query.error instanceof ApiError && query.error.code === 'SESSION_CHANGED' ? copy.sessionChanged : query.error instanceof ApiError && [401, 403].includes(query.error.status) ? copy.forbidden : copy.loadError}{' '}
        <button className="text-button" type="button" onClick={() => { authRecheck.current = false; void query.refetch() }}>{copy.retry}</button>
      </p>}
      {recommendationTarget&&<StageRecommendationsWorkspace key={actorId+':'+recommendationTarget.versionId} actorId={actorId} protocol={recommendationTarget} verified={!privacyBlocked&&ready} language={language} accessBoundary={()=>void recheckIdentity()} close={()=>{setRecommendationTarget(null);heading.current?.focus()}}/>}
      {ready && !recommendationTarget && <>
        <p className="protocols-meta">{copy.total}: {query.data.total}</p>
        {query.data.total === 0 && <p className="protocols-status">{copy.empty}</p>}
        <div className="protocols-grid">
          <ProtocolGroup scope="GLOBAL" items={items.filter(item => item.scope === 'GLOBAL')} copy={copy} editing={!!target||!!recommendationTarget} recommendations={setRecommendationTarget} open={protocol => open({ kind: 'version', protocol })} />
          <ProtocolGroup scope="PERSONAL" items={items.filter(item => item.scope === 'PERSONAL')} copy={copy} editing={!!target||!!recommendationTarget} recommendations={setRecommendationTarget} open={protocol => open({ kind: 'version', protocol })} />
        </div>
        <nav className="protocols-pagination" aria-label={copy.page}>
          <button type="button" className="button button-outline" disabled={page === 1} onClick={() => setPage(value => Math.max(1, value - 1))}>{copy.previous}</button>
          <span>{copy.page} {page} / {Math.max(pageCount, page)}</span>
          <button type="button" className="button button-outline" disabled={page >= pageCount || page >= 10000} onClick={() => setPage(value => Math.min(10000, value + 1))}>{copy.next}</button>
        </nav>
      </>}
    </div>
  )
}
