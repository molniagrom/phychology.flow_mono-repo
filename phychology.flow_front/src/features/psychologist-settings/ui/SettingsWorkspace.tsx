import type {Language} from '@/shared/i18n'
import {useSettingsWorkspace} from '../model/useSettingsWorkspace'
import {useLockPreferences} from '../model/useLockPreferences'
import {PsychologistSettings} from './PsychologistSettings'
type Props={actorId:string;language:Language;onSignOut:()=>void;signOutPending:boolean;signOutError:boolean;onRequestLock:()=>void;onAccessChanged:()=>void;onStatusChanged:()=>void}
export function SettingsWorkspace({actorId,onAccessChanged,onStatusChanged,...props}:Props){
 const local=useSettingsWorkspace(props.language)
 const lockSettings=useLockPreferences(actorId,onAccessChanged,onStatusChanged)
 return <PsychologistSettings {...props} {...local} lockSettings={lockSettings}/>
}
