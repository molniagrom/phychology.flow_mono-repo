import type {QueryClient} from '@tanstack/react-query'
import {SESSION_KEY} from '../../../entities/session/model/session.ts'
const scope=(key:readonly unknown[])=>(key[0]==='psychologist'||(key[0]===SESSION_KEY[0]&&key[1]===SESSION_KEY[1]))
/** Keep admin/client sessions and data intact. Removing in-flight mutation records cannot undo server writes. */
export function retirePsychologistCache(client:QueryClient){
 const filter={predicate:(item:{queryKey:readonly unknown[]})=>scope(item.queryKey)}
 void client.cancelQueries(filter,{revert:false})
 client.removeQueries(filter)
 for(const mutation of client.getMutationCache().getAll())if(mutation.options.mutationKey&&scope(mutation.options.mutationKey))client.getMutationCache().remove(mutation)
}
