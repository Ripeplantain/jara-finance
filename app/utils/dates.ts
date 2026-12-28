/**
 * Date wording. Formatted in UTC from the ISO string the server sent, so the day
 * on screen is the day the user recorded, in every browser timezone.
 */
import { parseIsoDate } from '#shared/period/dates'

function utcDate(iso: string): Date {
  const { year, month, day } = parseIsoDate(iso)
  return new Date(Date.UTC(year, month - 1, day))
}

/** "24 Oct" */
export function formatDayShort(iso: string): string {
  return utcDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** "15 Dec 2026" — a date that is not this month's, such as a goal's deadline. */
export function formatDayWithYear(iso: string): string {
  return utcDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/** "October 2026", from "2026-10" or any ISO date in that month. */
export function formatMonthHeading(iso: string): string {
  return utcDate(`${iso.slice(0, 7)}-01`).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC'
  })
}
