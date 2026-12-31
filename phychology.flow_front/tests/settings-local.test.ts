import assert from 'node:assert/strict'
import {test} from 'node:test'
import {languageSearch} from '../src/features/psychologist-settings/model/localLanguage.ts'
test('locale preserves unrelated query parameters including repetitions and removes only lang for RU',()=>{
 assert.equal(languageSearch('?page=2&filter=a&filter=b&lang=ru','en'),'?page=2&filter=a&filter=b&lang=en')
 assert.equal(languageSearch('?page=2&lang=en&lang=ru&filter=a','ru'),'?page=2&filter=a')
 assert.equal(languageSearch('?lang=en','ru'),'')
 assert.equal(languageSearch('','en'),'?lang=en')
})
