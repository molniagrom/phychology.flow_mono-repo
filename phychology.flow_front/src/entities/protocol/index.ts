import { z } from 'zod'
import { ProtocolError, request } from '../../shared/api/http.ts'
import { decode } from '../../shared/api/validation.ts'
import { queryOptions } from '@tanstack/react-query'

const titleInput = z.string().trim().min(1).max(200).refine(s => !s.includes('\u0000'))
const titleWire = z.string().min(1).max(200).refine(s => s === s.trim() && !s.includes('\u0000'))
export const protocolDraftSchema = z.strictObject({
  title: titleInput,
  stageTitles: z.array(titleInput).min(1).max(30),
})
export type ProtocolDraft = z.infer<typeof protocolDraftSchema>

const stageSchema = z.strictObject({ id: z.uuid(), position: z.int().min(1).max(30), title: titleWire })
const protocolSchema = z.strictObject({
  templateId: z.uuid(),
  scope: z.enum(['GLOBAL', 'PERSONAL']),
  versionId: z.uuid(),
  versionNumber: z.int().positive(),
  title: titleWire,
  publishedAt: z.iso.datetime(),
  stages: z.array(stageSchema).min(1).max(30).refine(stages =>
    stages.every((stage, index) => stage.position === index + 1) &&
    new Set(stages.map(stage => stage.id)).size === stages.length),
})
export type PublishedProtocol = z.infer<typeof protocolSchema>

const listSchema = z.strictObject({
  items: z.array(protocolSchema),
  page: z.int().min(1).max(10000),
  limit: z.int().min(1).max(50),
  total: z.int().nonnegative(),
}).refine(page =>
  page.items.length <= page.limit &&
  (page.items.length === 0 || page.total >= (page.page - 1) * page.limit + page.items.length) &&
  new Set(page.items.map(item => item.templateId)).size === page.items.length &&
  new Set(page.items.map(item => item.versionId)).size === page.items.length)
const responseSchema = z.strictObject({ protocol: protocolSchema })

export const PROTOCOLS_PATH = '/psychologist/protocols'
export const PROTOCOLS_LIMIT = 20
export const decodeProtocol = (data: unknown): PublishedProtocol => decode(responseSchema, data).protocol
export function decodeProtocolPage(data: unknown, page: number, limit: number) {
  const result = decode(listSchema, data)
  if (page !== result.page || limit !== result.limit) throw new ProtocolError()
  return result
}

const actorHeaders = (actorId: string) => ({ 'X-Expected-Psychologist-Id': z.uuid().parse(actorId) })

export async function getProtocols(actorId: string, page: number, limit: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) })
  return decodeProtocolPage(await request(PROTOCOLS_PATH + '?' + params, { signal, headers: actorHeaders(actorId) }), page, limit)
}

export async function getProtocolVersion(actorId: string, versionId: string, signal?: AbortSignal) {
  const id = z.uuid().parse(versionId)
  const protocol = decodeProtocol(await request(PROTOCOLS_PATH + '/versions/' + id, { signal, headers: actorHeaders(actorId) }))
  if (protocol.versionId !== id) throw new ProtocolError()
  return protocol
}

export async function createProtocol(actorId: string, draft: ProtocolDraft) {
  const protocol = decodeProtocol(await request(PROTOCOLS_PATH, { method: 'POST', headers: actorHeaders(actorId), body: JSON.stringify(protocolDraftSchema.parse(draft)) }))
  if (protocol.scope !== 'PERSONAL' || protocol.versionNumber !== 1) throw new ProtocolError()
  return protocol
}

export async function publishProtocolVersion(actorId: string, templateId: string, expectedVersionId: string, draft: ProtocolDraft) {
  const id = z.uuid().parse(templateId)
  const expected = z.uuid().parse(expectedVersionId)
  const protocol = decodeProtocol(await request(PROTOCOLS_PATH + '/' + id + '/versions', {
    method: 'POST', headers: actorHeaders(actorId),
    body: JSON.stringify({ expectedVersionId: expected, ...protocolDraftSchema.parse(draft) }),
  }))
  if (protocol.scope !== 'PERSONAL' || protocol.templateId !== id || protocol.versionId === expected) throw new ProtocolError()
  return protocol
}

export const protocolKey = (actorId: string) => ['psychologist', 'protocols', actorId] as const
export const protocolPageOptions = (actorId: string, page: number) => queryOptions({
  queryKey: [...protocolKey(actorId), 'page', page],
  queryFn: ({ signal }) => getProtocols(actorId, page, PROTOCOLS_LIMIT, signal),
  retry: false,
  staleTime: 0,
  gcTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: false,
  networkMode: 'always',
})

export { clearProtocolCache } from './protocolCache.ts'
