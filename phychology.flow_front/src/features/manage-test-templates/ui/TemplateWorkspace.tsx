import type {TemplateActor,DraftSummary,PublishedSummary,ListKind} from '@/entities/test-template'
import type {Language} from '@/shared/i18n'
import {TemplateEditor} from './TemplateEditor'
import {TemplatePreview} from './TemplatePreview'
import {ScoringEditor} from './ScoringEditor'
import {errorCopy} from '../model/actions'
import {ExternalLinkForm} from './ExternalLinkForm'
import {TemplateCard} from './TemplateCard'
import {DeleteDraftConfirmation} from './DeleteDraftConfirmation'
import {useTemplateWorkspace,accessBoundary} from '../model/useTemplateWorkspace'
import {ExternalCatalogWorkspace} from '@/features/manage-external-test-catalog/ui/ExternalCatalogWorkspace'
import {catalogCopy} from '@/features/manage-external-test-catalog/model/copy'
import {PdfImportWorkspace} from '@/features/import-test-pdf/ui/PdfImportWorkspace'
import {pdfCopy} from '@/features/import-test-pdf/model/copy'
import '../testTemplates.css'
export function TemplateWorkspace({actor,language,verified}:{actor:TemplateActor;language:Language;verified:boolean}){
 const {copy,admin,catalogMode,catalogLocked,setCatalogLocked,pdfOpen,tab,page,setPage,panel,readBusy,selection,notice,failure,unknownWrite,unknownChecked,checking,createAllowed,setCreateAllowed,deleteTarget,deleteIssue,unknownDelete,deleteCancel,heading,panelHeading,list,writeBusy,privacyBlocked,ready,busy,recheck,clearPanel,open,policy,external,save,runPreview,publish,chooseDelete,cancelDelete,confirmDelete,noAction,data,pageCount,showTemplateTab,showCatalog,openPdf,closePdf,acceptPdfDraft,retryList,checkUnknownWrite,acceptUnknownWrite,createEmptyDraft,editTemplate,copySharedTemplate,markPrivateChanged,reloadDraft}=useTemplateWorkspace({actor,language,verified})
 const cardPolicy=(item:DraftSummary|PublishedSummary)=>admin&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>void policy(item.templateId,!item.copyAllowed)}>{item.copyAllowed?copy.denyCopy:copy.allowCopy}</button>
 return <div className="test-templates-workspace">
  <div className="test-templates-heading"><div><h1 ref={heading} tabIndex={-1}>{admin?copy.adminTitle:copy.title}</h1><p className="test-templates-muted">{copy.intro}</p></div></div>
  <div className="test-templates-subnav" role="group" aria-label={copy.title}>
   {(['published','drafts',...(!admin?['external' as const]:[])] as ListKind[]).map(kind=>
    <button type="button" className="button button-outline" key={kind} aria-pressed={!catalogMode&&tab===kind} disabled={pdfOpen||catalogLocked||busy||!!panel||!!deleteTarget||privacyBlocked||unknownWrite} onClick={()=>showTemplateTab(kind)}>{copy[kind]}</button>)}
   {(['catalog',admin?'blocks':'saved'] as const).map(mode=><button type="button" className="button button-outline" key={mode} aria-pressed={catalogMode===mode} disabled={pdfOpen||catalogLocked||busy||!!panel||!!deleteTarget||privacyBlocked||unknownWrite} onClick={()=>showCatalog(mode)}>{catalogCopy[language][mode]}</button>)}
  </div>
  {pdfOpen?<PdfImportWorkspace actor={actor} language={language} verified={!privacyBlocked} accessBoundary={()=>void recheck()} close={closePdf} onCreated={acceptPdfDraft}/>:catalogMode?<ExternalCatalogWorkspace actor={actor} language={language} verified={!privacyBlocked} mode={catalogMode} accessBoundary={()=>void recheck()} onLock={setCatalogLocked}/>:<>
  {!privacyBlocked&&notice&&<p role="status" className="test-templates-status">{notice}</p>}
  {!privacyBlocked&&failure&&<p role="alert" className="test-templates-error">{errorCopy(copy,failure)}</p>}
  {!privacyBlocked&&selection&&failure&&<button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>void open(selection)}>{copy.retry}</button>}
  {!privacyBlocked&&deleteIssue&&<p role="alert" className="test-templates-error">{deleteIssue==='conflict'?copy.deleteConflict:deleteIssue==='checkFailed'?copy.deleteCheckFailed:copy.deleteFailed}</p>}
  {!privacyBlocked&&unknownWrite&&<div className="test-templates-actions"><p role="alert">{unknownDelete?copy.deleteUncertain:copy.uncertain}</p><button type="button" className="button button-outline" disabled={busy} onClick={checkUnknownWrite}>{copy.refresh}</button><button type="button" className="button button-outline" disabled={!ready||busy||!unknownChecked} onClick={acceptUnknownWrite}>{unknownDelete?copy.deleteChecked:copy.confirmChecked}</button></div>}
  {!privacyBlocked&&deleteTarget&&<DeleteDraftConfirmation target={deleteTarget} copy={copy} writeBusy={writeBusy} busy={busy} ready={ready} cancelRef={deleteCancel} cancel={cancelDelete} confirm={confirmDelete}/>}
  {panel&&<div hidden={privacyBlocked}>
    {panel.kind==='draft'?<TemplateEditor key={panel.value.templateId} initial={panel.value} copy={copy} busy={busy} ready={ready}
      save={save} publish={publish} runPreview={runPreview} privateChanged={markPrivateChanged} reload={reloadDraft} close={clearPanel}/>:
     <section className="test-templates-panel"><div className="test-templates-card-heading"><h2 ref={panelHeading} tabIndex={-1}>{panel.value.title}</h2><button type="button" className="button button-outline" onClick={clearPanel}>{copy.close}</button></div>
      <p className="test-templates-meta">{copy.version} {panel.value.versionNumber} · {panel.value.kind==='SCORED'?copy.scored:copy.unscored}</p><p>{panel.value.author}</p><TemplatePreview copy={copy} content={panel.value}/>{panel.value.scoringPlan&&<><ScoringEditor plan={{schemaVersion:1,scales:panel.value.scoringPlan.scales}} questions={panel.value.questions} copy={copy} busy change={()=>{}}/><button type="button" className="button button-outline" disabled={busy||!ready} onClick={()=>editTemplate(panel.value.templateId,panel.value.versionId)}>{copy.edit}</button></>}
     </section>}
   </div>}
  {(list.isPending||list.isFetching||checking||!verified||readBusy)&&<p role="status" className="test-templates-muted">{copy.loading}</p>}
  {verified&&!checking&&list.isError&&!list.isFetching&&<p role="alert" className="test-templates-error">{accessBoundary(list.error)?copy.sessionChanged:copy.loadError}{' '}<button type="button" className="button button-outline" onClick={retryList}>{copy.retry}</button></p>}
  {data&&<>
   {tab!=='external'&&<div className="test-templates-actions">
    {admin&&<label className="test-templates-check"><input type="checkbox" checked={createAllowed} disabled={noAction} onChange={e=>setCreateAllowed(e.currentTarget.checked)}/>{copy.createWithPolicy}</label>}
    <button type="button" className="button button-gold" disabled={noAction} onClick={createEmptyDraft}>{copy.create}</button>
    <button type="button" className="button button-outline" disabled={noAction} onClick={openPdf}>{pdfCopy[language].open}</button>
   </div>}
   {data.kind==='published'&&<div className="test-templates-grid">{(admin?['GLOBAL' as const]:['GLOBAL','PERSONAL'] as const).map(scope=><section className="test-templates-panel" key={scope}>
     <h2>{scope==='GLOBAL'?copy.shared:copy.personal}</h2>
     {data.items.filter(item=>item.scope===scope).length===0?<p>{copy.noItems}</p>:<ul className="test-templates-list">{data.items.filter(item=>item.scope===scope).map(item=><TemplateCard item={item} copy={copy} key={item.templateId}>
      <button type="button" className="button button-outline" disabled={noAction} onClick={()=>void open({kind:'published',id:item.versionId})}>{copy.open}</button>
      {((admin&&item.kind==='UNSCORED')||item.scope==='PERSONAL')&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>editTemplate(item.templateId,item.versionId)}>{copy.edit}</button>}
      {!admin&&item.scope==='GLOBAL'&&item.copyAllowed&&<button type="button" className="button button-outline" disabled={noAction} onClick={()=>copySharedTemplate(item.versionId)}>{copy.copy}</button>}
      {cardPolicy(item)}
     </TemplateCard>)}</ul>}
   </section>)}</div>}
   {data.kind==='drafts'&&<section className="test-templates-panel"><h2>{copy.drafts}</h2>{!data.items.length?<p>{copy.noItems}</p>:<ul className="test-templates-list">
    {data.items.map(item=><TemplateCard item={item} copy={copy} key={item.templateId}><button type="button" className="button button-outline" disabled={noAction} onClick={()=>void open({kind:'draft',id:item.templateId})}>{copy.open}</button><button type="button" className="button button-outline" disabled={noAction} onClick={event=>chooseDelete(item,event.currentTarget)}>{copy.deleteDraft}</button>{cardPolicy(item)}</TemplateCard>)}
   </ul>}</section>}
   {data.kind==='external'&&<><ExternalLinkForm copy={copy} busy={busy} ready={!noAction} save={external}/>
    <section className="test-templates-panel"><h2>{copy.external}</h2>{!data.items.length?<p>{copy.noItems}</p>:<ul className="test-templates-list">{data.items.map(link=><li key={link.id} className="test-templates-card">
      <h3>{link.title}</h3>{link.sourceNote&&<p>{link.sourceNote}</p>}
      {'url' in link?<><p className="test-templates-meta">{link.url}</p><a href={link.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{copy.openLink}</a></>:<p role="status">{catalogCopy[language].blocked}</p>}
    </li>)}</ul>}</section>
   </>}
   <div className="test-templates-pagination" role="group" aria-label={copy.page}><span>{copy.total}: {data.total}</span><button type="button" className="button button-outline" disabled={page===1||busy||!!panel||!!deleteTarget||unknownWrite} onClick={()=>setPage(p=>Math.max(1,p-1))}>{copy.previous}</button><span>{copy.page} {page} / {Math.max(pageCount,page)}</span><button type="button" className="button button-outline" disabled={page>=pageCount||busy||!!panel||!!deleteTarget||unknownWrite} onClick={()=>setPage(p=>p+1)}>{copy.next}</button></div>
  </>}
  </>}
 </div>
}
