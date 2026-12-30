import { useState } from 'react'
import { Link } from 'react-router'
import { ThemeToggle } from '@/shared/ui'
import { translations, type Language } from '@/shared/i18n'
import { previewCopy } from './previewCopy'
import { formatPreviewDate, previewAssignment, previewHistory, type PreviewResult } from './previewModel'
import './psyJulyPreview.css'

const route = '/dev/psy-july-preview'

function ScoreList({ result, language }: { result: PreviewResult; language: Language }) {
  const copy = previewCopy[language]
  if (result.kind === 'unscored') return <p className="psy-preview-muted">{copy.noScore}</p>
  return (
    <ul className="psy-preview-score-list" aria-label={copy.numeric}>
      {result.scores.map(score => (
        <li key={score.id} className="psy-preview-score">
          <span>{copy.scale(score.id)}</span><strong>{score.value}</strong>
        </li>
      ))}
    </ul>
  )
}

export function PsyJulyPreview({ language }: { language: Language }) {
  const copy = previewCopy[language]
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = previewHistory.find(result => result.id === selectedId)

  return (
    <main className="psy-july-preview">
      <header className="psy-preview-header">
        <div>
          <p className="psy-preview-kicker">{copy.kicker}</p>
          <h1>{copy.title}</h1>
        </div>
        <div className="psy-preview-tools">
          <nav aria-label={copy.language} className="psy-preview-languages">
            <Link to={route} aria-current={language === 'ru' ? 'page' : undefined} lang="ru">RU</Link>
            <Link to={`${route}?lang=en`} aria-current={language === 'en' ? 'page' : undefined} lang="en">EN</Link>
          </nav>
          <ThemeToggle copy={translations[language]} />
        </div>
      </header>
      <p className="psy-preview-disclaimer">{copy.disclaimer}</p>
      <div className="psy-preview-grid">
        <section className="psy-preview-panel" aria-labelledby="psy-preview-assignment-heading">
          <h2 id="psy-preview-assignment-heading">{copy.assignments}</h2>
          <div className="psy-preview-assignment">
            <div className="psy-preview-assignment-title">
              <h3>{copy.test}</h3><span className="psy-preview-status">{copy.assigned}</span>
            </div>
            <p className="psy-preview-muted">{copy.version} {previewAssignment.version}</p>
            <p>{copy.series}: <strong>{copy.progress(previewAssignment.completed, previewAssignment.total)}</strong></p>
            <progress value={previewAssignment.completed} max={previewAssignment.total} aria-label={copy.series} />
            <p className="psy-preview-muted">{copy.next}</p>
            <p>{copy.date}: <time dateTime={previewAssignment.nextDate}>{formatPreviewDate(previewAssignment.nextDate, language)}</time></p>
          </div>
          <p className="psy-preview-muted">{copy.assignmentHelp}</p>
        </section>

        <section className="psy-preview-panel psy-preview-history" aria-labelledby="psy-preview-history-heading">
          <h2 id="psy-preview-history-heading">{copy.history}</h2>
          <p className="psy-preview-muted">{copy.historyHelp}</p>
          <ul className="psy-preview-history-list">
            {previewHistory.map(result => {
              const expanded = result.id === selectedId
              return (
                <li key={result.id} className="psy-preview-history-row">
                  <div className="psy-preview-result-meta">
                    <time dateTime={result.date}>{formatPreviewDate(result.date, language)}</time>
                    <span>{copy.stage} {result.stage === 'A1' ? 'A‑1' : 'A‑2'}</span>
                    <span>{copy.version} {result.version}</span>
                  </div>
                  <button type="button" className="psy-preview-result-button"
                    aria-label={`${expanded ? copy.closeDetails : copy.showDetails}: ${copy[result.form]}, ${formatPreviewDate(result.date, language)}`}
                    aria-expanded={expanded}
                    aria-controls={expanded ? 'psy-preview-result-detail' : undefined}
                    onClick={() => setSelectedId(expanded ? null : result.id)}>
                    <strong>{copy[result.form]}</strong><span>{expanded ? copy.closeDetails : copy.showDetails}</span>
                  </button>
                  <ScoreList result={result} language={language} />
                  {expanded && selected && (
                    <section className="psy-preview-detail" id="psy-preview-result-detail" aria-labelledby="psy-preview-detail-heading">
                      <h3 id="psy-preview-detail-heading">{copy.details}</h3>
                      <p>{copy.actualDate}: <time dateTime={selected.date}>{formatPreviewDate(selected.date, language)}</time></p>
                      <p>{copy.completed} · {copy.version} {selected.version}</p>
                      <ScoreList result={selected} language={language} />
                      <p>{selected.kind === 'scored' ? copy.scoreExplanation : copy.noScoreDescription}</p>
                      <p className="psy-preview-muted">{copy.detailHelp}</p>
                    </section>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </main>
  )
}
