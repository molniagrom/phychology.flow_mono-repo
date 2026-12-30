// Pure domain proof for the regular schedule described in docs/psy-july.
// All dates are civil dates in the calendar selected by the caller, not instants.
// The persisted occurrence lifecycle (reschedule/cancel/replacement) is deliberately separate.
const DAY_MS = 86_400_000
const MIN_DAY = Date.parse('0001-01-01T00:00:00.000Z') / DAY_MS
const MAX_DAY = Date.parse('9999-12-31T00:00:00.000Z') / DAY_MS

type CommonSchedule = {
  firstDate: string
  earlyOpeningDays: number
}

export type SeriesSchedule = CommonSchedule & (
  | { mode: 'single'; total: 1 }
  | { mode: 'calendar'; total: number; intervalDays: number; missedPolicy: 'continue' | 'pause' }
  | { mode: 'afterCompletion'; total: number; intervalDays: number }
)

export type OpeningWindow = {
  plannedDate: string
  opensOn: string
}

export type Availability =
  | 'not-yet-open'
  | 'available-early'
  | 'available'
  | 'paused-for-missed-occurrence'

function dateToEpochDay(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) {
    throw new RangeError('Expected a civil date in YYYY-MM-DD format')
  }
  const date = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError('Invalid civil calendar date')
  }
  return date.getTime() / DAY_MS
}

function requireInteger(value: number, min: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${label} must be a safe integer >= ${min}`)
  }
}

export function addCalendarDays(date: string, days: number): string {
  if (!Number.isSafeInteger(days)) throw new RangeError('Days must be a safe integer')
  const result = dateToEpochDay(date) + days
  if (!Number.isSafeInteger(result) || result < MIN_DAY || result > MAX_DAY) {
    throw new RangeError('Civil date outside supported calendar range')
  }
  return new Date(result * DAY_MS).toISOString().slice(0, 10)
}

function validateSchedule(schedule: SeriesSchedule): void {
  dateToEpochDay(schedule.firstDate)
  requireInteger(schedule.total, 1, 'Total occurrences')
  requireInteger(schedule.earlyOpeningDays, 0, 'Early opening days')
  switch (schedule.mode) {
    case 'single':
      if (schedule.total !== 1) throw new RangeError('Single schedule must have one occurrence')
      break
    case 'calendar':
      if (schedule.missedPolicy !== 'continue' && schedule.missedPolicy !== 'pause') {
        throw new RangeError('Invalid missed occurrence policy')
      }
      // Both recurring modes use a positive interval of calendar days.
      requireInteger(schedule.total, 2, 'Recurring occurrences')
      requireInteger(schedule.intervalDays, 1, 'Interval days')
      break
    case 'afterCompletion':
      requireInteger(schedule.total, 2, 'Recurring occurrences')
      requireInteger(schedule.intervalDays, 1, 'Interval days')
      break
    default:
      throw new RangeError('Unknown schedule mode')
  }
}

export function openingWindow(plannedDate: string, earlyOpeningDays: number): OpeningWindow {
  dateToEpochDay(plannedDate)
  requireInteger(earlyOpeningDays, 0, 'Early opening days')
  return { plannedDate, opensOn: addCalendarDays(plannedDate, -earlyOpeningDays) }
}

/**
 * Compute a regular, unmodified planned slot. Slot numbers are 1-based and are
 * distinct from completed counts: a skip does not create a completion.
 * Returns null precisely when the caller has reached the end of the planned slots.
 * In afterCompletion mode a real previous completion is required for each later slot.
 * No guessed future completion date is supplied.
 */
export function regularOccurrenceWindow(
  schedule: SeriesSchedule,
  slot: number,
  previousCompletedOn?: string,
): OpeningWindow | null {
  validateSchedule(schedule)
  requireInteger(slot, 1, 'Slot')
  if (slot > schedule.total) {
    if (slot - schedule.total === 1) return null
    throw new RangeError('Slot exceeds the regular schedule range')
  }

  let plannedDate = schedule.firstDate
  if (schedule.mode === 'calendar') {
    const days = (slot - 1) * schedule.intervalDays
    plannedDate = addCalendarDays(schedule.firstDate, days)
  } else if (schedule.mode === 'afterCompletion' && slot > 1) {
    if (previousCompletedOn === undefined) {
      throw new RangeError('Previous completion civil date required')
    }
    plannedDate = addCalendarDays(previousCompletedOn, schedule.intervalDays)
  }

  return openingWindow(plannedDate, schedule.earlyOpeningDays)
}

/**
 * Availability of an unresolved slot, not authorization or attempt state.
 * Caller must obtain missed-slot state from the corresponding series.
 */
export function occurrenceAvailability(
  schedule: SeriesSchedule,
  plannedDate: string,
  today: string,
  unresolvedCalendarMiss: boolean,
): Availability {
  validateSchedule(schedule)
  const { opensOn } = openingWindow(plannedDate, schedule.earlyOpeningDays)
  dateToEpochDay(today)
  if (typeof unresolvedCalendarMiss !== 'boolean') {
    throw new RangeError('Explicit unresolved calendar miss flag required')
  }
  if (unresolvedCalendarMiss) {
    if (schedule.mode !== 'calendar') throw new RangeError('Calendar miss flag is only valid in calendar mode')
    if (schedule.missedPolicy === 'pause') return 'paused-for-missed-occurrence'
  }
  if (today < opensOn) return 'not-yet-open'
  if (today < plannedDate) return 'available-early'
  return 'available'
}

type OccurrenceState = {
  occurrenceId: string
  status: 'pending' | 'draft' | 'missed' | 'cancelled' | 'completed'
}

/** Count distinct completed occurrences rather than answers, scores or transport retries. */
export function countCompletedOccurrences(occurrences: readonly OccurrenceState[]): number {
  return new Set(
    occurrences.filter(occurrence => occurrence.status === 'completed').map(occurrence => occurrence.occurrenceId),
  ).size
}
