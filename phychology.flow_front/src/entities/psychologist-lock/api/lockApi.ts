import {z} from 'zod'
import {request} from '../../../shared/api/http.ts'
import {decode} from '../../../shared/api/validation.ts'
import {lockStateSchema,lockPreferenceSchema,lockPreferenceUpdateSchema,unlockInputSchema,type AutoLockMode} from '../model/schemas.ts'
const actor=z.uuid()
const options=(signal?:AbortSignal,actorId?:string):RequestInit=>({signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(10_000)]),redirect:'error',referrerPolicy:'no-referrer',headers:actorId?{'X-Expected-Psychologist-Id':actor.parse(actorId)}:undefined})
export async function getLockState(signal?:AbortSignal,actorId?:string){return decode(lockStateSchema,await request('/auth/lock-state',options(signal,actorId)))}
async function action(path:'/auth/lock'|'/auth/activity',actorId:string,signal?:AbortSignal){return decode(lockStateSchema,await request(path,{...options(signal,actorId),method:'POST',body:'{}'}))}
export const lockSession=(actorId:string,signal?:AbortSignal)=>action('/auth/lock',actorId,signal)
export const reportActivity=(actorId:string,signal?:AbortSignal)=>action('/auth/activity',actorId,signal)
export async function unlockSession(lockChallenge:string,password:string,signal?:AbortSignal){return decode(lockStateSchema,await request('/auth/unlock',{...options(signal),method:'POST',body:JSON.stringify(unlockInputSchema.parse({lockChallenge,password}))}))}
export async function getLockPreference(actorId:string,signal?:AbortSignal){return decode(lockPreferenceSchema,await request('/psychologist/settings',options(signal,actorId)))}
export async function saveLockPreference(actorId:string,expectedRevision:number,autoLockMode:AutoLockMode,signal?:AbortSignal){return decode(lockPreferenceSchema,await request('/psychologist/settings',{...options(signal,actorId),method:'PATCH',body:JSON.stringify(lockPreferenceUpdateSchema.parse({expectedRevision,autoLockMode}))}))}
