/** Neutral same-document signal, never carries credentials, actor or private data. */
export const PSYCHOLOGIST_LOCK_NOTICE='phychology-psychologist-session-locked'
export function announcePsychologistLock(path:string,status:number,code:string){
 if(status===423&&code==='SESSION_LOCKED'&&(path.startsWith('/psychologist/')||path==='/auth/me'||path==='/auth/activity'||path==='/auth/lock')&&typeof window!=='undefined')window.dispatchEvent(new Event(PSYCHOLOGIST_LOCK_NOTICE))
}
