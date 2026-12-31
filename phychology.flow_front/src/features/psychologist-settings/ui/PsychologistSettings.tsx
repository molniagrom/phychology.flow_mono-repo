import {Icon} from '@/shared/ui'
import type {Language} from '@/shared/i18n'
import {settingsCopy} from '../model/copy'
import './psychologistSettings.css'

type Theme='light'|'dark'
type SettingsProps={
 language:Language
 theme:Theme
 onThemeChange:(theme:Theme)=>void
 onLanguageChange:(language:Language)=>void
 onSignOut:()=>void
 signOutPending:boolean
 signOutError:boolean
}

export function PsychologistSettings({language,theme,onThemeChange,onLanguageChange,onSignOut,signOutPending,signOutError}:SettingsProps){
 const copy=settingsCopy[language]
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
    <p className="psychologist-settings-notice">{copy.privacyNote}</p>
    <div className="psychologist-settings-actions">
     <button type="button" className="button button-outline" disabled={signOutPending} onClick={onSignOut}>{signOutPending?copy.signingOut:copy.signOut}</button>
    </div>
    {signOutError&&<p role="alert" className="psychologist-settings-error">{copy.signOutError}</p>}
   </section>
  </div>
 </section>
}
