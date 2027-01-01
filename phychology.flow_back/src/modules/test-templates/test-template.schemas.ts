import { isIP } from 'node:net'
import { z } from 'zod'
import {draftScoringPlanSchema} from './scoring-authoring.schemas.js'
import {answersSchema} from '../test-attempts/attempt.schemas.js'

export const templateIdSchema = z.uuid()
export const pageSchema = z.strictObject({ page:z.number().int().min(1).max(10_000), limit:z.number().int().min(1).max(50) })
export type PageInput = z.infer<typeof pageSchema>
const text = (max:number) => z.string().max(max).refine(s=>!s.includes('\u0000'))
const questionBase = { id:z.uuid().transform(id=>id.toLowerCase()), prompt:text(500), required:z.boolean() }
const bound = z.number().int().min(-1_000_000).max(1_000_000).nullable()
export const questionSchema = z.discriminatedUnion('type',[
  z.strictObject({...questionBase,type:z.literal('TEXT')}),
  z.strictObject({...questionBase,type:z.literal('SINGLE_CHOICE'),options:z.array(text(200)).max(20)}),
  z.strictObject({...questionBase,type:z.literal('NUMBER'),min:bound,max:bound}),
])
const questions = z.array(questionSchema).max(60).refine(items=>new Set(items.map(q=>q.id)).size===items.length)
const contentFields = { title:text(200),author:text(200),instructions:text(2000),questions }
export const draftContentSchema = z.strictObject(contentFields)
  .refine(value=>Buffer.byteLength(JSON.stringify(value),'utf8')<=256*1024)
export const revisionSchema = z.number().int().min(1).max(2_147_483_647)
export const draftSaveSchema = z.strictObject({...contentFields,scoringPlan:draftScoringPlanSchema.nullable().optional(),expectedRevision:revisionSchema,expectedBaseVersionId:templateIdSchema.nullable()})
  .refine(value=>Buffer.byteLength(JSON.stringify(value),'utf8')<=256*1024)
export const draftDeleteSchema=z.strictObject({expectedRevision:revisionSchema,expectedBaseVersionId:templateIdSchema.nullable()})
export type DeleteDraftInput=z.output<typeof draftDeleteSchema>
export const expectedVersionSchema = z.strictObject({expectedVersionId:templateIdSchema})
export const publishDraftSchema = z.strictObject({expectedRevision:revisionSchema,expectedBaseVersionId:templateIdSchema.nullable(),confirmScoringCopyAllowed:z.literal(true).optional()})
export const scoringPreviewSchema=z.strictObject({expectedRevision:revisionSchema,expectedBaseVersionId:templateIdSchema.nullable(),answers:answersSchema.refine(items=>items.every(item=>item.type!=='TEXT'))})
export type ScoringPreviewInput=z.output<typeof scoringPreviewSchema>
export const copyPolicySchema = z.strictObject({copyAllowed:z.boolean()})
export const emptySchema = z.strictObject({})
export type Question = z.output<typeof questionSchema>
export type DraftContent = z.output<typeof draftContentSchema>
export const reviewedImportSchema=z.strictObject({...contentFields,clientRequestId:templateIdSchema.transform(id=>id.toLowerCase()),confirmed:z.literal(true)})
  .refine(value=>Buffer.byteLength(JSON.stringify(value),'utf8')<=256*1024)
export type ReviewedImportInput=z.output<typeof reviewedImportSchema>
export type SaveDraftInput = z.output<typeof draftSaveSchema>

export function publicationContent(input:DraftContent):DraftContent|null {
  const parsed=draftContentSchema.safeParse(input)
  if(!parsed.success)return null
  const {title,author,instructions,questions}=parsed.data
  if(!title.trim()||!questions.length)return null
  const normalized:Question[]=[]
  for(const question of questions){
    if(!question.prompt.trim())return null
    const q={...question,prompt:question.prompt.trim()}
    if(q.type==='SINGLE_CHOICE'){
      const options=q.options.map(option=>option.trim())
      if(options.length<2||options.some(option=>!option)||new Set(options).size!==options.length)return null
      normalized.push({...q,options})
    }else if(q.type==='NUMBER'){
      if(q.min!==null&&q.max!==null&&q.min>q.max)return null
      normalized.push(q)
    }else normalized.push(q)
  }
  return {title:title.trim(),author:author.trim(),instructions,questions:normalized}
}

/** No fetch, DNS resolution or redirect following: only validate a public-looking HTTPS link. */
export function externalHttpsUrl(input:string):string|null {
  if(input.length>2048||/[\u0000-\u0020\u007f-\u009f\\]/.test(input))return null
  // Reject URL parser normalization of malformed input, user info, or non-HTTPS syntax.
  if(!/^https:\/\//i.test(input))return null
  const authority=input.slice(8).split(/[/?#]/,1)[0]
  if(!authority||/[\u0080-\uffff@%]/.test(authority))return null
  let url:URL
  try{url=new URL(input)}catch{return null}
  const host=url.hostname.toLowerCase()
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.port||url.href.length>2048)return null
  // URL.search is empty for a bare '?' delimiter; reject it before the fragment too.
  if(input.split('#',1)[0].includes('?'))return null
  if(isIP(host)||host.startsWith('[')||host.endsWith('.')||host.length>253)return null
  if(!host.includes('.')||!host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))return null
  const suffix=host.split('.').at(-1)!
  if(!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(suffix))return null
  if(/(?:^|\.)(localhost|local|localdomain|internal|intranet|private|corp|lan|home|test|invalid|example|onion|arpa)$/.test(host))return null
  return url.href
}
export const externalLinkSchema=z.strictObject({
  title:text(200).transform(s=>s.trim()).pipe(z.string().min(1)),
  url:text(2048).refine(s=>externalHttpsUrl(s)!==null).transform(s=>externalHttpsUrl(s)!),
  sourceNote:text(500).default(''),
})
export type ExternalLinkInput=z.output<typeof externalLinkSchema>
