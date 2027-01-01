import type {Language} from '@/shared/i18n'
import type {IntakeScope} from '@/entities/intake'
import {useIntake} from '../model/useIntake'
import {IntakeView} from './IntakeView'
type Props={scope:IntakeScope;language:Language;verified:boolean;close:()=>void;accessBoundary:()=>void}
function VerifiedIntake({scope,language,close,accessBoundary}:Props){
 const model=useIntake(scope,true,accessBoundary)
 return <IntakeView role={scope.role} language={language} {...model} onClose={close}/>
}
export function IntakeWorkspace(props:Props){
 const {scope,verified,language,close}=props
 if(!verified)return <IntakeView role={scope.role} language={language} state="retired" data={null} answers={null} position={1} busy={false} dirty={false} feedback={null} onAnswer={()=>{}} onPosition={()=>{}} onSave={()=>{}} onSubmit={()=>{}} onReload={props.accessBoundary} onClose={close}/>
 return <VerifiedIntake key={scope.role+':'+scope.actorId+':'+(scope.role==='CLIENT'?scope.membershipId:scope.cardId)} {...props}/>
}