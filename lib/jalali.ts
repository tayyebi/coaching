/**
 * Jalali display. Nothing here ever writes to the database.
 *
 * `date-fns-jalali` formats using the *system* timezone, which on a server is UTC and on a
 * laptop is whatever the developer set. So rather than handing it the real instant, we
 * resolve the Tehran wall-clock parts first (via `lib/time`) and build a proxy Date whose
 * system-local components equal those parts.
 *
 * The proxy is anchored at noon rather than midnight: in timezones with a DST spring-forward
 * at 00:00, midnight local does not exist and the Date silently shifts to 01:00, which can
 * roll the calendar day. Noon is never in a DST gap.
 */

import { format as formatJalali } from "date-fns-jalali";
import { faIR } from "date-fns-jalali/locale";
import { toPersianDigits } from "./format";
import { minuteOfDayToLabel, utcToZoned, type CivilDate } from "./time";

function proxyDate(year: number, month: number, day: number): Date {
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

/** "۱۴۰۵/۰۶/۱۴" */
export function formatJalaliDate(instant: Date, timeZone: string): string {
  const { year, month, day } = utcToZoned(instant, timeZone);
  return toPersianDigits(formatJalali(proxyDate(year, month, day), "yyyy/MM/dd", { locale: faIR }));
}

/** "۱۴ شهریور ۱۴۰۵" */
export function formatJalaliLong(instant: Date, timeZone: string): string {
  const { year, month, day } = utcToZoned(instant, timeZone);
  return toPersianDigits(formatJalali(proxyDate(year, month, day), "d MMMM yyyy", { locale: faIR }));
}

/** "شنبه ۱۴ شهریور" */
export function formatJalaliWeekdayLong(instant: Date, timeZone: string): string {
  const { year, month, day } = utcToZoned(instant, timeZone);
  return toPersianDigits(formatJalali(proxyDate(year, month, day), "EEEE d MMMM", { locale: faIR }));
}

/** "۰۹:۳۰" in Persian digits. */
export function formatLocalTime(instant: Date, timeZone: string): string {
  const { minuteOfDay } = utcToZoned(instant, timeZone);
  return toPersianDigits(minuteOfDayToLabel(minuteOfDay));
}

/** "شنبه ۱۴ شهریور، ساعت ۰۹:۳۰" */
export function formatJalaliDateTime(instant: Date, timeZone: string): string {
  return `${formatJalaliWeekdayLong(instant, timeZone)}، ساعت ${formatLocalTime(instant, timeZone)}`;
}

/** Jalali rendering of a civil date string, for calendar headers. */
export function formatCivilJalali(date: CivilDate, pattern = "d MMMM yyyy"): string {
  const [year, month, day] = date.split("-").map(Number);
  return toPersianDigits(formatJalali(proxyDate(year, month, day), pattern, { locale: faIR }));
}

/** "شنبه" for a civil date. */
export function civilWeekdayName(date: CivilDate): string {
  const [year, month, day] = date.split("-").map(Number);
  return formatJalali(proxyDate(year, month, day), "EEEE", { locale: faIR });
}
