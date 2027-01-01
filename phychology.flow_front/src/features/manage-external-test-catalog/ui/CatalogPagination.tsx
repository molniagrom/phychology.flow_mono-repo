import {CATALOG_LIMIT} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
const button='button button-outline'
export function Pagination({page,total,copy,disabled,change}:{page:number;total:number;copy:CatalogCopy;disabled:boolean;change:(value:number)=>void}){
 const pages=Math.max(1,Math.ceil(total/CATALOG_LIMIT))
 return <div className="catalog-actions"><button className={button} type="button" disabled={disabled||page<=1} onClick={()=>change(page-1)}>{copy.prev}</button><span>{copy.page} {page} / {pages}</span><button className={button} type="button" disabled={disabled||page>=pages} onClick={()=>change(page+1)}>{copy.next}</button></div>
}
