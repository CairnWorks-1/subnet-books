import type { Location } from '../model'

type Time = Pick<Location, 'time' | 'precision'>

const isoDay = /^(\d{4})-(\d{2})-(\d{2})(.*)$/
const usDay = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(.*)$/
const clock =
  /^[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[ ]?(AM|PM))?(?:[ ]?(Z|UTC|[+-]\d{2}:?\d{2}))?$/i

/** Parse documented UTC clocks without relying on browser or OS locale. */
export function parseTime(value: string, allowUS: boolean): Time | undefined {
  if (value.length > 64) return
  const iso = isoDay.exec(value)
  const match = iso ?? (allowUS ? usDay.exec(value) : null)
  if (!match) return
  const [, first, second, third, rest] = match
  const yearText = iso ? first : third
  // Two-digit years in synthetic CoinTracker exports refer to this century.
  const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0)
  const month = Number(iso ? second : first)
  const day = Number(iso ? third : second)
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCDate() !== day) return // e.g. 29 February in a common year
  if (!rest) return { time: date.toISOString().slice(0, 10), precision: 'day' }

  const parts = clock.exec(rest)
  if (!parts) return
  const [, h, m, s, fraction, meridiem, zone] = parts
  let hour = Number(h)
  if (meridiem) {
    if (hour < 1 || hour > 12) return
    hour = (hour % 12) + (meridiem.toUpperCase() === 'PM' ? 12 : 0)
  }
  if (hour > 23 || Number(m) > 59 || Number(s ?? 0) > 59) return
  // Never round a finer-grained timestamp into another event.
  if (fraction && /[1-9]/.test(fraction.slice(3))) return
  const ms = Number((fraction ?? '').padEnd(3, '0').slice(0, 3))
  let offset = 0
  if (zone && /^[+-]/.test(zone)) {
    const hours = Number(zone.slice(1, 3))
    const minutes = Number(zone.slice(-2))
    if (minutes > 59 || hours * 60 + minutes > 14 * 60) return
    offset = (zone[0] === '+' ? 1 : -1) * (hours * 60 + minutes)
  }
  date.setUTCHours(hour, Number(m) - offset, Number(s ?? 0), ms)
  if (date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) return
  return { time: date.toISOString(), precision: fraction ? 'ms' : s ? 'second' : 'minute' }
}
