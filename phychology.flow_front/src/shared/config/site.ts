import type { Copy } from '../i18n/copy'
export { dashboardPath } from './dashboardPath'

export type Page = 'landing' | 'login' | 'register'
export type Panel = 'demo' | 'pricing' | 'about' | 'faq' | 'contact' | 'forgot'
export type Site = { copy: Copy; link: (path: string) => string; open: (panel: Panel) => void }

export const mark = `${import.meta.env.BASE_URL}theraflow.png`
