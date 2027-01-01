import {assignmentInputSchema,type AssignmentInput} from '../../../entities/assignment/model/schemas.ts'
import {recommendationInputSchema,type RecommendationSource,type RecommendationInput} from '../../../entities/stage-transition/model/recommendationSchemas.ts'
export type CatalogKind='BUILT_IN'|'EXTERNAL'
export type CatalogItem={kind:CatalogKind;versionId:string;title:string;versionNumber:number;templateKind?:'SCORED'|'UNSCORED'}
export type CatalogDetails={title:string;url:string;sourceNote:string}
export type CatalogVM={kind:CatalogKind;page:number;total:number;items:CatalogItem[];status:'loading'|'ready'|'error';onKindChange:(kind:CatalogKind)=>void;onPageChange:(page:number)=>void;onRetry:()=>void;onAdd:(versionId:string,details?:CatalogDetails)=>boolean}
export const sourceKey=(source:RecommendationSource)=>source.kind==='BUILT_IN'?'BUILT_IN:'+source.versionId:'EXTERNAL:'+source.methodVersionId
export const sourceVersion=(source:RecommendationSource)=>source.kind==='BUILT_IN'?source.versionId:source.methodVersionId
export const isBlockedRecommendation=(source:RecommendationSource)=>source.kind==='EXTERNAL'&&'linkStatus'in source
export function sourceInput(source:RecommendationSource):RecommendationInput {
 return recommendationInputSchema.parse(source.kind==='BUILT_IN'?{kind:source.kind,versionId:source.versionId}:{kind:source.kind,methodVersionId:source.methodVersionId,title:source.title,url:'url' in source?source.url:undefined,sourceNote:source.sourceNote})
}
export function catalogSource(item:CatalogItem,details?:CatalogDetails):RecommendationSource|null{
 if(item.kind==='BUILT_IN'&&item.templateKind)return {kind:item.kind,versionId:item.versionId,title:item.title,versionNumber:item.versionNumber,templateKind:item.templateKind}
 if(item.kind!=='EXTERNAL'||!details)return null
 const check=recommendationInputSchema.safeParse({kind:'EXTERNAL',methodVersionId:item.versionId,...details})
 return check.success&&check.data.kind==='EXTERNAL'?{...check.data,versionNumber:item.versionNumber}:null
}
export type TransitionDraftRow={id:string;source:RecommendationSource;firstDate:string;timeZone:string;earlyOpeningDays:string;total:string;mode:string;intervalDays:string;missedPolicy:string;resultVisibility:string}
export type TransitionDraftField=Exclude<keyof TransitionDraftRow,'id'|'source'>
export type ResolutionAction='CONTINUE'|'FINISH_AND_NEW'
export function createDraftRow(source:RecommendationSource):TransitionDraftRow{
 return {id:crypto.randomUUID(),source,firstDate:'',timeZone:'',earlyOpeningDays:'',total:source.kind==='EXTERNAL'?'1':'',mode:'',intervalDays:'',missedPolicy:'',resultVisibility:''}
}
export function rowInput(row:TransitionDraftRow):AssignmentInput|null{
 if(isBlockedRecommendation(row.source))return null
 const n=(s:string)=>s.trim()===''?NaN:Number(s)
 const total=row.source.kind==='EXTERNAL'?1:n(row.total)
 const common={firstDate:row.firstDate,timeZone:row.timeZone,earlyOpeningDays:n(row.earlyOpeningDays),total}
 const schedule=total===1?{...common,mode:'single'}:row.mode==='calendar'?{...common,mode:'calendar',intervalDays:n(row.intervalDays),missedPolicy:row.missedPolicy}:{...common,mode:row.mode,intervalDays:n(row.intervalDays)}
 const source=row.source.kind==='BUILT_IN'?{kind:'BUILT_IN',versionId:row.source.versionId,resultVisibility:row.resultVisibility}:sourceInput(row.source)
 if(row.source.kind==='BUILT_IN'&&row.resultVisibility!=='AFTER_REVIEW'&&row.resultVisibility!==(row.source.templateKind==='SCORED'?'SCORES_ONLY':'FULL'))return null
 const result=assignmentInputSchema.safeParse({clientRequestId:row.id,schedule,source})
 return result.success?result.data:null
}
