export type PreviewScale = { id: 'A' | 'B'; value: number }
export type PreviewResult = {
  id: string
  form: 'test' | 'questionnaire'
  date: string
  version: number
  stage: 'A1' | 'A2'
} & (
  | { kind: 'scored'; scores: readonly [PreviewScale, ...PreviewScale[]] }
  | { kind: 'unscored' }
)

// Fictional examples for discussing the workflow, not validated clinical instruments.
export const previewAssignment = {
  form: 'test',
  total: 3,
  completed: 2,
  nextDate: '2026-07-15',
  version: 2,
} as const

export const previewHistory: readonly PreviewResult[] = [
  {
    id: 'fictional-attempt-2', form: 'test', date: '2026-07-08', version: 2, stage: 'A2',
    kind: 'scored', scores: [{ id: 'A', value: 0 }, { id: 'B', value: 4 }],
  },
  {
    id: 'fictional-survey', form: 'questionnaire', date: '2026-07-08', version: 1,
    stage: 'A2', kind: 'unscored',
  },
  {
    id: 'fictional-attempt-1', form: 'test', date: '2026-07-01', version: 2, stage: 'A1',
    kind: 'scored', scores: [{ id: 'A', value: 2 }, { id: 'B', value: 5 }],
  },
]

export function formatPreviewDate(date: string, language: 'ru' | 'en') {
  return new Intl.DateTimeFormat(language, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))
}
