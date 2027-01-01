import type {CatalogMutation} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
import type {useExternalCatalog} from '../model/useExternalCatalog'
import {VersionCard} from './CatalogVersionCard'
import {SavedItem} from './SavedReferenceCard'
type Model=ReturnType<typeof useExternalCatalog>
type Props={data:NonNullable<Model['data']>;copy:CatalogCopy;model:Pick<Model,'write'|'openDraft'>;disabled:boolean;confirming:boolean;editorOpen:boolean;confirm:(value:{message:string;op:CatalogMutation})=>void}
const button='button button-outline'
export function CatalogList({data,copy,model,disabled,confirming,editorOpen,confirm}:Props){
 return <>
{!data.items.length?<p>{copy.empty}</p>:<ul className="catalog-grid">{data.items.map(row=>{
  if('savedAt'in row)return <SavedItem row={row} key={row.kind+':'+row.id} copy={copy} model={model} disabled={disabled}/>
  if('blockedAt'in row)return <li className="catalog-card" key={row.id}><p>{row.url}</p><p>{row.reason}</p><p>{row.releasedAt?copy.released:copy.blocked}</p>{!row.releasedAt&&<button className={button} type="button" disabled={disabled||confirming} onClick={()=>confirm({message:copy.confirmRelease+' · '+row.url,op:{kind:'RELEASE',id:row.id,input:{clientRequestId:crypto.randomUUID(),expectedRevision:row.revision}}})}>{copy.release}</button>}</li>
  if('status'in row)return <li className="catalog-card" key={row.id}>{row.version?<VersionCard item={row.version} copy={copy} admin/>:<h3>{row.draftTitle??copy.draft}</h3>}{row.hasDraft&&row.version&&<p>{copy.draft}: {row.draftTitle}</p>}<p>{row.status==='ACTIVE'?copy.active:row.status==='ARCHIVED'?copy.archived:copy.draft}</p><div className="catalog-actions">
   {row.hasDraft?<button className={button} type="button" disabled={disabled||confirming||editorOpen} onClick={()=>void model.openDraft(row.id)}>{copy.openDraft}</button>:row.currentVersionId&&<button className={button} type="button" disabled={disabled||confirming||editorOpen} onClick={()=>model.write({kind:'START',id:row.id,input:{clientRequestId:crypto.randomUUID(),expectedVersionId:row.currentVersionId!}})}>{copy.edit}</button>}
   {row.status==='ACTIVE'&&<button className={button} type="button" disabled={disabled||confirming||editorOpen} onClick={()=>confirm({message:copy.confirmArchive+' · '+(row.version?.title??''),op:{kind:'ARCHIVE',id:row.id,input:{clientRequestId:crypto.randomUUID(),expectedRevision:row.revision}}})}>{copy.archive}</button>}</div></li>
  return <li className="catalog-card" key={row.id}><VersionCard item={row} copy={copy}/>{row.availability==='AVAILABLE'&&<button type="button" className={button} disabled={disabled} onClick={()=>model.write({kind:'SAVED',savedKind:'EXTERNAL',id:row.id,save:true})}>{copy.add}</button>}</li>
 })}</ul>}
</>}
