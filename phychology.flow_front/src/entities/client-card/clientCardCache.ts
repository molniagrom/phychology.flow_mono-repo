import type { QueryClient,QueryKey } from '@tanstack/react-query'
/** Retire only card metadata for old psychologist identities. Issue secrets never enter this cache. */
export async function clearClientCardCache(client:QueryClient,keepActorId?:string){
 const retired=(key:QueryKey|undefined)=>key?.[0]==='psychologist'&&key[1]==='client-cards'&&key[2]!==keepActorId
 const filter={predicate:(q:{queryKey:QueryKey})=>retired(q.queryKey)}
 const cancel=client.cancelQueries(filter)
 client.removeQueries(filter)
 await cancel
}
