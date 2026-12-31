import type {AutoLockMode,UnlockedState} from '../../../entities/psychologist-lock/model/schemas.ts'
export const ACTIVITY_THROTTLE=15_000
/** Align the server civil deadline to monotonic browser time, anchored conservatively to request start. */
export function deadlineFromServer(status:UnlockedState,requestStarted:number):number|null {
 if(status.idleDeadline===null)return null
 return requestStarted+Math.max(0,Date.parse(status.idleDeadline)-Date.parse(status.serverNow))
}
/** Local timer only conceals and triggers authoritative server recheck; it can never unlock. */
export function checkDelay(mode:AutoLockMode,deadline:number|null,now:number):number {
 if(mode==='OFF'||deadline===null)return 30_000
 return Math.max(1000,Math.min(15_000,deadline-now))
}
export function shouldReportActivity(mode:AutoLockMode,deadline:number|null,now:number,lastSent:number):boolean{
 if(mode==='OFF'||deadline===null)return false
 return now-lastSent>=ACTIVITY_THROTTLE||deadline-now<=ACTIVITY_THROTTLE+5000
}
