import {applyTheme,useTheme} from '@/shared/theme/model/theme'
import type { Copy } from '@/shared/i18n'

export function ThemeToggle({ copy }: { copy: Pick<Copy, 'darkTheme' | 'lightTheme'> }) {
  const dark = useTheme() === 'dark'
  function toggle() { applyTheme(dark ? 'light' : 'dark') }
  return <button type="button" className="theme-toggle" onClick={toggle} aria-label={copy.darkTheme} aria-pressed={dark} title={dark ? copy.lightTheme : copy.darkTheme}>
    <svg className="theme-toggle-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></svg>
    <svg className="theme-toggle-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.7 13A8.7 8.7 0 0 1 11 3.3 8.8 8.8 0 1 0 20.7 13Z"/></svg>
  </button>
}
