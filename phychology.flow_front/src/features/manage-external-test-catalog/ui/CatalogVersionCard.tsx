import type {CatalogVersion,PublicCatalogVersion} from '@/entities/external-test-catalog'
import type {CatalogCopy} from '../model/copy'
export function VersionCard({item,copy,admin=false}:{item:CatalogVersion|PublicCatalogVersion;copy:CatalogCopy;admin?:boolean}){
 const safe=item.availability==='AVAILABLE'&&'url'in item&&item.url
 return <><div className="catalog-cover" aria-hidden="true">◇</div><span className="catalog-muted">{copy.external} · {copy.version} {item.versionNumber}</span>
 <h3>{safe?<a className="catalog-title-link" href={safe} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{item.title}</a>:item.title}</h3>
 {safe?<p className="catalog-muted">{new URL(safe).hostname}</p>:<p role="status">{copy.blocked}</p>}
 {admin&&'url'in item&&item.url&&<p className="catalog-muted">{item.url}</p>}
 {item.sourceNote&&<p>{item.sourceNote}</p>}</>
}
