/**
 * Slot generation.
 *
 * Deliberately pure: no database access, no `new Date()`, no ambient timezone. The caller
 * fetches rules, exceptions and busy intervals and passes them in, and `now` is an argument.
 * That is what makes the fiddliest logic in the app testable without a database or a clock.
 */

import {
  addDaysCivil,
  civilDateIn,
  civilDateRange,
  civilWeekday,
  overlaps,
  zonedToUtc,
  type CivilDate,
} from "@/lib/time";

export type AvailabilityWindow = {
  weekday: number; // 0 = Saturday ... 6 = Friday
  startMinute: number;
  endMinute: number;
};

export type AvailabilityOverride = {
  date: CivilDate;
  isBlocked: boolean;
  startMinute: number | null;
  endMinute: number | null;
};

export type BusyInterval = {
  startsAt: Date;
  endsAt: Date;
};

export type Slot = {
  startsAt: Date;
  endsAt: Date;
};

export type SlotQuery = {
  timezone: string;
  /** Inclusive civil-date bounds, in practice-local terms. */
  from: CivilDate;
  to: CivilDate;
  durationMinutes: number;
  bufferMinutes: number;
  /** A slot must start at least this many hours out to still be bookable. */
  leadHours: number;
  now: Date;
  rules: AvailabilityWindow[];
  overrides: AvailabilityOverride[];
  busy: BusyInterval[];
};

/**
 * The windows a given day actually offers.
 *
 * An override wins outright over the weekly rules for that date: a blocked day yields
 * nothing, and an open override replaces the day's rules rather than adding to them, so a
 * coach opening an unusual Friday morning does not also inherit their usual Friday hours.
 */
function windowsForDate(
  date: CivilDate,
  rules: AvailabilityWindow[],
  overrides: AvailabilityOverride[],
): Array<{ startMinute: number; endMinute: number }> {
  const override = overrides.find((o) => o.date === date);

  if (override) {
    if (override.isBlocked) return [];
    if (override.startMinute === null || override.endMinute === null) return [];
    return [{ startMinute: override.startMinute, endMinute: override.endMinute }];
  }

  const weekday = civilWeekday(date);
  return rules
    .filter((r) => r.weekday === weekday)
    .map((r) => ({ startMinute: r.startMinute, endMinute: r.endMinute }));
}

export function getAvailableSlots(query: SlotQuery): Slot[] {
  const {
    timezone,
    from,
    to,
    durationMinutes,
    bufferMinutes,
    leadHours,
    now,
    rules,
    overrides,
    busy,
  } = query;

  if (durationMinutes <= 0) return [];

  const earliestStart = new Date(now.getTime() + leadHours * 3_600_000);
  const stride = durationMinutes + bufferMinutes;

  // A day's windows are expressed in local wall-clock time, so a slot late on the last day
  // can still be in range after conversion. Generate one extra day at each edge and clip.
  const candidateDates = civilDateRange(addDaysCivil(from, -1), addDaysCivil(to, 1));
  const rangeStart = zonedToUtc(from, 0, timezone);
  const rangeEnd = zonedToUtc(addDaysCivil(to, 1), 0, timezone);

  // A booked session blocks its own time *and* the buffer after it. Applying the same
  // expansion to the candidate makes the test symmetric, so a candidate is rejected both
  // when it runs into a session and when a session runs into it.
  const busyExpanded = busy.map((b) => ({
    startsAt: b.startsAt,
    endsAt: new Date(b.endsAt.getTime() + bufferMinutes * 60_000),
  }));

  const slots: Slot[] = [];

  for (const date of candidateDates) {
    for (const window of windowsForDate(date, rules, overrides)) {
      for (
        let minute = window.startMinute;
        minute + durationMinutes <= window.endMinute;
        minute += stride
      ) {
        const startsAt = zonedToUtc(date, minute, timezone);
        const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

        if (startsAt.getTime() < rangeStart.getTime()) continue;
        if (startsAt.getTime() >= rangeEnd.getTime()) continue;
        if (startsAt.getTime() < earliestStart.getTime()) continue;

        const claimedUntil = new Date(endsAt.getTime() + bufferMinutes * 60_000);
        const taken = busyExpanded.some((b) =>
          overlaps(startsAt, claimedUntil, b.startsAt, b.endsAt),
        );
        if (taken) continue;

        slots.push({ startsAt, endsAt });
      }
    }
  }

  return slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Slots bucketed by the practice-local civil date they fall on, for calendar rendering. */
export function groupSlotsByDate(
  slots: Slot[],
  timezone: string,
): Map<CivilDate, Slot[]> {
  const grouped = new Map<CivilDate, Slot[]>();
  for (const slot of slots) {
    const date = civilDateIn(slot.startsAt, timezone);
    const bucket = grouped.get(date);
    if (bucket) bucket.push(slot);
    else grouped.set(date, [slot]);
  }
  return grouped;
}
