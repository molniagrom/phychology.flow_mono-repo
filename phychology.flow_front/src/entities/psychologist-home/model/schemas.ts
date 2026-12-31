import {z} from 'zod'
const id=z.uuid()
const title=z.string().min(1).max(200).refine(s=>s===s.trim()&&!s.includes('\u0000'))
const pseudonym=z.string().min(1).max(60).refine(s=>s===s.trim()&&!/[\p{Cc}\p{Cf}]/u.test(s))
const count=z.int().nonnegative()
const client=z.strictObject({cardId:id,number:z.int().positive(),pseudonym,protocolTitle:title,stageTitle:title})
export const dashboardAssignmentSchema=z.strictObject({assignmentId:id,cardId:id,pseudonym,title,kind:z.enum(['BUILT_IN','EXTERNAL']),mode:z.enum(['single','calendar','afterCompletion']),availability:z.enum(['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','PAUSED','COMPLETED','ENDED_WITH_MISSES','FINISHED']),finishedAt:z.iso.datetime().optional(),completed:z.int().min(0).max(60).nullable(),total:z.int().min(1).max(60),nextPlannedDate:z.iso.date().nullable(),linkOnly:z.boolean()}).refine(a=>{
 if(a.mode==='single'?a.total!==1:a.total<2)return false
 if(a.kind==='EXTERNAL'&&a.mode!=='single')return false
 if((a.availability==='FINISHED')!==(a.finishedAt!==undefined))return false
 if(a.availability==='FINISHED')return !a.linkOnly&&a.completed!==null&&a.completed<a.total&&a.nextPlannedDate===null
 if(a.linkOnly)return a.kind==='EXTERNAL'&&a.completed===null&&a.nextPlannedDate!==null&&a.availability!=='COMPLETED'&&a.availability!=='ENDED_WITH_MISSES'&&a.availability!=='PAUSED'
 if(a.completed===null||a.completed>a.total)return false
 if(a.availability==='COMPLETED')return a.completed===a.total&&a.nextPlannedDate===null
 if(a.availability==='ENDED_WITH_MISSES')return a.mode==='calendar'&&a.completed<a.total&&a.nextPlannedDate===null
 return a.completed<a.total&&a.nextPlannedDate!==null&&(a.availability!=='PAUSED'||a.mode==='calendar')
})
export const dashboardMetricsSchema=z.strictObject({linkedClients:count,assignments:count,completedPassages:count,activeInvitations:count})
export const psychologistHomeSchema=z.strictObject({
 metrics:dashboardMetricsSchema,
 clients:z.array(client).max(4),recentAssignments:z.array(dashboardAssignmentSchema).max(4),
}).refine(d=>d.clients.length<=d.metrics.linkedClients&&d.recentAssignments.length<=d.metrics.assignments&&d.metrics.completedPassages<=d.metrics.assignments*60&&new Set(d.clients.map(c=>c.cardId)).size===d.clients.length&&new Set(d.recentAssignments.map(a=>a.assignmentId)).size===d.recentAssignments.length)
export type PsychologistHome=z.infer<typeof psychologistHomeSchema>
export type DashboardAssignment=z.infer<typeof dashboardAssignmentSchema>
export const DASHBOARD_ASSIGNMENT_LIMIT=20
export const dashboardAssignmentPageSchema=z.strictObject({items:z.array(dashboardAssignmentSchema).max(50),page:z.int().min(1).max(10000),limit:z.int().min(1).max(50),total:count}).refine(p=>p.items.length===Math.max(0,Math.min(p.limit,p.total-(p.page-1)*p.limit))&&new Set(p.items.map(a=>a.assignmentId)).size===p.items.length)
export type DashboardAssignmentPage=z.infer<typeof dashboardAssignmentPageSchema>
export const dashboardAnalyticsSchema=z.strictObject({
 metrics:dashboardMetricsSchema,
 assignmentProgress:z.strictObject({noRecordedCompletion:count,partiallyCompleted:count,fullyCompleted:count,linkOnly:count}),
 passages:z.strictObject({builtIn:count,external:count}),
 history:z.strictObject({manualBuiltIn:count,manualExternal:count,importedBuiltIn:count,importedExternal:count}),
}).refine(d=>Object.values(d.assignmentProgress).reduce((sum,v)=>sum+v,0)===d.metrics.assignments&&d.passages.builtIn+d.passages.external===d.metrics.completedPassages&&d.metrics.completedPassages<=d.metrics.assignments*60)
export type DashboardAnalytics=z.infer<typeof dashboardAnalyticsSchema>
export const dashboardAssignmentLastPage=(total:number,limit=DASHBOARD_ASSIGNMENT_LIMIT)=>Math.max(1,Math.min(10000,Math.ceil(total/limit)))
