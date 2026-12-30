import type {Language} from '@/shared/i18n'
import {manualResultsCopy} from '../model/copy'
import {useHistoricalRelease} from '../model/useHistoricalRelease'
export function HistoricalRelease({scope,recordId,source='MANUAL_HISTORY',language,refresh,accessBoundary}:{scope:{actorId:string;cardId:string};recordId:string;source?:'MANUAL_HISTORY'|'EXTERNAL_HISTORY';language:Language;refresh:()=>void;accessBoundary:()=>void}){
 const copy=manualResultsCopy[language],model=useHistoricalRelease(scope,recordId,source,refresh,accessBoundary)
 if(model.state==='retired')return null
 return <div className="manual-results-actions">
  {model.state==='idle'&&<button type="button" className="button button-outline" onClick={model.confirm}>{copy.release}</button>}
  {(model.state==='confirm'||model.state==='saving')&&<div className="manual-results-confirm"><p>{copy.releaseConfirm}</p><button type="button" className="button button-gold" disabled={model.state==='saving'} onClick={()=>void model.release()}>{copy.confirmRelease}</button><button type="button" className="button button-outline" disabled={model.state==='saving'} onClick={model.cancel}>{copy.cancel}</button></div>}
  {(model.state==='uncertain'||model.state==='failed')&&<div className="manual-results-confirm"><p role="alert">{model.state==='uncertain'?copy.releaseUnknown:copy.releaseFailed}</p><button type="button" className="button button-outline" onClick={model.refresh}>{copy.check}</button></div>}
 </div>
}