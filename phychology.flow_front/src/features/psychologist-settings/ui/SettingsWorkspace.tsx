import type {Language} from '@/shared/i18n'
import {useSettingsWorkspace} from '../model/useSettingsWorkspace'
import {PsychologistSettings} from './PsychologistSettings'
type Props={language:Language;onSignOut:()=>void;signOutPending:boolean;signOutError:boolean}
export function SettingsWorkspace(props:Props){
 const local=useSettingsWorkspace(props.language)
 return <PsychologistSettings {...props} {...local}/>
}
