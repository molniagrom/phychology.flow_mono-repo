import type { QueryClient, QueryKey } from '@tanstack/react-query'

const isRetiredKey = (key: QueryKey | undefined, keepActorId?: string) =>
  key?.[0] === 'psychologist' && key[1] === 'protocols' && key[2] !== keepActorId

/** Cancel and remove only retired psychologist protocol reads and mutation records.
 * Removing a mutation record does not roll back a write already sent to the server.
 */
export async function clearProtocolCache(client: QueryClient, keepActorId?: string) {
  const filter = { predicate: (query: { queryKey: QueryKey }) => isRetiredKey(query.queryKey, keepActorId) }
  const cancel = client.cancelQueries(filter)
  client.removeQueries(filter)
  const mutations = client.getMutationCache()
  for (const mutation of mutations.getAll()) {
    if (isRetiredKey(mutation.options.mutationKey, keepActorId)) mutations.remove(mutation)
  }
  await cancel
}
