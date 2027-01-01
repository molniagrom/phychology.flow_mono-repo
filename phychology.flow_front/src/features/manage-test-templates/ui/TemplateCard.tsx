import type {ReactNode} from 'react'
import type {DraftSummary,PublishedSummary} from '@/entities/test-template'
import type {TemplateCopy} from '../model/templateCopy'
export function TemplateCard({item,copy,children}:{item:DraftSummary|PublishedSummary;copy:TemplateCopy;children:ReactNode}){
 return <li className="test-templates-card"><div className="test-templates-card-heading"><h3>{item.title||copy.untitled}</h3><span className="test-templates-badge">{item.scope==='GLOBAL'?copy.globalLabel:copy.personalLabel}</span></div>
   <p className="test-templates-meta">{'versionNumber'in item?copy.version+' '+item.versionNumber:copy.revision+' '+item.revision} · {copy.count}: {item.questionCount} · {item.kind==='SCORED'?copy.scored:copy.unscored}</p>
   {item.author&&<p>{item.author}</p>}{item.scope==='GLOBAL'&&<p className="test-templates-muted">{item.copyAllowed?copy.copyAllowed:copy.copyDenied}</p>}
   {item.sourceVersionId&&<p className="test-templates-muted">{copy.source}</p>}
   <div className="test-templates-actions">{children}</div>
 </li>
}
