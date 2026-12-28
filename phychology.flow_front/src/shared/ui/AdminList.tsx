import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { errorText, type AdminCopy } from '../i18n/adminCopy'

const compact = window.matchMedia('(max-width: 960px)')
function subscribe(notify: () => void) {
  compact.addEventListener('change', notify)
  return () => compact.removeEventListener('change', notify)
}

type Page<T> = { items: T[]; total: number; page: number; limit: number }
type Props<T> = {
  c: AdminCopy
  query: { data?: Page<T>; error: unknown; isFetching: boolean; refetch: () => unknown }
  change: (page: number) => void
  empty: ReactNode
  columns: [string, (item: T) => ReactNode][]
}

export function AdminList<T extends { id: string }>({ c, query, change, empty, columns }: Props<T>) {
  const mobile = useSyncExternalStore(subscribe, () => compact.matches)
  const { data, error, isFetching } = query
  const last = data && Math.ceil(data.total / data.limit)
  useEffect(() => {
    if (!error && !isFetching && data && last && data.page > last) change(last)
  }, [change, data, error, isFetching, last])
  if (isFetching) return <p className="ad-state loading-status" role="status">{c.loading}</p>
  if (error || !data) return <div className="ad-state" role="alert">{errorText(c, error)} <button onClick={() => query.refetch()}>{c.retry}</button></div>
  if (!data.items.length) return <div className="ad-state" role="status">{empty}</div>
  return <>
    {mobile ? data.items.map(item => <dl className="ad-card" key={item.id}>
      {columns.map(([label, cell]) => <div key={label}><dt>{label}</dt><dd>{cell(item)}</dd></div>)}
    </dl>) : <div className="ad-table"><table>
      <thead><tr>{columns.map(([label]) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{data.items.map(item => <tr key={item.id}>{columns.map(([label, cell]) => <td key={label}>{cell(item)}</td>)}</tr>)}</tbody>
    </table></div>}
    {last && last > 1 ? <div className="ad-pager">
      <button disabled={data.page === 1} onClick={() => change(data.page - 1)}>{c.prev}</button>
      <span>{data.page} {c.of} {last}</span>
      <button disabled={data.page >= last} onClick={() => change(data.page + 1)}>{c.next}</button>
    </div> : null}
  </>
}
