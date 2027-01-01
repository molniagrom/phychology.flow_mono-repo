import type {Language} from '@/shared/i18n'
import {AssignmentBundleView} from './AssignmentBundleView'
import {useAssignmentBundle} from '../model/useAssignmentBundle'
export function AssignmentBundleWorkspace({actorId,cardId,language,verified,close,accessBoundary,onCommitted}:{actorId:string;cardId:string;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void;onCommitted:()=>void}){
 const vm=useAssignmentBundle(actorId,cardId,verified,accessBoundary,close,onCommitted)
 return <AssignmentBundleView language={language} vm={vm}/>
}
