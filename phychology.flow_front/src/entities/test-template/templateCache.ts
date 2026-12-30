import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { TemplateRole } from './index.ts'
/** Cancels and retires one role's template reads/mutation bookkeeping without touching the other role. */
export async function clearTemplateCache(client:QueryClient,role:TemplateRole,keepActorId?:string){
  const retired=(key:QueryKey|undefined)=>key?.[0]===role.toLowerCase()&&key[1]==='test-templates'&&key[2]!==keepActorId
  const filter={predicate:(q:{queryKey:QueryKey})=>retired(q.queryKey)}
  const cancel=client.cancelQueries(filter)
  client.removeQueries(filter)
  const cache=client.getMutationCache()
  for(const m of cache.getAll())if(retired(m.options.mutationKey))cache.remove(m)
  await cancel
}
