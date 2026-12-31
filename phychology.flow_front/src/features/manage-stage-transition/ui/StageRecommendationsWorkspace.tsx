import type {PublishedProtocol} from '@/entities/protocol'
import type {Language} from '@/shared/i18n'
import {useStageRecommendations} from '../model/useStageRecommendations'
import {StageRecommendationsEditor} from './StageRecommendationsEditor'
export function StageRecommendationsWorkspace({actorId,protocol,verified,language,accessBoundary,close}:{actorId:string;protocol:PublishedProtocol;verified:boolean;language:Language;accessBoundary:()=>void;close:()=>void}){
 const model=useStageRecommendations(actorId,protocol,verified,accessBoundary,close)
 return <StageRecommendationsEditor language={language} protocolTitle={verified?protocol.title:''} protocolVersionNumber={protocol.versionNumber} stages={verified?protocol.stages:[]} {...model}/>
}
