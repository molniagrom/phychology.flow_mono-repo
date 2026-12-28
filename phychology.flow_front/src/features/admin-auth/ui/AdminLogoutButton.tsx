import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AdminCopy } from '@/shared/i18n/adminCopy'
import { logoutAdmin } from '../api/adminAuth'

export function AdminLogoutButton({ c }: { c: AdminCopy }) {
  const client = useQueryClient()
  const exit = useMutation({ mutationFn: () => logoutAdmin(client), retry: false, networkMode: 'always' })
  return <>
    <button disabled={exit.isPending} onClick={() => exit.mutate()}>{exit.isPending ? c.loading : c.exit}</button>
    {exit.isError && <span role="alert">{c.logoutError}</span>}
  </>
}
