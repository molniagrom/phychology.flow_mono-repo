import type {Language} from '@/shared/i18n'
import type {StageScope} from '../model/stageTransitionAccess'
import {useStageTransition} from '../model/useStageTransition'
import {StageTransitionView} from './StageTransitionView'
export function StageTransitionWorkspace({scope,language,cardNumber,verified,close,accessBoundary}:{scope:StageScope;language:Language;cardNumber:number;verified:boolean;close:()=>void;accessBoundary:()=>void}){
 const model=useStageTransition({scope,verified,accessBoundary,close})
 return <StageTransitionView language={language} cardNumber={cardNumber} {...model}/>
}
