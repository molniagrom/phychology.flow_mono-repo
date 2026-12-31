import { dashboardPath } from '../../../shared/config/dashboardPath.ts'

export type DashboardTab = 'home' | 'clients' | 'tasks' | 'analytics' | 'protocols' | 'tests' | 'settings'
export const dashboardPrimaryTabs: DashboardTab[] = ['home', 'clients', 'tasks', 'analytics', 'protocols', 'tests']
export const dashboardTabs: DashboardTab[] = [...dashboardPrimaryTabs, 'settings']
export function dashboardTabPath(tab: DashboardTab): string {
  return tab === 'home' ? dashboardPath : `${dashboardPath}/${tab}`
}
export function dashboardTabFromHash(hash: string): DashboardTab | null {
  return dashboardTabs.find(tab => hash === `#${tab}`) ?? null
}
