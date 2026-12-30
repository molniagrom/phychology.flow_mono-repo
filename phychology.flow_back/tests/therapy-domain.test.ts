import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addCalendarDays,
  countCompletedOccurrences,
  occurrenceAvailability,
  openingWindow,
  regularOccurrenceWindow,
  type SeriesSchedule,
} from '../src/modules/therapy-domain/series-schedule.js'

const calendar = {
  mode: 'calendar',
  firstDate: '2026-07-01',
  total: 4,
  intervalDays: 7,
  earlyOpeningDays: 0,
  missedPolicy: 'continue',
} as const satisfies SeriesSchedule

const afterCompletion = {
  mode: 'afterCompletion',
  firstDate: '2026-07-01',
  total: 4,
  intervalDays: 7,
  earlyOpeningDays: 0,
} as const satisfies SeriesSchedule

test('calendar slots stay anchored to the first date; actual completion does not move them', () => {
  assert.deepEqual(regularOccurrenceWindow(calendar, 1), { plannedDate: '2026-07-01', opensOn: '2026-07-01' })
  assert.equal(regularOccurrenceWindow(calendar, 2)?.plannedDate, '2026-07-08')
  assert.equal(regularOccurrenceWindow(calendar, 3, '2026-07-10')?.plannedDate, '2026-07-15')
  assert.equal(regularOccurrenceWindow(calendar, 3, '2026-07-07')?.plannedDate, '2026-07-15')
  assert.equal(regularOccurrenceWindow(calendar, 4)?.plannedDate, '2026-07-22')
})

test('after-completion schedule uses actual civil date of prior completion', () => {
  assert.equal(regularOccurrenceWindow(afterCompletion, 1)?.plannedDate, '2026-07-01')
  assert.equal(regularOccurrenceWindow(afterCompletion, 2, '2026-07-01')?.plannedDate, '2026-07-08')
  assert.equal(regularOccurrenceWindow(afterCompletion, 3, '2026-07-10')?.plannedDate, '2026-07-17')
  assert.equal(regularOccurrenceWindow(afterCompletion, 3, '2026-07-07')?.plannedDate, '2026-07-14')
  assert.equal(regularOccurrenceWindow(afterCompletion, 4, '2026-07-17')?.plannedDate, '2026-07-24')
  assert.throws(() => regularOccurrenceWindow(afterCompletion, 3), RangeError)
})

test('early opening is inclusive and applies to single and recurring series', () => {
  const earlyCalendar = { ...calendar, earlyOpeningDays: 2 }
  const earlyAfterCompletion = { ...afterCompletion, earlyOpeningDays: 2 }
  const single: SeriesSchedule = { mode: 'single', total: 1, firstDate: '2026-07-15', earlyOpeningDays: 2 }
  assert.deepEqual(regularOccurrenceWindow(earlyCalendar, 3), { plannedDate: '2026-07-15', opensOn: '2026-07-13' })
  assert.deepEqual(regularOccurrenceWindow(earlyAfterCompletion, 3, '2026-07-08'), {
    plannedDate: '2026-07-15', opensOn: '2026-07-13',
  })
  assert.deepEqual(regularOccurrenceWindow(single, 1), { plannedDate: '2026-07-15', opensOn: '2026-07-13' })
  for (const schedule of [earlyCalendar, earlyAfterCompletion, single]) {
    assert.equal(occurrenceAvailability(schedule, '2026-07-15', '2026-07-12', false), 'not-yet-open')
    assert.equal(occurrenceAvailability(schedule, '2026-07-15', '2026-07-13', false), 'available-early')
    assert.equal(occurrenceAvailability(schedule, '2026-07-15', '2026-07-14', false), 'available-early')
    assert.equal(occurrenceAvailability(schedule, '2026-07-15', '2026-07-15', false), 'available')
  }
  assert.equal(occurrenceAvailability(calendar, '2026-07-15', '2026-07-14', false), 'not-yet-open')
  assert.equal(occurrenceAvailability(calendar, '2026-07-15', '2026-07-15', false), 'available')
})

test('an unresolved miss pauses only its calendar series when requested', () => {
  const waiting = { ...calendar, missedPolicy: 'pause' } as const
  assert.equal(occurrenceAvailability(waiting, '2026-07-15', '2026-07-15', true), 'paused-for-missed-occurrence')
  assert.equal(occurrenceAvailability(calendar, '2026-07-15', '2026-07-15', true), 'available')
  // The decision has resolved the miss in this series, not mutated the other series.
  assert.equal(occurrenceAvailability(waiting, '2026-07-15', '2026-07-15', false), 'available')
  assert.equal(occurrenceAvailability(waiting, '2026-07-15', '2026-07-14', false), 'not-yet-open')
  assert.throws(() => occurrenceAvailability(afterCompletion, '2026-07-15', '2026-07-15', true), RangeError)
})

test('the regular plan has no next slot after its last planned slot; extension preserves date anchors', () => {
  const ten = { ...calendar, total: 10 }
  const extended = { ...ten, total: 15 }
  assert.equal(regularOccurrenceWindow(ten, 10)?.plannedDate, '2026-09-02')
  assert.equal(regularOccurrenceWindow(ten, 11), null)
  assert.equal(regularOccurrenceWindow(afterCompletion, 5), null)
  assert.equal(regularOccurrenceWindow(extended, 10)?.plannedDate, '2026-09-02')
  assert.equal(regularOccurrenceWindow(extended, 11)?.plannedDate, '2026-09-09')
  assert.equal(regularOccurrenceWindow({ ...extended, firstDate: '2026-09-10' }, 1)?.plannedDate, '2026-09-10')
  assert.equal(regularOccurrenceWindow({ mode: 'single', firstDate: '2026-07-01', total: 1, earlyOpeningDays: 0 }, 2), null)
})

test('completion counts distinct completed occurrence IDs, even when a result has no score or a zero score', () => {
  const occurrences = [
    { occurrenceId: 'first', status: 'completed', result: 0 },
    { occurrenceId: 'first', status: 'completed', result: 0 }, // transport retry
    { occurrenceId: 'second', status: 'completed', result: null }, // no scoring rule
    { occurrenceId: 'third', status: 'missed' },
    { occurrenceId: 'fourth', status: 'draft' },
    { occurrenceId: 'fifth', status: 'cancelled' },
    { occurrenceId: 'sixth', status: 'pending' },
  ] as const
  assert.equal(countCompletedOccurrences(occurrences), 2)
  assert.equal(countCompletedOccurrences([]), 0)
})

test('date-day arithmetic is independent of DST and accepts actual leap days', () => {
  assert.equal(addCalendarDays('2026-03-28', 2), '2026-03-30')
  assert.equal(addCalendarDays('2026-10-24', 2), '2026-10-26')
  assert.equal(addCalendarDays('2028-02-28', 1), '2028-02-29')
  assert.equal(addCalendarDays('2026-02-28', 1), '2026-03-01')
  assert.equal(addCalendarDays('0099-12-31', 1), '0100-01-01')
  assert.equal(addCalendarDays('2026-01-01', -1), '2025-12-31')
  assert.deepEqual(openingWindow('2026-01-01', 1), { plannedDate: '2026-01-01', opensOn: '2025-12-31' })
})

test('invalid dates, ranges, units and slot numbers fail instead of silently normalizing', () => {
  for (const invalid of ['2026-02-29', '2026-07-32', '2026-7-01', '2026-01-01T00:00:00Z', '2026-00-01', '0000-01-01']) {
    assert.throws(() => addCalendarDays(invalid, 0), RangeError)
  }
  assert.throws(() => addCalendarDays('0001-01-01', -1), RangeError)
  assert.throws(() => addCalendarDays('9999-12-31', 1), RangeError)
  assert.throws(() => addCalendarDays('2026-07-01', 1.5), RangeError)
  assert.throws(() => addCalendarDays('2026-07-01', Number.MAX_SAFE_INTEGER), RangeError)
  assert.throws(() => regularOccurrenceWindow(calendar, 0), RangeError)
  assert.throws(() => regularOccurrenceWindow(calendar, 6), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, total: 1 }, 1), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, intervalDays: 0 }, 1), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, intervalDays: 1.5 }, 1), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, intervalDays: Number.MAX_SAFE_INTEGER }, 3), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, earlyOpeningDays: -1 }, 1), RangeError)
  assert.throws(() => regularOccurrenceWindow({ ...calendar, earlyOpeningDays: 1.5 }, 1), RangeError)
  assert.throws(() => occurrenceAvailability(calendar, '2026-07-15', '2026-02-29', false), RangeError)
})
