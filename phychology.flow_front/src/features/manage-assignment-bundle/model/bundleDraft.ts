import {assignmentCreateInputSchema,availableVisibility,type AssignmentCreateInput} from '@/entities/assignment'
export type BundleCandidate=
 |{kind:'BUILT_IN';id:string;versionId:string;title:string;versionNumber:number;templateKind:'SCORED'|'UNSCORED'}
 |{kind:'EXTERNAL';id:string;versionId:string;title:string;versionNumber:number;domain:string}
 |{kind:'PERSONAL_LINK';id:string;title:string;url:string;sourceNote:string}
export type BundleRow={id:string;source:BundleCandidate;firstDate:string;timeZone:string;earlyOpeningDays:string;resultVisibility:string}
export type BundleField=Exclude<keyof BundleRow,'id'|'source'>
export const candidateKey=(c:BundleCandidate)=>c.kind+':'+('versionId'in c?c.versionId:c.id)
export const createRow=(source:BundleCandidate):BundleRow=>({id:crypto.randomUUID(),source,firstDate:'',timeZone:'',earlyOpeningDays:'0',resultVisibility:''})
export function buildBundleRow(row:BundleRow):AssignmentCreateInput|null{
 const source=row.source
 if(source.kind==='BUILT_IN'&&!availableVisibility(source.templateKind,row.resultVisibility))return null
 const input=assignmentCreateInputSchema.safeParse({clientRequestId:row.id,schedule:{mode:'single',total:1,firstDate:row.firstDate,timeZone:row.timeZone,earlyOpeningDays:row.earlyOpeningDays.trim()===''?-1:Number(row.earlyOpeningDays)},
 source:source.kind==='BUILT_IN'?{kind:'BUILT_IN',versionId:source.versionId,resultVisibility:row.resultVisibility}:source.kind==='EXTERNAL'?{kind:'EXTERNAL',catalogVersionId:source.versionId}:{kind:'EXTERNAL',title:source.title,url:source.url,sourceNote:source.sourceNote}})
 return input.success?input.data:null
}
