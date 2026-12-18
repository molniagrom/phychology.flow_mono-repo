import type { Copy } from '@/shared/i18n'
import { Icon, type IconName } from '@/shared/ui'
import { Orbit } from '@/widgets/site-shell'
import { useHeroTilt } from './useHeroTilt'

export function HeroPreview({ copy }: { copy: Copy }) {
  const sideIcons: IconName[] = ['user', 'calendar', 'chart', 'chat']
  const { movePointer, resetPointer, startIntro, finishIntro } = useHeroTilt()

  return (
    <div className="hero-art" aria-hidden="true" onPointerMove={movePointer} onPointerLeave={resetPointer} onPointerCancel={resetPointer}>
      <Orbit className="hero-orbit" />
      <div className="hero-sweep" />
      <div className="preview">
        <div className="window-controls"><i /><i /><i /></div>
        <div className="preview-content">
          <div className="preview-rail">{sideIcons.map(icon => <span key={icon}><Icon name={icon} /></span>)}</div>
          <div className="preview-tasks">
            <strong>{copy.tasks}</strong>
            {copy.examples.slice(0, 3).map((task, index) => (
              <div className={index === 0 ? 'preview-task checked' : 'preview-task'} key={task}>
                <span className="task-box">{index === 0 && <Icon name="check" />}</span>
                <b>{task}</b><Icon name="chevron" />
              </div>
            ))}
          </div>
          <div className="preview-progress">
            <strong>{copy.progress}</strong>
            <div
              className="progress-ring"
              onAnimationStart={startIntro}
              onAnimationEnd={finishIntro}
            >
              <b className="progress-value" />
            </div>
            <div className="preview-bars"><i /><i /><i /><i /><i /></div>
          </div>
        </div>
      </div>
    </div>
  )
}
