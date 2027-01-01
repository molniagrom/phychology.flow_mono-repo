import type {PublicCatalogVersion} from '@/entities/external-test-catalog'
import type {Language} from '@/shared/i18n'
import {catalogCopy} from '@/features/manage-external-test-catalog/model/copy'
type Props={language:Language;sourceLabel:string;mode:'DIRECT'|'CATALOG'|'SAVED';changeMode:(mode:string)=>void;disabled:boolean;methodEditing:boolean;items:PublicCatalogVersion[]|undefined;versionId:string;selectVersion:(id:string)=>void;selected:PublicCatalogVersion|undefined}
export function ExternalAssignmentCatalogPicker({language,sourceLabel,mode,changeMode,disabled,methodEditing,items,versionId,selectVersion,selected}:Props){
 const copy=catalogCopy[language]
 return <>
  <label className="assignments-field">{sourceLabel}<select value={mode} disabled={disabled||methodEditing} onChange={e=>changeMode(e.target.value)}><option value="DIRECT">{copy.direct}</option><option value="CATALOG">{copy.select}</option><option value="SAVED">{copy.savedSelect}</option></select></label>
  {mode!=='DIRECT'&&<>
   <label className="assignments-field">{copy.choose}<select value={versionId} required disabled={disabled||!items} onChange={e=>selectVersion(e.target.value)}><option value="">{copy.choose}</option>{items?.map(x=><option key={x.versionId} value={x.versionId} disabled={x.availability!=='AVAILABLE'}>{copy.version} {x.versionNumber} · {x.title}{x.availability==='BLOCKED'?' · '+copy.blocked:''}</option>)}</select></label>
   {mode==='SAVED'&&<p className="assignments-muted">{copy.savedHint}</p>}
   {selected&&'url' in selected&&<p className="assignments-muted">{selected.title} · {new URL(selected.url).hostname}</p>}
  </>}
 </>
}
