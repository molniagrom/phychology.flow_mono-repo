import {useSyncExternalStore} from 'react'
export type Theme = 'light'|'dark'
const storageKey = 'phychology-flow-theme'
const changeEvent = 'phychology-flow-theme-change'
function snapshot():Theme {return document.documentElement.dataset.theme==='dark'?'dark':'light'}
function subscribe(update:()=>void){
 const storage=(event:StorageEvent)=>{
  if(event.key!==storageKey&&event.key!==null)return
  document.documentElement.dataset.theme=event.newValue==='dark'?'dark':'light'
  update()
 }
 window.addEventListener(changeEvent,update)
 window.addEventListener('storage',storage)
 return()=>{window.removeEventListener(changeEvent,update);window.removeEventListener('storage',storage)}
}
export function applyTheme(theme:Theme){
 document.documentElement.dataset.theme=theme
 try{localStorage.setItem(storageKey,theme)}catch{/* The current session remains usable without storage. */}
 window.dispatchEvent(new Event(changeEvent))
}
export function useTheme():Theme{return useSyncExternalStore(subscribe,snapshot,()=> 'light')}
