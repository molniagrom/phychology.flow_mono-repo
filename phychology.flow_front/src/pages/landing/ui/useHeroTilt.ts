import type { PointerEvent } from 'react'

export function useHeroTilt() {
  function movePointer(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const art = event.currentTarget
    const bounds = art.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    const horizontal = 2 * x - 1
    const vertical = 2 * y - 1
    const radius = Math.max(1, Math.hypot(horizontal, vertical))

    art.style.setProperty('--tilt-x', `${-1.5 * vertical / radius}deg`)
    art.style.setProperty('--tilt-y', `${1.5 * horizontal / radius}deg`)
  }

  function resetPointer(event: PointerEvent<HTMLDivElement>) {
    const art = event.currentTarget
    art.style.removeProperty('--tilt-x')
    art.style.removeProperty('--tilt-y')
  }

  return { movePointer, resetPointer }
}
