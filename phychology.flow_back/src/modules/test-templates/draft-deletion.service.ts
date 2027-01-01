import type {DeleteDraftInput} from './test-template.schemas.js'

export type DraftDeletionMetadata={revision:number;baseVersionId:string|null}
type DeletedDraftRow={templateId:string;deletedRevision:number;baseVersionId:string|null}
export class DraftDeletionError extends Error{
  constructor(public readonly code:'NOT_FOUND'|'DRAFT_CONFLICT'){super(code)}
}
export type DraftDeletionPorts={
  lock:()=>Promise<string>
  read:(id:string)=>Promise<DraftDeletionMetadata|null>
  remove:(id:string,input:DeleteDraftInput)=>Promise<DeletedDraftRow|undefined>
}
/** Caller supplies the existing actor-scoped transaction and stable template lock. */
export async function deleteSavedDraft(ports:DraftDeletionPorts,expected:DeleteDraftInput){
  const id=await ports.lock()
  const current=await ports.read(id)
  if(!current)throw new DraftDeletionError('NOT_FOUND')
  if(current.revision!==expected.expectedRevision||current.baseVersionId!==expected.expectedBaseVersionId)
    throw new DraftDeletionError('DRAFT_CONFLICT')
  const deleted=await ports.remove(id,expected)
  if(!deleted)throw new DraftDeletionError('DRAFT_CONFLICT')
  return {...deleted,deleted:true as const}
}
