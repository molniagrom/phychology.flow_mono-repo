import type {Pool,PoolClient} from 'pg'
import {clientIdentityRepository} from '../client-identity/client-identity.repository.js'
import {resultQueries} from '../test-attempts/result.repository.js'
import {resultSnapshot} from '../test-attempts/result.schemas.js'
import {runAttemptTransaction} from '../test-attempts/attempt.repository.js'
import {isSessionToken,hashSessionToken} from '../auth/session.js'
import type {AssignmentPage} from '../test-assignments/assignment.schemas.js'
import {historyQueries} from './history.repository.js'

export class HistoryError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'UNAUTHENTICATED'|'SESSION_CHANGED'){super(code)}
}
export function historyService(db:PoolClient){
  const queries=historyQueries(db),identity=clientIdentityRepository(db),results=resultQueries(db)
  async function list(scope:Parameters<typeof queries.page>[0],page:AssignmentPage){
    const data=await queries.page(scope,page)
    if(!data.allowed)throw new HistoryError('NOT_FOUND')
    const items=data.items.map(({kind,visibility,released,snapshot,...row})=>{
      const base={...row,submittedAt:new Date(row.submittedAt).toISOString()}
      if(kind==='UNSCORED')return {...base,result:{status:'UNSCORED' as const}}
      const decoded=resultSnapshot.safeParse(snapshot)
      if(!decoded.success||visibility==='FULL')throw new HistoryError('NOT_FOUND')
      return {...base,result:{status:'SCORED' as const,scales:decoded.data.scales,...('owner' in scope?{visibility,released}:{})}}
    })
    return {items,page:page.page,limit:page.limit,total:data.total}
  }
  return {
    async psych(token:unknown,owner:string,cardId:string,page:AssignmentPage){
      if(!isSessionToken(token)||!await results.psychSessionActive(owner,hashSessionToken(token)))throw new HistoryError('UNAUTHENTICATED')
      return list({owner,cardId},page)
    },
    async client(token:unknown,expected:string|undefined,membershipId:string,page:AssignmentPage){
      const actor=await identity.authorizeAssignmentAccess(token,expected)
      if('failure' in actor)throw new HistoryError(actor.failure==='UNAUTHENTICATED'?'UNAUTHENTICATED':'SESSION_CHANGED')
      return list({clientId:actor.id,membershipId},page)
    }
  }
}
export type HistoryService=ReturnType<typeof historyService>
export function withHistoryTransaction<T>(pool:Pool,work:(service:HistoryService)=>Promise<T>):Promise<T>{
  return runAttemptTransaction(pool,db=>work(historyService(db)))
}