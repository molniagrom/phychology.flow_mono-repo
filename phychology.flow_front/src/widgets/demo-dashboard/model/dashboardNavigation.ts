import { dashboardPath } from '../../../shared/config/dashboardPath.ts'

export type DashboardTab = 'home' | 'clients' | 'tasks' | 'analytics' | 'protocols' | 'tests'
export const dashboardTabs: DashboardTab[] = ['home', 'clients', 'tasks', 'analytics', 'protocols', 'tests']
export function dashboardTabPath(tab: DashboardTab): string {
  return tab === 'home' ? dashboardPath : `${dashboardPath}/${tab}`
}
export function dashboardTabFromHash(hash: string): DashboardTab | null {
  return dashboardTabs.find(tab => hash === `#${tab}`) ?? null
}
