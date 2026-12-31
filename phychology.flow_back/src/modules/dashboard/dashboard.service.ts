import type {Pool,PoolClient} from 'pg'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {hashSessionToken,isSessionToken} from '../auth/session.js'
import {resultQueries} from '../test-attempts/result.repository.js'
import {runAssignmentTransaction} from '../test-assignments/assignment.repository.js'
import {seriesState} from '../therapy-domain/series-state.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {dashboardQueries,type DashboardAssignmentRow} from './dashboard.repository.js'
export class DashboardError extends Error{constructor(){super('UNAUTHENTICATED')}}
function preview(row:DashboardAssignmentRow){
  const linkOnly=row.kind==='EXTERNAL'&&!row.externalMethodVersionId
  const summary=seriesState(storedSchedule(row),row.today,row.occurrences,row)
  const next=summary.items.find(item=>item.id===summary.nextOccurrenceId)
  const completed=linkOnly?null:row.kind==='EXTERNAL'?(row.externalCompleted?1:0):summary.completed
  if(next&&!['NOT_YET_OPEN','AVAILABLE_EARLY','AVAILABLE','PAUSED'].includes(next.status))throw new Error('Invalid next dashboard occurrence')
  const availability=row.finishedAt?'FINISHED' as const:completed===row.total?'COMPLETED' as const:next?next.status as 'NOT_YET_OPEN'|'AVAILABLE_EARLY'|'AVAILABLE'|'PAUSED':'ENDED_WITH_MISSES' as const
  return {assignmentId:row.assignmentId,cardId:row.cardId,pseudonym:row.pseudonym,title:row.title,kind:row.kind,mode:row.mode,availability,
    ...(summary.finishedAt?{finishedAt:summary.finishedAt}:{}),completed,total:row.total,nextPlannedDate:completed===row.total?null:next?.plannedDate??null,linkOnly}
}
export function dashboardService(db:PoolClient){
  const queries=dashboardQueries(db)
  async function authorize(token:unknown,owner:string){
    if(!isSessionToken(token)||!await resultQueries(db).psychSessionActive(owner,hashSessionToken(token)))throw new DashboardError()
  }
  return {
    async summary(token:unknown,owner:string){
      await authorize(token,owner)
      const result=await queries.summary(owner)
      return {...result,recentAssignments:result.recentAssignments.map(preview)}
    },
    async assignments(token:unknown,owner:string,page:AssignmentPage){
      await authorize(token,owner)
      const result=await queries.assignments(owner,page)
      return {...result,items:result.items.map(preview)}
    },
    async analytics(token:unknown,owner:string){
      await authorize(token,owner)
      return queries.analytics(owner)
    }
  }
}
export type DashboardService=ReturnType<typeof dashboardService>
export function withDashboardTransaction<T>(pool:Pool,work:(service:DashboardService)=>Promise<T>){
  return runAssignmentTransaction(pool,db=>work(dashboardService(db)))
}
