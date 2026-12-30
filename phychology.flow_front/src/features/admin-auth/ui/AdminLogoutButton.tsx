import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AdminCopy } from '@/shared/i18n/adminCopy'
import { logoutAdmin } from '../api/adminAuth'
import { ADMIN_LOGOUT_KEY, ADMIN_SESSION_KEY } from '@/entities/admin-session'

export function AdminLogoutButton({ c }: { c: AdminCopy }) {
  const client = useQueryClient()
  const exit = useMutation({ mutationKey: ADMIN_LOGOUT_KEY, mutationFn: () => logoutAdmin(client), retry: false, networkMode: 'always', onError: async()=>{await client.invalidateQueries({queryKey:ADMIN_SESSION_KEY})} })
  return <>
    <button disabled={exit.isPending} onClick={() => exit.mutate()}>{exit.isPending ? c.loading : c.exit}</button>
    {exit.isError && <span role="alert">{c.logoutError}</span>}
  </>
}
