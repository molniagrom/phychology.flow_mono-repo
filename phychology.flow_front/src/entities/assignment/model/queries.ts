import {queryOptions} from '@tanstack/react-query'
import {clientCardsKey} from '../../client-card/index.ts'
import {getPsychAssignments} from '../api/assignmentApi.ts'

export const assignmentsKey=(actorId:string,cardId:string)=>[...clientCardsKey(actorId),'assignments',cardId] as const
export const assignmentsOptions=(actorId:string,cardId:string,page:number,epoch=0)=>queryOptions({
 queryKey:[...assignmentsKey(actorId,cardId),page,epoch],queryFn:({signal})=>getPsychAssignments(actorId,cardId,page,signal),
 gcTime:0,staleTime:0,retry:false,refetchOnMount:'always',refetchOnWindowFocus:false,networkMode:'always',
})
