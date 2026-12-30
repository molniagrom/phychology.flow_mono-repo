import {useEffect,useRef,useState} from 'react'
import type {DraftTemplate,PreviewResult,SyntheticAnswer} from '@/entities/test-template'
import type {ActionResult} from './actions'
export type PreviewRequest=(revision:number,baseVersionId:string|null,answers:SyntheticAnswer[],signal:AbortSignal)=>Promise<ActionResult<PreviewResult>>
export function useScoringPreview(draft:DraftTemplate,ready:boolean,run:PreviewRequest){
 const [fields,setFields]=useState<Record<string,string>>({}),[result,setResult]=useState<PreviewResult|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false)
 const request=useRef<AbortController|null>(null)
 useEffect(()=>{
  const retire=()=>{request.current?.abort();request.current=null;setFields({});setResult(null);setError(false);setBusy(false)}
  document.addEventListener('visibilitychange',retire);window.addEventListener('pagehide',retire);window.addEventListener('focus',retire);window.addEventListener('pageshow',retire)
  return ()=>{request.current?.abort();document.removeEventListener('visibilitychange',retire);window.removeEventListener('pagehide',retire);window.removeEventListener('focus',retire);window.removeEventListener('pageshow',retire)}
 },[])
 function change(id:string,value:string){request.current?.abort();request.current=null;setBusy(false);setResult(null);setError(false);setFields(f=>({...f,[id]:value}))}
 async function submit(){
  if(!ready||request.current||document.hidden)return
  const answers:SyntheticAnswer[]=[]
  for(const q of draft.questions){
   const raw=fields[q.id]
   if(raw===undefined||raw.trim()==='')continue
   const v=Number(raw)
   if(q.type==='TEXT')continue
   if(!Number.isFinite(v)||q.type==='NUMBER'&&(v< -1000000||v>1000000||q.min!==null&&v<q.min||q.max!==null&&v>q.max)||q.type==='SINGLE_CHOICE'&&(!Number.isInteger(v)||v<0||v>=q.options.length)){setError(true);return}
   answers.push({questionId:q.id,type:q.type,value:v})
  }
  const controller=new AbortController();request.current=controller;setBusy(true);setResult(null);setError(false)
  try{
   const r=await run(draft.revision,draft.baseVersionId,answers,controller.signal)
   if(request.current!==controller||controller.signal.aborted||document.hidden)return
   if(r.ok){const plan=draft.scoringPlan;const result=r.value;if(!plan||result.kind!=='SCORED'||result.scales.length!==plan.scales.length||result.scales.some((s,i)=>s.scaleId!==plan.scales[i].id||s.aggregation!==plan.scales[i].aggregation||s.missingQuestionIds.some(id=>!plan.scales[i].terms.some(t=>t.questionId===id))))setError(true);else setResult(result)}
   else setError(true)
  }catch{if(request.current===controller&&!controller.signal.aborted)setError(true)}
  finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 return {fields,result,error,busy,change,submit}
}