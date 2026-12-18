import { useState, type AnimationEvent, type PointerEvent } from 'react'

export function useHeroTilt() {
  const [introComplete, setIntroComplete] = useState(false)

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    if (!introComplete || event.pointerType !== 'mouse') return

    const art = event.currentTarget
    const bounds = art.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    const horizontal = 2 * x - 1
    const vertical = 2 * y - 1
    const radius = Math.max(1, Math.hypot(horizontal, vertical))

    art.style.setProperty('--tilt-x', `${-3 * vertical / radius}deg`)
    art.style.setProperty('--tilt-y', `${3 * horizontal / radius}deg`)
    art.style.setProperty('--glint-x', `${x * 100}%`)
    art.style.setProperty('--glint-y', `${y * 100}%`)
    art.dataset.tracking = 'true'
  }

  function resetPointer(event: PointerEvent<HTMLDivElement>) {
    const art = event.currentTarget
    delete art.dataset.tracking
    art.style.removeProperty('--tilt-x')
    art.style.removeProperty('--tilt-y')
  }

  function startIntro(event: AnimationEvent<HTMLDivElement>) {
    if (event.animationName === 'preview-progress') setIntroComplete(false)
  }

  function finishIntro(event: AnimationEvent<HTMLDivElement>) {
    if (event.animationName === 'preview-progress') setIntroComplete(true)
  }

  return { movePointer, resetPointer, startIntro, finishIntro }
}
