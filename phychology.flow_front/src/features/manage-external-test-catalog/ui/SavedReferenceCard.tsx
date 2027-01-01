import type {SavedReference} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
import type {useExternalCatalog} from '../model/useExternalCatalog'
import {VersionCard} from './CatalogVersionCard'
type Model=Pick<ReturnType<typeof useExternalCatalog>,'write'>
const button='button button-outline'
export function SavedItem({row,copy,model,disabled}:{row:SavedReference;copy:CatalogCopy;model:Model;disabled:boolean}){
 return <li className="catalog-card">{row.kind==='EXTERNAL'&&row.item?<VersionCard item={row.item} copy={copy}/>:<><h3>{row.item?.title??copy.unavailable}</h3>{row.kind==='BUILT_IN'&&row.item&&<p>{copy.built} · {copy.version} {row.item.versionNumber}</p>}</>}
 {row.availability!=='AVAILABLE'&&<p>{copy.unavailable}</p>}<button className={button} type="button" disabled={disabled} onClick={()=>model.write({kind:'SAVED',savedKind:row.kind,id:row.id,save:false})}>{copy.remove}</button></li>
}
