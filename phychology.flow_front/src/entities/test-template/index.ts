import { z } from 'zod'
import { queryOptions } from '@tanstack/react-query'
import { ProtocolError, request } from '../../shared/api/http.ts'
import { decode } from '../../shared/api/validation.ts'
import {scoringPlanSchema,publishedScoringPlanSchema,validScoringPlan} from './model/scoring.ts'
export * from './model/scoring.ts'

export type TemplateRole = 'ADMIN' | 'PSYCHOLOGIST'
export type TemplateActor = { role: TemplateRole; id: string }
export const TEMPLATE_LIMIT = 20
const uuid = z.uuid()
const text = (max: number) => z.string().max(max).refine(s => !s.includes('\u0000'))
const bound = z.int().min(-1_000_000).max(1_000_000).nullable()
const questionBase = { id: uuid, prompt: text(500), required: z.boolean() }
const questionSchema = z.discriminatedUnion('type', [
  z.strictObject({...questionBase,type:z.literal('TEXT')}),
  z.strictObject({...questionBase,type:z.literal('SINGLE_CHOICE'),options:z.array(text(200)).max(20)}),
  z.strictObject({...questionBase,type:z.literal('NUMBER'),min:bound,max:bound}),
])
export type TemplateQuestion = z.infer<typeof questionSchema>
const contentFields = { title:text(200), author:text(200), instructions:text(2000),
  questions:z.array(questionSchema).max(60).refine(q => new Set(q.map(item=>item.id)).size===q.length),scoringPlan:scoringPlanSchema.nullable().optional() }
const withinCap=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).byteLength<=256*1024
export const draftContentSchema = z.strictObject(contentFields).refine(withinCap).refine(c=>validScoringPlan(c.scoringPlan,c.questions))
const draftSaveSchema=z.strictObject({...contentFields,expectedRevision:z.int().min(1).max(2_147_483_647),expectedBaseVersionId:uuid.nullable()}).refine(withinCap).refine(c=>validScoringPlan(c.scoringPlan,c.questions))
export function canSaveDraft(expectedRevision:number,expectedBaseVersionId:string|null,content:DraftContent){return draftSaveSchema.safeParse({expectedRevision,expectedBaseVersionId,...content}).success}
export type DraftContent = z.infer<typeof draftContentSchema>
export function publishable(content: DraftContent) {
  return draftContentSchema.safeParse(content).success && content.title.trim().length > 0 &&
    content.questions.length > 0 && content.questions.every(q => q.prompt.trim().length > 0 &&
      (q.type !== 'SINGLE_CHOICE' || (q.options.length >= 2 && q.options.every(o=>o.trim().length>0) &&
        new Set(q.options.map(o=>o.trim())).size===q.options.length)) &&
      (q.type !== 'NUMBER' || q.min===null || q.max===null || q.min<=q.max))
}
const common = { templateId:uuid, scope:z.enum(['GLOBAL','PERSONAL']),sourceVersionId:uuid.nullable(),
  copyAllowed:z.boolean(), kind:z.enum(['UNSCORED','SCORED']), title:contentFields.title, author:contentFields.author }
const draftBase = {...common,revision:z.int().min(1).max(2_147_483_647),baseVersionId:uuid.nullable(),updatedAt:z.iso.datetime()}
const publishedBase = {...common,versionId:uuid,versionNumber:z.int().positive(),publishedAt:z.iso.datetime()}
const draftSchema = z.strictObject({...draftBase,instructions:contentFields.instructions,questions:contentFields.questions,scoringPlan:contentFields.scoringPlan}).refine(d=>(d.kind==='SCORED'?(!!d.scoringPlan):!d.scoringPlan)&&validScoringPlan(d.scoringPlan,d.questions))
const templateSchema = z.strictObject({...publishedBase,instructions:contentFields.instructions,questions:contentFields.questions,scoringPlan:publishedScoringPlanSchema.nullable().optional()}).refine(t=>publishable({title:t.title,author:t.author,instructions:t.instructions,questions:t.questions})&&(t.scoringPlan===undefined||(t.kind==='UNSCORED'?t.scoringPlan===null:!!t.scoringPlan&&t.scoringPlan.templateVersionId===t.versionId&&validScoringPlan({schemaVersion:1,scales:t.scoringPlan.scales},t.questions))))
const draftSummary = z.strictObject({...draftBase,questionCount:z.int().min(0).max(60)})
const templateSummary = z.strictObject({...publishedBase,questionCount:z.int().min(1).max(60)}).refine(t=>t.title.trim().length>0)
export type DraftTemplate = z.infer<typeof draftSchema>
export type PublishedTemplate = z.infer<typeof templateSchema>
export type DraftSummary = z.infer<typeof draftSummary>
export type PublishedSummary = z.infer<typeof templateSummary>

function safeExternalUrl(value: string) {
  // Match the server's syntactic public HTTPS guard; never resolve DNS or fetch.
  if(value.length>2048||[...value].some(ch=>{const code=ch.charCodeAt(0);return code<=32||(code>=127&&code<=159)||code===92})||!/^https:\/\//i.test(value))return false
  const authority=value.slice(8).split(/[/?#]/,1)[0]
  if(!authority||/[\u0080-\uffff@%]/.test(authority))return false
  try {
    const u=new URL(value),host=u.hostname.toLowerCase()
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.port||u.href.length>2048||value.split('#',1)[0].includes('?'))return false
    if(host.startsWith('[')||host.endsWith('.')||host.length>253||!host.includes('.')||
      !host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))return false
    const suffix=host.split('.').at(-1)!
    if(!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(suffix))return false
    return !/(?:^|\.)(localhost|local|localdomain|internal|intranet|private|corp|lan|home|test|invalid|example|onion|arpa)$/.test(host)
  }catch{return false}
}
export const externalInputSchema = z.strictObject({title:text(200).refine(s=>s.trim().length>0),url:text(2048).refine(safeExternalUrl),sourceNote:text(500)})
export type ExternalInput = z.infer<typeof externalInputSchema>
const availableExternalSchema = externalInputSchema.extend({id:uuid,createdAt:z.iso.datetime()})
const externalSchema = z.union([availableExternalSchema,z.strictObject({id:uuid,title:externalInputSchema.shape.title,sourceNote:externalInputSchema.shape.sourceNote,createdAt:z.iso.datetime(),linkStatus:z.literal('BLOCKED')})])
export type ExternalLink = z.infer<typeof externalSchema>

const scopeFor = (actor: TemplateActor) => actor.role==='ADMIN'?'GLOBAL':'PERSONAL'
const baseFor = (actor: TemplateActor) => '/' + actor.role.toLowerCase() + '/test-templates'
const headers = (actor: TemplateActor) => ({[actor.role==='ADMIN'?'X-Expected-Admin-Id':'X-Expected-Psychologist-Id']:uuid.parse(actor.id)})
const endpoint = (actor: TemplateActor,path:string,options:RequestInit={}) => request(baseFor(actor)+path,{...options,headers:headers(actor)})
const inputOptions = (method:'POST'|'PATCH',body:unknown) => ({method,body:JSON.stringify(body)})
function checkDraft(actor: TemplateActor,data:unknown,templateId?:string):DraftTemplate {
  const d=decode(z.strictObject({draft:draftSchema}),data).draft
  if(d.scope!==scopeFor(actor)||(templateId&&d.templateId!==templateId))throw new ProtocolError()
  return d
}
function checkPublished(actor:TemplateActor,data:unknown,templateId?:string,versionId?:string,mine=false):PublishedTemplate {
  const t=decode(z.strictObject({template:templateSchema}),data).template
  if((actor.role==='ADMIN'||mine)&&t.scope!==scopeFor(actor))throw new ProtocolError()
  if(templateId&&t.templateId!==templateId||versionId&&t.versionId!==versionId||actor.role==='PSYCHOLOGIST'&&t.scope==='GLOBAL'&&t.scoringPlan!==undefined)throw new ProtocolError()
  return t
}
function decodePage<S extends z.ZodType>(schema:S,data:unknown,page:number,limit:number,key:(item:z.infer<S>)=>string){
  const result=decode(z.strictObject({items:z.array(schema),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}),data)
  if(result.page!==page||result.limit!==limit||result.items.length>limit||
     (result.items.length>0&&result.total<(page-1)*limit+result.items.length)||
     new Set(result.items.map(key)).size!==result.items.length)throw new ProtocolError()
  return result
}
const params=(page:number,limit:number)=>'?'+new URLSearchParams({page:String(page),limit:String(limit)})
export async function getPublishedTemplates(actor:TemplateActor,page:number,signal?:AbortSignal) {
  const result=decodePage(templateSummary,await endpoint(actor,params(page,TEMPLATE_LIMIT),{signal}),page,TEMPLATE_LIMIT,t=>t.templateId)
  if(actor.role==='ADMIN'&&result.items.some(t=>t.scope!=='GLOBAL'))throw new ProtocolError()
  return result
}
export async function getDraftTemplates(actor:TemplateActor,page:number,signal?:AbortSignal) {
  const result=decodePage(draftSummary,await endpoint(actor,'/drafts'+params(page,TEMPLATE_LIMIT),{signal}),page,TEMPLATE_LIMIT,d=>d.templateId)
  if(result.items.some(d=>d.scope!==scopeFor(actor)))throw new ProtocolError()
  return result
}
export const getTemplateVersion=async(actor:TemplateActor,versionId:string,signal?:AbortSignal)=>
  checkPublished(actor,await endpoint(actor,'/versions/'+uuid.parse(versionId),{signal}),undefined,versionId)
export const getTemplateDraft=async(actor:TemplateActor,templateId:string,signal?:AbortSignal)=>
  checkDraft(actor,await endpoint(actor,'/'+uuid.parse(templateId)+'/draft',{signal}),templateId)
export async function createDraft(actor:TemplateActor,copyAllowed=false){
  const d=checkDraft(actor,await endpoint(actor,'/drafts',inputOptions('POST',actor.role==='ADMIN'?{copyAllowed}:{})))
  if(d.revision!==1||d.baseVersionId!==null||d.sourceVersionId!==null)throw new ProtocolError()
  return d
}
export async function startDraft(actor:TemplateActor,templateId:string,expectedVersionId:string){
  const d=checkDraft(actor,await endpoint(actor,'/'+uuid.parse(templateId)+'/draft',inputOptions('POST',{expectedVersionId:uuid.parse(expectedVersionId)})),templateId)
  // Reopening the same published base allocates a new monotonic lifetime revision.
  if(d.baseVersionId!==expectedVersionId)throw new ProtocolError()
  return d
}
export async function saveDraft(actor:TemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null,content:DraftContent){
  const d=checkDraft(actor,await endpoint(actor,'/'+uuid.parse(templateId)+'/draft',inputOptions('PATCH',draftSaveSchema.parse({expectedRevision,expectedBaseVersionId,...content}))),templateId)
  if(d.revision!==expectedRevision+1||d.baseVersionId!==expectedBaseVersionId)throw new ProtocolError()
  return d
}
export async function publishDraft(actor:TemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null,confirmScoringCopyAllowed?:true){
  return checkPublished(actor,await endpoint(actor,'/'+uuid.parse(templateId)+'/draft/publish',inputOptions('POST',{expectedRevision:z.int().min(1).max(2_147_483_647).parse(expectedRevision),expectedBaseVersionId:uuid.nullable().parse(expectedBaseVersionId),...(confirmScoringCopyAllowed===true?{confirmScoringCopyAllowed:true}:{})})),templateId,undefined,true)
}
const draftDeleteInputSchema=z.strictObject({expectedRevision:z.int().min(1).max(2_147_483_647),expectedBaseVersionId:uuid.nullable()})
const draftDeleteReceiptSchema=z.strictObject({templateId:uuid,deletedRevision:z.int().min(1).max(2_147_483_647),baseVersionId:uuid.nullable(),deleted:z.literal(true)})
export type DraftDeleteReceipt=z.infer<typeof draftDeleteReceiptSchema>
export async function deleteDraft(actor:TemplateActor,templateId:string,expectedRevision:number,expectedBaseVersionId:string|null,signal?:AbortSignal):Promise<DraftDeleteReceipt>{
  const id=uuid.parse(templateId),body=draftDeleteInputSchema.parse({expectedRevision,expectedBaseVersionId})
  const receipt=decode(draftDeleteReceiptSchema,await endpoint(actor,'/'+id+'/draft',{method:'DELETE',body:JSON.stringify(body),signal,redirect:'error',referrerPolicy:'no-referrer'}))
  if(receipt.templateId!==id||receipt.deletedRevision!==body.expectedRevision||receipt.baseVersionId!==body.expectedBaseVersionId)throw new ProtocolError()
  return receipt
}
export {previewScoring,verifyTemplateActor} from './api/scoringApi.ts'
export async function copyTemplate(actor:TemplateActor,versionId:string){
  if(actor.role!=='PSYCHOLOGIST')throw new Error('Copy requires psychologist')
  const d=checkDraft(actor,await endpoint(actor,'/versions/'+uuid.parse(versionId)+'/copy',inputOptions('POST',{})))
  if(d.sourceVersionId!==versionId||d.revision!==1||d.baseVersionId!==null)throw new ProtocolError()
  return d
}
export async function changeCopyPolicy(actor:TemplateActor,templateId:string,copyAllowed:boolean){
  if(actor.role!=='ADMIN')throw new Error('Policy requires admin')
  const result=decode(z.strictObject({templateId:uuid,copyAllowed:z.boolean()}),await endpoint(actor,'/'+uuid.parse(templateId)+'/copy-policy',inputOptions('PATCH',{copyAllowed})))
  if(result.templateId!==templateId||result.copyAllowed!==copyAllowed)throw new ProtocolError()
  return result
}
const externalPath='/psychologist/external-test-links'
export async function getExternalLinks(actor:TemplateActor,page:number,signal?:AbortSignal){
  if(actor.role!=='PSYCHOLOGIST')throw new Error('External links require psychologist')
  return decodePage(externalSchema,await request(externalPath+params(page,TEMPLATE_LIMIT),{signal,headers:headers(actor)}),page,TEMPLATE_LIMIT,link=>link.id)
}
export async function createExternalLink(actor:TemplateActor,input:ExternalInput){
  if(actor.role!=='PSYCHOLOGIST')throw new Error('External links require psychologist')
  return decode(z.strictObject({link:availableExternalSchema}),await request(externalPath,{...inputOptions('POST',externalInputSchema.parse(input)),headers:headers(actor)})).link
}
export const templateKey=(actor:TemplateActor)=>[actor.role.toLowerCase(),'test-templates',actor.id] as const
export type ListKind='published'|'drafts'|'external'
export function templateListOptions(actor:TemplateActor,kind:ListKind,page:number,epoch=0){
  return queryOptions({
    queryKey:[...templateKey(actor),'list',kind,page,epoch],
    queryFn:async({signal})=>{
      if(kind==='drafts')return {kind:'drafts' as const,...await getDraftTemplates(actor,page,signal)}
      if(kind==='external')return {kind:'external' as const,...await getExternalLinks(actor,page,signal)}
      return {kind:'published' as const,...await getPublishedTemplates(actor,page,signal)}
    },
    gcTime:0,staleTime:0,retry:false,refetchOnMount:'always',refetchOnWindowFocus:false,networkMode:'always',
  })
}
