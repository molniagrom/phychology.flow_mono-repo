import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dashboardTabFromHash, dashboardTabPath, dashboardPrimaryTabs, dashboardTabs } from '../src/widgets/demo-dashboard/model/dashboardNavigation.ts'

test('dashboard tabs have direct paths and old hash links resolve to them', () => {
  assert.equal(dashboardTabPath('home'), '/psychologist/dashboard')
  for (const tab of ['clients', 'tasks', 'analytics', 'protocols', 'tests', 'settings'] as const) {
    assert.equal(dashboardTabPath(tab), `/psychologist/dashboard/${tab}`)
    assert.equal(dashboardTabFromHash(`#${tab}`), tab)
  }
  assert.equal(dashboardTabFromHash('#home'), 'home')
  assert.equal(dashboardTabFromHash('#unknown'), null)
  assert.equal(dashboardTabFromHash(''), null)
})

test('settings is reachable but does not crowd the mobile primary navigation',()=>{
 assert.ok(dashboardTabs.includes('settings'))
 assert.ok(!dashboardPrimaryTabs.includes('settings'))
})