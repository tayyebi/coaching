/**
 * The bookable slots for a coach — the single definition both the booking page and the
 * booking action use.
 *
 * They must agree: the page offers what this returns, and the action accepts only what
 * this returns. Deriving them from two different code paths is how a client ends up
 * booking 03:00 on a Friday.
 */

import { prisma } from "@/lib/db";
import { addDaysCivil, civilDateIn } from "@/lib/time";
import type { PracticeConfig } from "@/lib/practice";
import { getAvailableSlots, type Slot } from "./slots";

export async function getOfferedSlots(params: {
  coachId: string;
  days: number;
  practice: PracticeConfig;
  now?: Date;
}): Promise<Slot[]> {
  const now = params.now ?? new Date();
  const from = civilDateIn(now, params.practice.timezone);
  const to = addDaysCivil(from, params.days);

  const coach = await prisma.coachProfile.findUnique({
    where: { id: params.coachId },
    select: { defaultDurationMinutes: true, bufferMinutes: true },
  });
  if (!coach) return [];

  const [rules, overrides, busy] = await Promise.all([
    prisma.availabilityRule.findMany({
      where: { coachId: params.coachId },
      select: { weekday: true, startMinute: true, endMinute: true },
    }),
    prisma.availabilityException.findMany({
      where: { coachId: params.coachId },
      select: { date: true, isBlocked: true, startMinute: true, endMinute: true },
    }),
    prisma.coachingSession.findMany({
      where: {
        coachId: params.coachId,
        status: "SCHEDULED",
        endsAt: { gt: now },
      },
      select: { startsAt: true, endsAt: true },
    }),
  ]);

  return getAvailableSlots({
    timezone: params.practice.timezone,
    from,
    to,
    durationMinutes: coach.defaultDurationMinutes,
    bufferMinutes: coach.bufferMinutes,
    leadHours: params.practice.bookingLeadHours,
    now,
    rules,
    // `@db.Date` comes back as a Date at UTC midnight; the civil date is its UTC parts.
    overrides: overrides.map((o) => ({
      date: o.date.toISOString().slice(0, 10),
      isBlocked: o.isBlocked,
      startMinute: o.startMinute,
      endMinute: o.endMinute,
    })),
    busy,
  });
}
