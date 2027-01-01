import {useState} from 'react'
import {catalogContentSchema} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
import type {useExternalCatalog} from '../model/useExternalCatalog'
type Model=Pick<ReturnType<typeof useExternalCatalog>,'write'>
const button='button button-outline',primary='button button-gold'
export function BlockForm({model,copy,disabled}:{model:Model;copy:CatalogCopy;disabled:boolean}){
 const [url,setUrl]=useState(''),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[invalid,setInvalid]=useState(false)
 const valid=catalogContentSchema.shape.url.safeParse(url).success&&reason.trim().length>0&&reason.length<=200&&!/[\p{Cc}\p{Cf}]/u.test(reason)
 return <form className="catalog-panel" onSubmit={e=>{e.preventDefault();if(!valid){setInvalid(true);return}setConfirm(true);setInvalid(false)}}><h3>{copy.block}</h3><label>{copy.url}<input type="url" maxLength={2048} required value={url} disabled={disabled||confirm} onChange={e=>setUrl(e.target.value)}/></label><label>{copy.blockReason}<input maxLength={200} required value={reason} disabled={disabled||confirm} onChange={e=>setReason(e.target.value)}/></label>{invalid&&<p role="alert" className="catalog-error">{copy.invalid}</p>}{confirm?<div className="catalog-warning"><p>{copy.confirmBlock}</p><p>{url}</p><div className="catalog-actions"><button className={primary} type="button" disabled={disabled} onClick={()=>{setConfirm(false);model.write({kind:'BLOCK',input:{clientRequestId:crypto.randomUUID(),url,reason}})}}>{copy.confirm}</button><button className={button} type="button" disabled={disabled} onClick={()=>setConfirm(false)}>{copy.cancel}</button></div></div>:<button className={primary} type="submit" disabled={disabled}>{copy.block}</button>}</form>
}
