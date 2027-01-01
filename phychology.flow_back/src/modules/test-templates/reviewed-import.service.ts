import {createHash,randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {AuthError} from '../auth/auth.errors.js'
import {publicationContent,reviewedImportSchema,type ReviewedImportInput,type DraftContent} from './test-template.schemas.js'
import type {TestTemplateDraft} from './test-template.repository.js'
import {reviewedImportQueries,type ImportActor} from './reviewed-import.repository.js'
export function reviewedImportService(client:PoolClient,createDraft:(actor:ImportActor,content:DraftContent)=>Promise<TestTemplateDraft>){
  const queries=reviewedImportQueries(client)
  return async (actor:ImportActor,input:ReviewedImportInput)=>{
    const parsed=reviewedImportSchema.safeParse(input)
    if(!parsed.success)throw new AuthError(422,'VALIDATION_ERROR','Invalid reviewed import')
    const {clientRequestId,confirmed,...fields}=parsed.data
    const content=publicationContent(fields);if(!content)throw new AuthError(422,'VALIDATION_ERROR','Incomplete reviewed import')
    const digest=createHash('sha256').update(JSON.stringify(['reviewed-test-import-v1',actor.role,actor.id,confirmed,content])).digest('hex')
    // A single transaction lock for the actor/request, including no prior row.
    await queries.lock(actor,clientRequestId)
    const existing=await queries.find(actor,clientRequestId)
    if(existing){
      if(existing.digest!==digest)throw new AuthError(409,'IMPORT_CONFLICT','Import request changed')
      return {created:false,receipt:{status:'REPLAY' as const,templateId:existing.templateId,draftRevision:existing.createdRevision,draft:null}}
    }
    const draft=await createDraft(actor,content)
    await queries.insert(randomUUID(),actor,clientRequestId,digest,draft.templateId,draft.revision)
    return {created:true,receipt:{status:'CREATED' as const,templateId:draft.templateId,draftRevision:draft.revision,draft}}
  }
}
