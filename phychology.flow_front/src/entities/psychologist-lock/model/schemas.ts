import {z} from 'zod'
export const autoLockModeSchema=z.enum(['OFF','MIN_1','MIN_3','MIN_5','MIN_10','MIN_15'])
export type AutoLockMode=z.infer<typeof autoLockModeSchema>
const iso=z.iso.datetime({offset:true})
const challenge=z.string().min(1).max(1024)
export const lockStateSchema=z.discriminatedUnion('state',[
 z.object({state:z.literal('UNLOCKED'),serverNow:iso,mode:autoLockModeSchema,lockedAt:z.null(),idleDeadline:iso.nullable(),lockChallenge:z.null()}).strict(),
 z.object({state:z.literal('LOCKED'),serverNow:iso,mode:autoLockModeSchema,lockedAt:iso.nullable(),idleDeadline:z.null(),lockChallenge:challenge}).strict()
]).refine(v=>v.state==='LOCKED'||(v.mode==='OFF')===(v.idleDeadline===null))
export type LockState=z.infer<typeof lockStateSchema>
export type UnlockedState=Extract<LockState,{state:'UNLOCKED'}>
export const lockPreferenceSchema=z.object({autoLockMode:autoLockModeSchema,revision:z.number().int().min(1)}).strict()
export type LockPreference=z.infer<typeof lockPreferenceSchema>
export const lockPreferenceUpdateSchema=z.object({expectedRevision:z.number().int().min(1),autoLockMode:autoLockModeSchema}).strict()
export const unlockInputSchema=z.object({lockChallenge:challenge,password:z.string().min(1).max(128)}).strict()
