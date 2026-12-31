import {useLocation,useNavigate} from 'react-router'
import type {Language} from '@/shared/i18n'
import {applyTheme,useTheme} from '@/shared/theme/model/theme'
import {languageSearch} from './localLanguage'
export function useSettingsWorkspace(language:Language){
 const theme=useTheme(),location=useLocation(),navigate=useNavigate()
 function changeLanguage(next:Language){
  if(next===language)return
  void navigate({pathname:location.pathname,search:languageSearch(location.search,next),hash:location.hash},{replace:true,state:location.state})
 }
 return {theme,onThemeChange:applyTheme,onLanguageChange:changeLanguage}
}
