import {createHash,randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {stageTransitionQueries} from '../client-cards/stage-transition.repository.js'
import {lockExternalUrl} from '../external-test-catalog/url-block.js'
import {assignmentQueries,type AssignmentRow} from './assignment.repository.js'
import {AssignmentError} from './assignment.errors.js'
import {bundleQueries,type SourceIdentity} from './bundle.repository.js'
import type {BundleInput} from './bundle.schemas.js'
import type {AssignmentCreateInput} from './assignment.schemas.js'
import {storedSchedule} from '../therapy-domain/series-row.js'
import {seriesState} from '../therapy-domain/series-state.js'

const conflict=()=>new AssignmentError('ASSIGNMENT_CONFLICT')
const invalid=()=>new AssignmentError('VALIDATION_ERROR')
function active(row:AssignmentRow){
  if(row.finishedAt)return false
  if(row.kind==='EXTERNAL')return !row.externalCompleted
  return seriesState(storedSchedule(row),row.today,row.occurrences,row).nextOccurrenceId!==null
}
export function bundleService(db:PoolClient,create:(owner:string,cardId:string,input:AssignmentCreateInput)=>Promise<{created:boolean;assignment:{id:string}|undefined}>){
  const repo=bundleQueries(db),assignments=assignmentQueries(db),stages=stageTransitionQueries(db)
  return {
    async createBundle(owner:string,cardId:string,input:BundleInput){
      const card=await stages.card(owner,cardId,true);if(!card)throw new AssignmentError('NOT_FOUND')
      const digest=createHash('sha256').update(JSON.stringify(['assignment-bundle-v1',owner,cardId,input])).digest('hex')
      const old=await repo.replay(owner,cardId,input.clientRequestId)
      if(old){if(old.digest!==digest||old.assignmentIds.length!==input.items.length||new Set(old.assignmentIds).size!==old.assignmentIds.length)throw conflict()
        return {created:false,receipt:{batchId:old.batchId,assignmentIds:old.assignmentIds}}}
      if(card.stageRevision!==input.expectedStageRevision)throw conflict()
      const builtinIds=input.items.flatMap(item=>item.source.kind==='BUILT_IN'?[item.source.versionId]:[])
      const catalogIds=input.items.flatMap(item=>item.source.kind==='EXTERNAL'&&'catalogVersionId' in item.source?[item.source.catalogVersionId]:[])
      const templates=await repo.templateIdentities(owner,builtinIds),catalogs=await repo.lockCatalogVersions(catalogIds)
      if(templates.length!==new Set(builtinIds).size)throw new AssignmentError('NOT_FOUND')
      if(catalogs.length!==new Set(catalogIds).size)throw new AssignmentError('CATALOG_CONFLICT')
      const identities:SourceIdentity[]=input.items.map(({source})=>source.kind==='BUILT_IN'
        ?{templateId:templates.find(t=>t.versionId===source.versionId)!.templateId,catalogId:null,url:null}
        :'catalogVersionId' in source?{templateId:null,catalogId:catalogs.find(c=>c.versionId===source.catalogVersionId)!.catalogId,url:catalogs.find(c=>c.versionId===source.catalogVersionId)!.url}
          :{templateId:null,catalogId:null,url:source.url})
      const templateKeys=identities.flatMap(i=>i.templateId?[i.templateId]:[]),catalogKeys=identities.flatMap(i=>i.catalogId?[i.catalogId]:[]),urls=identities.flatMap(i=>i.url?[i.url]:[])
      for(const keys of [templateKeys,catalogKeys,urls])if(new Set(keys).size!==keys.length)throw invalid()
      for(const url of [...new Set(urls)].sort())await lockExternalUrl(db,url)
      // Card lock serializes new assignments, transitions and attempts for this card.
      for(const item of input.items)if(await assignments.findByRequest(owner,cardId,item.clientRequestId))throw conflict()
      const matches=await repo.matchingAssignments(owner,cardId,templateKeys,catalogKeys,urls)
      if(matches.length>200)throw conflict()
      for(const match of matches){const row=await assignments.findOwnedAssignment(owner,cardId,match.id);if(row&&active(row))throw conflict()}
      const assignmentIds:string[]=[]
      for(const item of input.items){const result=await create(owner,cardId,item);if(!result.created||!result.assignment)throw conflict();assignmentIds.push(result.assignment.id)}
      const receipt={batchId:randomUUID(),assignmentIds}
      await repo.insert(owner,cardId,input.clientRequestId,card.stageRevision,digest,receipt)
      return {created:true,receipt}
    },
  }
}
