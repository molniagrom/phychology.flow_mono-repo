import {z} from 'zod'
import {request,ProtocolError} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {psychologistHomeSchema,dashboardAssignmentPageSchema,dashboardAnalyticsSchema,DASHBOARD_ASSIGNMENT_LIMIT} from '../model/schemas.ts'
export async function readPsychologistHome(actorId:string,signal?:AbortSignal){
 const exact=z.uuid().parse(actorId)
 return decode(psychologistHomeSchema,await request('/psychologist/dashboard',{signal,headers:{'X-Expected-Psychologist-Id':exact},redirect:'error',referrerPolicy:'no-referrer'}))
}
export async function readDashboardAssignments(actorId:string,page:number,signal?:AbortSignal){
 const exact=z.uuid().parse(actorId),checked=z.int().min(1).max(10000).parse(page),limit=DASHBOARD_ASSIGNMENT_LIMIT
 const result=decode(dashboardAssignmentPageSchema,await request('/psychologist/dashboard/assignments?'+new URLSearchParams({page:String(checked),limit:String(limit)}),{signal,headers:{'X-Expected-Psychologist-Id':exact},redirect:'error',referrerPolicy:'no-referrer'}))
 if(result.page!==checked||result.limit!==limit)throw new ProtocolError()
 return result
}
export async function readDashboardAnalytics(actorId:string,signal?:AbortSignal){
 const exact=z.uuid().parse(actorId)
 return decode(dashboardAnalyticsSchema,await request('/psychologist/dashboard/analytics',{signal,headers:{'X-Expected-Psychologist-Id':exact},redirect:'error',referrerPolicy:'no-referrer'}))
}
