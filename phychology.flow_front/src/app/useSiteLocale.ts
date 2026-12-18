import { useCallback, useEffect } from 'react'
import { createPath, parsePath, useSearchParams } from 'react-router'
import { translations, type Language } from '@/shared/i18n'

export function useSiteLocale() {
  const [searchParams] = useSearchParams()
  const language: Language = searchParams.get('lang') === 'en' ? 'en' : 'ru'

  const link = useCallback((path: string) => {
    const target = parsePath(path)
    const params = new URLSearchParams(target.search)
    if (language === 'en') params.set('lang', language)
    const search = params.toString()
    return createPath({ ...target, search: search ? `?${search}` : '' })
  }, [language])

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  return { language, copy: translations[language], link }
}
