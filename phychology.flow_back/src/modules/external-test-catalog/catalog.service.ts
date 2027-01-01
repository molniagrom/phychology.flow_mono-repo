import {createHash,randomUUID} from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import {authorizePsychSession} from '../auth/psych-lock.service.js'
import {hashSessionToken,isSessionToken} from '../auth/session.js'
import {AuthError} from '../auth/auth.errors.js'
import {runAssignmentTransaction} from '../test-assignments/assignment.repository.js'
import {catalogQueries} from './catalog.repository.js'
import {versionDto,cardDto,blockDto} from './catalog.dto.js'
import {savedTestService} from './saved-test.service.js'
import {lockExternalUrl,externalUrlBlocked} from './url-block.js'
import type {CatalogQuery,DraftInput,PatchInput,StartInput,PublishInput,ArchiveInput,BlockInput,ReleaseInput} from './catalog.schemas.js'
const missing=()=>new AuthError(404,'NOT_FOUND','Catalog item unavailable')
const conflict=()=>new AuthError(409,'CATALOG_CONFLICT','Catalog changed; refresh')
const blocked=()=>new AuthError(409,'EXTERNAL_URL_BLOCKED','External URL blocked')
const duplicate=()=>new AuthError(409,'CATALOG_URL_DUPLICATE','External URL already published')
export function externalCatalogService(db:PoolClient){
  const repo=catalogQueries(db)
  async function admin(token:unknown,owner:string){if(!isSessionToken(token)||!await repo.authorizeAdmin(owner,hashSessionToken(token)))throw new AuthError(401,'UNAUTHENTICATED','Authentication required')}
  async function card(id:string,lock=false){const row=await repo.card(id,lock);if(!row)throw missing();return row}
  async function draft(id:string){const row=await repo.draft(id);if(!row)throw missing();return row}
  async function mutate<T>(token:unknown,owner:string,operation:string,target:string|null,input:{clientRequestId:string},work:()=>Promise<T>):Promise<T>{
    await admin(token,owner)
    await repo.lockReceipt(owner,input.clientRequestId)
    const digest=createHash('sha256').update(JSON.stringify([operation,target,input])).digest('hex'),existing=await repo.receipt(owner,input.clientRequestId)
    if(existing){
      if(existing.digest!==digest)throw conflict()
      const response=existing.response as {card?:{version?:{url?:string;availability?:string}}}
      // Admin sees stored URL as operator text; recheck current block state on a replay.
      if(response.card?.version?.url)response.card.version.availability=await externalUrlBlocked(db,response.card.version.url)?'BLOCKED':'AVAILABLE'
      return response as T
    }
    const result=await work();await repo.saveReceipt(owner,input.clientRequestId,digest,result);return result
  }
  async function safeUrl(url:string){await lockExternalUrl(db,url);if(await externalUrlBlocked(db,url))throw blocked()}
  return {
    async listAdmin(token:unknown,owner:string,q:CatalogQuery){await admin(token,owner);const result=await repo.listAdmin(q);return {...result,items:result.items.map(cardDto)}},
    async getDraft(token:unknown,owner:string,id:string){await admin(token,owner);return {draft:await draft(id)}},
    createDraft(token:unknown,owner:string,input:DraftInput){return mutate(token,owner,'createDraft',null,input,async()=>{
      const id=randomUUID();await repo.createCard(id,owner);return {draft:(await repo.createDraft(id,null,input))!}
    })},
    patchDraft(token:unknown,owner:string,id:string,input:PatchInput){return mutate(token,owner,'patchDraft',id,input,async()=>{
      await card(id,true);const previous=await draft(id);if(previous.baseVersionId!==input.expectedBaseVersionId)throw conflict();const result=await repo.patchDraft(id,input);if(!result)throw conflict();return {draft:result}
    })},
    startDraft(token:unknown,owner:string,id:string,input:StartInput){return mutate(token,owner,'startDraft',id,input,async()=>{
      const row=await card(id,true);if(!row.version||row.currentVersionId!==input.expectedVersionId||row.hasDraft)throw conflict()
      return {draft:(await repo.createDraft(id,input.expectedVersionId,row.version))!}
    })},
    publish(token:unknown,owner:string,id:string,input:PublishInput){return mutate(token,owner,'publish',id,input,async()=>{
      const row=await card(id,true),d=await draft(id)
      if(d.revision!==input.expectedRevision||d.baseVersionId!==input.expectedBaseVersionId||row.currentVersionId!==d.baseVersionId||row.revision>=2147483647)throw conflict()
      for(const url of [...new Set([d.url,...(row.version?[row.version.url]:[])])].sort())await lockExternalUrl(db,url)
      if(await externalUrlBlocked(db,d.url))throw blocked()
      if(await repo.duplicate(id,d.url))throw duplicate()
      await repo.publish(id,randomUUID(),owner,(row.version?.versionNumber??0)+1,d)
      return {card:cardDto(await card(id))}
    })},
    archive(token:unknown,owner:string,id:string,input:ArchiveInput){return mutate(token,owner,'archive',id,input,async()=>{
      const row=await card(id,true);if(row.status!=='ACTIVE'||row.revision!==input.expectedRevision||!row.version)throw conflict()
      await lockExternalUrl(db,row.version.url);await repo.archive(id);return {card:cardDto(await card(id))}
    })},
    async listBlocks(token:unknown,owner:string,q:CatalogQuery){await admin(token,owner);const result=await repo.listBlocks(q);return {...result,items:result.items.map(blockDto)}},
    block(token:unknown,owner:string,input:BlockInput){return mutate(token,owner,'block',null,input,async()=>{
      await lockExternalUrl(db,input.url);if(await externalUrlBlocked(db,input.url))throw conflict()
      return {block:blockDto(await repo.block(randomUUID(),owner,input.url,input.reason))}
    })},
    release(token:unknown,owner:string,id:string,input:ReleaseInput){return mutate(token,owner,'release',id,input,async()=>{
      const existing=await repo.getBlock(id);if(!existing)throw missing();await lockExternalUrl(db,existing.url)
      const result=await repo.release(id,owner,input.expectedRevision);if(!result)throw conflict();return {block:blockDto(result)}
    })},
    async listPsych(token:unknown,owner:string,q:CatalogQuery){await authorizePsychSession(db,token,owner);const result=await repo.listPsych(q);return {...result,items:result.items.map(v=>versionDto(v,false))}},
    async versionPsych(token:unknown,owner:string,id:string){await authorizePsychSession(db,token,owner);const row=await repo.activeVersion(id);if(!row)throw missing();return {item:versionDto(row,false)}},
    ...savedTestService(db),
    async assignmentVersion(versionId:string){const row=await repo.activeVersion(versionId,true);if(!row)throw missing();await safeUrl(row.url);return row}
  }
}
export type ExternalCatalogService=ReturnType<typeof externalCatalogService>
export function withExternalCatalogTransaction<T>(pool:Pool,work:(service:ExternalCatalogService)=>Promise<T>){return runAssignmentTransaction(pool,db=>work(externalCatalogService(db)))}
