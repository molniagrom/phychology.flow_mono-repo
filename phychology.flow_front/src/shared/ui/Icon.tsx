import type { ReactNode } from 'react'

const shapes = {
  user: <><circle cx="12" cy="7" r="4"/><path d="M4 22v-2a8 6 0 0 1 16 0v2"/></>,
  userPlus: <><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 6 0 0 1 11-5m5-1v8m-4-4h8"/></>,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m3 6 9 7 9-7"/></>,
  lock: <><rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v3"/><circle cx="12" cy="15" r=".7"/></>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></>,
  eyeOff: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm1-9 18 18"/><circle cx="12" cy="12" r="2.6"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
  chart: <path fill="currentColor" stroke="none" d="M2 14h4v8H2zm6-4h4v12H8zm6-4h4v16h-4zm6-4h4v20h-4z"/>,
  chat: <><path d="M7 3h10a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5h-5l-6 4v-4a5 5 0 0 1-4-5V8a5 5 0 0 1 5-5Z"/><path d="M7 11h.01m5 0h.01m5 0h.01"/></>,
  arrow: <path d="M3 12h17m-6-6 6 6-6 6"/>,
  check: <path d="m4 12 5 5L20 6"/>,
  play: <path d="m8 4 13 8-13 8z"/>,
  chevron: <path d="m9 5 7 7-7 7"/>,
  clipboard: <><path d="M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="m7 13 3 3 6-6"/></>,
  list: <><path d="M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="m6 11 1 1 2-2m3 1h5m-11 6 1 1 2-2m3 1h5"/></>,
  users: <><circle cx="9" cy="7" r="4"/><path d="M1 21v-2a8 6 0 0 1 16 0v2m1-17a3.5 3.5 0 0 1 0 7m1 3a5 5 0 0 1 4 5v2"/></>,
  shield: <><path d="M12 2c3 2 6 3 9 3v5c0 5-4 10-9 12-5-2-9-7-9-12V5c3 0 6-1 9-3Z"/><rect x="9" y="10" width="6" height="5" rx="1"/><path d="M10 10V8a2 2 0 0 1 4 0v2"/></>,
  brain: <><path d="M12 4c-2-4-7-2-7 2-3 0-4 4-2 6-3 3-1 7 2 7 1 4 6 4 7 0 1 4 6 4 7 0 3 0 5-4 2-7 2-2 1-6-2-6 0-4-5-6-7-2Zm0 0v15M5 6c2 0 3 2 3 4m-3 9c0-2 2-3 4-3m10-10c-2 0-3 2-3 4m3 9c0-2-2-3-4-3"/></>,
  graduate: <path d="m1 9 11-5 11 5-11 5-11-5Zm4 2v6c4 4 10 4 14 0v-6m3-1v7"/>,
  menu: <path d="M3 6h18M3 12h18M3 18h18"/>,
  close: <path d="m5 5 14 14M19 5 5 19"/>,
  home: <path d="m2 10 10-8 10 8M4 9v12h6v-7h4v7h6V9"/>,
  squareCheck: <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 12 3 3 7-7"/></>,
  layers: <path d="M2 7 12 2l10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5"/>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="m10 2-.6 2.7-2 .8L5 4.1 2.9 6.2l1.4 2.4-.8 2L1 11.2v2.9l2.5.6.8 2-1.4 2.4L5 21.2l2.4-1.4 2 .8.6 2.4h3l.6-2.4 2-.8 2.4 1.4 2.1-2.1-1.4-2.4.8-2 2.5-.6v-2.9l-2.5-.6-.8-2 1.4-2.4L18 4.1l-2.4 1.4-2-.8L13 2z" transform="translate(.5 -.5)"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 10h18c0-2-3-3-3-10m-8 12a2 2 0 0 0 4 0M12 1v1"/></>,
  plus: <path d="M12 4v16M4 12h16"/>,
  crown: <path d="m2 6 4 4 6-6 6 6 4-4-3 13H5L2 6Zm4 10h12"/>,
  sprout: <path d="M12 21v-9m0 3C6 15 3 12 3 8c5 0 9 2 9 7Zm0-3c0-6 4-9 9-9 0 6-3 9-9 9ZM7 21h10"/>,
  heart: <path d="M12 21 4 13C-2 7 6 1 12 7c6-6 14 0 8 6l-8 8Z"/>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></>,
  up: <path d="M12 20V5m-6 6 6-6 6 6"/>,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof shapes

export function Icon({ name }: { name: IconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>
}
