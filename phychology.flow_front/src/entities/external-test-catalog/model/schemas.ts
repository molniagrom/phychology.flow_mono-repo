import {z} from 'zod'
import {externalInputSchema} from '../../test-template/index.ts'
export const catalogId=z.uuid(),catalogRevision=z.int().positive().max(2147483647)
const stamp=z.iso.datetime(),cover=z.literal('DEFAULT')
const title=z.string().trim().min(1).max(200).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s))
const note=z.string().max(500).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s))
const url=externalInputSchema.shape.url.transform(s=>new URL(s).href)
export const catalogContentSchema=z.strictObject({title,url,sourceNote:note})
export type CatalogContent=z.infer<typeof catalogContentSchema>
const meta={id:catalogId,versionId:catalogId,versionNumber:catalogRevision,title,sourceNote:note,publishedAt:stamp,coverKey:cover}
export const catalogVersionSchema=z.union([
 z.strictObject({...meta,availability:z.literal('AVAILABLE'),url}),
 z.strictObject({...meta,availability:z.literal('BLOCKED'),url:url.optional()})
])
export const publicCatalogVersionSchema=z.union([z.strictObject({...meta,availability:z.literal('AVAILABLE'),url}),z.strictObject({...meta,availability:z.literal('BLOCKED')})])
export const adminCardSchema=z.strictObject({id:catalogId,status:z.enum(['DRAFT','ACTIVE','ARCHIVED']),hasDraft:z.boolean(),draftTitle:title.nullable(),revision:catalogRevision,currentVersionId:catalogId.nullable(),version:catalogVersionSchema.nullable()}).refine(c=>c.hasDraft===(c.draftTitle!==null)&&(c.status==='DRAFT')===(c.version===null)).refine(c=>c.version!==null?c.currentVersionId===c.version.versionId&&c.id===c.version.id:c.currentVersionId===null)
export const catalogDraftSchema=catalogContentSchema.extend({id:catalogId,revision:catalogRevision,baseVersionId:catalogId.nullable(),coverKey:cover})
export const catalogBlockSchema=z.strictObject({id:catalogId,url,reason:z.string().min(1).max(200).refine(s=>!/[\p{Cc}\p{Cf}]/u.test(s)),revision:catalogRevision,blockedAt:stamp,releasedAt:stamp.nullable()})
export type AdminCatalogCard=z.infer<typeof adminCardSchema>
export type CatalogVersion=z.infer<typeof catalogVersionSchema>
export type PublicCatalogVersion=z.infer<typeof publicCatalogVersionSchema>
export type CatalogDraft=z.infer<typeof catalogDraftSchema>
export type CatalogBlock=z.infer<typeof catalogBlockSchema>
export const CATALOG_LIMIT=20
export const catalogPageSchema=<T extends z.ZodType>(item:T)=>z.strictObject({items:z.array(item),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:z.int().nonnegative()}).refine(p=>p.items.length<=p.limit&&(p.items.length===0||p.total>=(p.page-1)*p.limit+p.items.length))

const builtSummary=z.strictObject({templateId:catalogId,scope:z.literal('GLOBAL'),sourceVersionId:catalogId.nullable(),copyAllowed:z.boolean(),kind:z.enum(['UNSCORED','SCORED']),title:z.string().min(1).max(200),author:z.string().max(200),versionId:catalogId,versionNumber:catalogRevision,publishedAt:stamp,questionCount:z.int().min(1).max(60)})
const savedBase={id:catalogId,savedAt:stamp,availability:z.enum(['AVAILABLE','UNAVAILABLE','BLOCKED'])}
export const savedReferenceSchema=z.discriminatedUnion('kind',[
 z.strictObject({...savedBase,kind:z.literal('BUILT_IN'),item:builtSummary.nullable()}).refine(x=>x.availability==='AVAILABLE'?x.item?.templateId===x.id:x.availability==='UNAVAILABLE'&&x.item===null),
 z.strictObject({...savedBase,kind:z.literal('EXTERNAL'),item:publicCatalogVersionSchema.nullable()}).refine(x=>x.availability==='AVAILABLE'?x.item?.id===x.id&&x.item.availability==='AVAILABLE':x.availability==='BLOCKED'?x.item?.id===x.id&&x.item.availability==='BLOCKED':x.item===null)
])
export type SavedReference=z.infer<typeof savedReferenceSchema>
