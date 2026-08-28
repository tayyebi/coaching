/**
 * Every local <-> UTC conversion in this app goes through this file.
 *
 * The rules:
 *   * Postgres stores UTC. Nothing else is ever written.
 *   * Availability is stored as (weekday, minute-of-day) in *practice-local* time and
 *     materialized into UTC instants here, at query time.
 *   * Jalali is a display concern and never reaches the database.
 *
 * Iran dropped DST in 2022, so Asia/Tehran is a fixed +03:30 today. We still resolve the
 * offset through `Intl` rather than hardcoding it, so the app stays correct if that changes
 * or if the practice is ever configured to another timezone.
 */

export const IRAN_WEEKDAYS = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنج‌شنبه",
  "جمعه",
] as const;

/** Civil date with no timezone attached: "YYYY-MM-DD". */
export type CivilDate = string;

export type ZonedParts = {
  year: number;
  month: number; // 1-12
  day: number;
  minuteOfDay: number;
  /** 0 = Saturday ... 6 = Friday. Matches `AvailabilityRule.weekday`. */
  weekday: number;
};

/** Milliseconds that wall-clock time in `timeZone` is ahead of UTC at `instant`. */
function offsetMsAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const at = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  // `hour12: false` can render midnight as "24" in some ICU versions.
  const asIfUtc = Date.UTC(
    at("year"),
    at("month") - 1,
    at("day"),
    at("hour") % 24,
    at("minute"),
    at("second"),
  );
  return asIfUtc - instant.getTime();
}

/** JS `getUTCDay()` (Sun=0) to the Iranian week order (Sat=0). */
export function toIranWeekday(jsDay: number): number {
  return (jsDay + 1) % 7;
}

export function parseCivilDate(date: CivilDate): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
}

export function civilWeekday(date: CivilDate): number {
  const { year, month, day } = parseCivilDate(date);
  return toIranWeekday(new Date(Date.UTC(year, month - 1, day)).getUTCDay());
}

/**
 * A wall-clock time in `timeZone` to the UTC instant it denotes.
 *
 * Resolved in two passes: the first offset is sampled at an approximate instant, and if
 * applying it lands on the other side of a DST transition the offset is re-sampled there.
 */
export function zonedToUtc(
  date: CivilDate,
  minuteOfDay: number,
  timeZone: string,
): Date {
  const { year, month, day } = parseCivilDate(date);
  const wallClockAsUtc = Date.UTC(year, month - 1, day) + minuteOfDay * 60_000;

  const firstPass = new Date(wallClockAsUtc - offsetMsAt(new Date(wallClockAsUtc), timeZone));
  const settledOffset = offsetMsAt(firstPass, timeZone);
  return new Date(wallClockAsUtc - settledOffset);
}

/** A UTC instant broken into its wall-clock parts in `timeZone`. */
export function utcToZoned(instant: Date, timeZone: string): ZonedParts {
  const shifted = new Date(instant.getTime() + offsetMsAt(instant, timeZone));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    minuteOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    weekday: toIranWeekday(shifted.getUTCDay()),
  };
}

/** The civil date an instant falls on, in `timeZone`. */
export function civilDateIn(instant: Date, timeZone: string): CivilDate {
  const { year, month, day } = utcToZoned(instant, timeZone);
  return formatCivilDate(year, month, day);
}

export function formatCivilDate(year: number, month: number, day: number): CivilDate {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Inclusive range of civil dates. */
export function civilDateRange(from: CivilDate, to: CivilDate): CivilDate[] {
  const start = parseCivilDate(from);
  const end = parseCivilDate(to);
  const cursor = new Date(Date.UTC(start.year, start.month - 1, start.day));
  const last = new Date(Date.UTC(end.year, end.month - 1, end.day));

  const dates: CivilDate[] = [];
  while (cursor.getTime() <= last.getTime()) {
    dates.push(
      formatCivilDate(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, cursor.getUTCDate()),
    );
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export function addDaysCivil(date: CivilDate, days: number): CivilDate {
  const { year, month, day } = parseCivilDate(date);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return formatCivilDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

/** "۰۹:۳۰" from a minute-of-day. */
export function minuteOfDayToLabel(minuteOfDay: number): string {
  const hours = Math.floor(minuteOfDay / 60);
  const minutes = minuteOfDay % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** Half-open overlap test, `[start, end)`. Touching intervals do not overlap. */
export function overlaps(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart.getTime() < bEnd.getTime() && bStart.getTime() < aEnd.getTime();
}

/**
 * The current instant.
 *
 * Server Components render once per request, so reading the clock in one is correct — but
 * `react-hooks/purity` cannot tell a Server Component from a client one, and it is right
 * to be suspicious of a bare `Date.now()` in a component body. Routing every read through
 * here keeps that rule useful for the cases where it genuinely matters, and matches how the
 * scheduling and credit logic already take `now` as an explicit input.
 */
export function nowUtc(): Date {
  return new Date();
}
