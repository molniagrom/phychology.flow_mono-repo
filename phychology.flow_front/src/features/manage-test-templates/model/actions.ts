import type { TemplateCopy } from './templateCopy'
export type ActionFailure='invalid'|'forbidden'|'unavailable'|'conflict'|'draftExists'|'uncertain'|'failed'|'sessionChanged'|'loadFailed'
export type ActionResult<T>={ok:true;value:T}|{ok:false;reason:ActionFailure}
export function errorCopy(copy:TemplateCopy,reason:ActionFailure){
 switch(reason){
  case 'invalid':return copy.invalidDraft
  case 'forbidden':return copy.forbidden
  case 'unavailable':return copy.unavailable
  case 'conflict':return copy.conflict
  case 'draftExists':return copy.draftExists
  case 'uncertain':return copy.uncertain
  case 'sessionChanged':return copy.sessionChanged
  case 'loadFailed':return copy.loadError
  default:return copy.failed
 }
}
