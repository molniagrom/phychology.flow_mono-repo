import {Icon} from '@/shared/ui'
import type {Language} from '@/shared/i18n'
import {lockCopy,settingsCopy} from '../model/copy'
import type {AutoLockMode} from '@/entities/psychologist-lock/model/schemas'
import './psychologistSettings.css'

type Theme='light'|'dark'
type LockSettingsProps={
 state:'loading'|'ready'|'saving'|'error'
 mode:AutoLockMode|null
 draft:AutoLockMode|null
 dirty:boolean
 error:'load'|'conflict'|'save'|null
 onModeChange:(mode:AutoLockMode)=>void
 onSave:()=>void
 onRetry:()=>void
}
type SettingsProps={
 onRequestLock:()=>void
 lockSettings:LockSettingsProps
 language:Language
 theme:Theme
 onThemeChange:(theme:Theme)=>void
 onLanguageChange:(language:Language)=>void
 onSignOut:()=>void
 signOutPending:boolean
 signOutError:boolean
}

export function PsychologistSettings({language,theme,onThemeChange,onLanguageChange,onSignOut,signOutPending,signOutError,onRequestLock,lockSettings}:SettingsProps){
 const copy=settingsCopy[language]
 const lock=lockCopy[language]
 const labels:Record<AutoLockMode,string>={OFF:lock.off,MIN_1:lock.min1,MIN_3:lock.min3,MIN_5:lock.min5,MIN_10:lock.min10,MIN_15:lock.min15}
 const lockError=lockSettings.error==='load'?lock.loadError:lockSettings.error==='conflict'?lock.conflictError:lockSettings.error==='save'?lock.saveError:null
 const modeReady=lockSettings.state==='ready'&&lockSettings.mode!==null&&lockSettings.draft!==null
 return <section className="psychologist-settings">
  <div className="dashboard-welcome">
   <div><h1>{copy.title}</h1><p>{copy.intro}</p></div>
  </div>
  <div className="psychologist-settings-grid">
   <section className="dashboard-card psychologist-settings-card" aria-labelledby="settings-account-heading">
    <h2 id="settings-account-heading">{copy.account}</h2>
    <div className="psychologist-settings-identity">
     <span className="dashboard-tile gold" aria-hidden="true"><Icon name="user"/></span>
     <dl><div><dt>{copy.role}</dt><dd>{copy.psychologist}</dd></div></dl>
    </div>
    <p className="psychologist-settings-note">{copy.accountNote}</p>
   </section>
   <section className="dashboard-card psychologist-settings-card" aria-labelledby="settings-interface-heading">
    <h2 id="settings-interface-heading">{copy.interface}</h2>
    <fieldset className="psychologist-settings-fieldset" aria-describedby="settings-language-note">
     <legend>{copy.language}</legend>
     <div className="psychologist-settings-options">
      <label><input name="settings-language" type="radio" value="ru" checked={language==='ru'} onChange={()=>onLanguageChange('ru')}/><span lang="ru">Русский</span></label>
      <label><input name="settings-language" type="radio" value="en" checked={language==='en'} onChange={()=>onLanguageChange('en')}/><span lang="en">English</span></label>
     </div>
     <p id="settings-language-note" className="psychologist-settings-note">{copy.languageNote}</p>
    </fieldset>
    <fieldset className="psychologist-settings-fieldset" aria-describedby="settings-theme-note">
     <legend>{copy.theme}</legend>
     <div className="psychologist-settings-options">
      <label><input name="settings-theme" type="radio" value="light" checked={theme==='light'} onChange={()=>onThemeChange('light')}/><span>{copy.light}</span></label>
      <label><input name="settings-theme" type="radio" value="dark" checked={theme==='dark'} onChange={()=>onThemeChange('dark')}/><span>{copy.dark}</span></label>
     </div>
     <p id="settings-theme-note" className="psychologist-settings-note">{copy.themeNote}</p>
    </fieldset>
   </section>
   <section className="dashboard-card psychologist-settings-card psychologist-settings-privacy" aria-labelledby="settings-privacy-heading">
    <h2 id="settings-privacy-heading">{copy.privacy}</h2>
    <section className="psychologist-settings-lock" aria-labelledby="settings-manual-heading">
     <h3 id="settings-manual-heading">{lock.manual}</h3>
     <p className="psychologist-settings-note">{lock.manualNote}</p>
     <div className="psychologist-settings-actions">
      <button type="button" className="button button-gold" onClick={onRequestLock}>{lock.lockNow}</button>
     </div>
    </section>
    <section className="psychologist-settings-lock" aria-labelledby="settings-auto-heading" aria-busy={lockSettings.state==='loading'||lockSettings.state==='saving'}>
     <h3 id="settings-auto-heading">{lock.auto}</h3>
     <p id="settings-auto-note" className="psychologist-settings-note">{lock.autoNote}</p>
     {lockSettings.state==='loading'&&<p role="status">{lock.loadingMode}</p>}
     {lockSettings.mode!==null&&lockSettings.draft!==null&&(lockSettings.state==='ready'||lockSettings.state==='saving')&&<>
      <label className="psychologist-settings-select">
       <span>{lock.auto}</span>
       <select value={lockSettings.draft} disabled={!modeReady} aria-describedby="settings-auto-note settings-auto-unavailable" onChange={event=>{
        const value=event.currentTarget.value as AutoLockMode
        if(Object.hasOwn(labels,value))lockSettings.onModeChange(value)
       }}>
        {(Object.keys(labels) as AutoLockMode[]).map(mode=><option key={mode} value={mode}>{labels[mode]}</option>)}
       </select>
      </label>
      <p className="psychologist-settings-note" role="status">{lock.savedMode}: {labels[lockSettings.mode]}</p>
      <div className="psychologist-settings-actions">
       <button type="button" className="button button-gold" disabled={!modeReady||!lockSettings.dirty} onClick={lockSettings.onSave}>{lockSettings.state==='saving'?lock.savingMode:lock.save}</button>
       <button type="button" className="button button-outline" disabled={!modeReady||!lockSettings.dirty} onClick={()=>{if(lockSettings.mode!==null)lockSettings.onModeChange(lockSettings.mode)}}>{lock.cancel}</button>
      </div>
     </>}
     {lockError&&<p role="alert" className="psychologist-settings-error">{lockError}</p>}
     {lockSettings.state==='error'&&<div className="psychologist-settings-actions"><button type="button" className="button button-outline" onClick={lockSettings.onRetry}>{lock.retry}</button></div>}
     <p id="settings-auto-unavailable" className="psychologist-settings-note">{lock.immediateNote}</p>
    </section>
    <p className="psychologist-settings-notice">{lock.signOutNote}</p>
    <div className="psychologist-settings-actions">
     <button type="button" className="button button-outline" disabled={signOutPending} onClick={onSignOut}>{signOutPending?copy.signingOut:copy.signOut}</button>
    </div>
    {signOutError&&<p role="alert" className="psychologist-settings-error">{copy.signOutError}</p>}
   </section>
  </div>
 </section>
}
