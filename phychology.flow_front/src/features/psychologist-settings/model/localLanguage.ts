/** P0 locale is a URL choice, never an account preference or server mutation. */
export function languageSearch(search:string, language:'ru'|'en'):string {
 const params=new URLSearchParams(search)
 if(language==='en')params.set('lang','en')
 else params.delete('lang')
 const next=params.toString()
 return next?'?'+next:''
}
