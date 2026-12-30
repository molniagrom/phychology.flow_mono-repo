import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewAssignment, previewHistory, formatPreviewDate } from '../src/pages/psy-july-preview/previewModel.ts'

test('fictional T-0 history has one independently identified row per result, including same-day results', () => {
  assert.equal(new Set(previewHistory.map(result => result.id)).size, previewHistory.length)
  assert.equal(previewHistory.filter(result => result.date === '2026-07-08').length, 2)
  assert.equal(previewAssignment.completed, previewHistory.filter(result => result.form === 'test').length)
})

test('a real zero score stays numeric and an unscored questionnaire has no score field', () => {
  const scored = previewHistory.find(result => result.kind === 'scored')
  assert.ok(scored?.kind === 'scored')
  assert.deepEqual(scored.scores.map(score => [score.id, score.value]), [['A', 0], ['B', 4]])
  const unscored = previewHistory.find(result => result.kind === 'unscored')
  assert.ok(unscored?.kind === 'unscored')
  assert.equal('scores' in unscored, false)
})

test('fictional completion dates render the actual day in either locale', () => {
  assert.equal(formatPreviewDate('2026-07-08', 'en'), new Intl.DateTimeFormat('en', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date('2026-07-08T00:00:00Z')))
  assert.equal(formatPreviewDate('2026-07-08', 'ru'), new Intl.DateTimeFormat('ru', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date('2026-07-08T00:00:00Z')))
})
