import type {RefObject} from 'react'
import type {DeleteTarget} from '../model/useTemplateWorkspace'
import type {TemplateCopy} from '../model/templateCopy'
export function DeleteDraftConfirmation({target:deleteTarget,copy,writeBusy,busy,ready,cancelRef:deleteCancel,cancel:cancelDelete,confirm:confirmDelete}:{target:DeleteTarget;copy:TemplateCopy;writeBusy:boolean;busy:boolean;ready:boolean;cancelRef:RefObject<HTMLButtonElement|null>;cancel:()=>void;confirm:()=>Promise<void>}){
 return <section className="test-templates-panel" aria-labelledby="delete-draft-heading" aria-busy={writeBusy} onKeyDown={event=>{if(event.key==='Escape'&&!writeBusy){event.preventDefault();cancelDelete()}}}>
   <h2 id="delete-draft-heading">{copy.confirmDeleteDraft}</h2>
   <p><strong>{deleteTarget.title||copy.untitled}</strong> · {copy.revision} {deleteTarget.revision}</p>
   <p>{copy.deleteDraftNote}</p>
   <p className="test-templates-muted">{deleteTarget.baseVersionId===null?copy.deleteUnpublishedNote:copy.deletePublishedNote}</p>
   <div className="test-templates-actions">
    <button ref={deleteCancel} type="button" className="button button-outline" disabled={writeBusy} onClick={cancelDelete}>{copy.cancelDelete}</button>
    <button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>void confirmDelete()}>{writeBusy?copy.deleteWorking:copy.deleteDraft}</button>
   </div>
  </section>
}
