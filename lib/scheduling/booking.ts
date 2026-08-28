import { isSlotConflictError, prisma } from "@/lib/db";
import {
  packageStatusAfterChange,
  selectCreditPackage,
  shouldReturnCredit,
  type CreditPackage,
} from "./credits";

export type BookingResult =
  | { ok: true; sessionId: string }
  | { ok: false; reason: "SLOT_TAKEN" | "NO_CREDIT" | "COACH_NOT_FOUND" };

export type CancelResult =
  | { ok: true; creditReturned: boolean }
  | { ok: false; reason: "NOT_FOUND" | "ALREADY_CANCELLED" };

/**
 * Book a session, consuming one package credit.
 *
 * Everything happens in one transaction. Two things could otherwise go wrong:
 *
 *   1. Two clients take the same slot. The `coaching_session_no_overlap` exclusion
 *      constraint settles that in Postgres; we catch `23P01` and report it as a taken slot
 *      rather than a 500. Checking availability in application code first would not help —
 *      that check is exactly the race.
 *   2. A package is consumed past its limit. The credit decrement is a conditional UPDATE
 *      that only matches while credits remain, so a losing racer updates zero rows and the
 *      booking aborts.
 */
export async function bookSession(params: {
  clientId: string;
  coachId: string;
  startsAt: Date;
  durationMinutes: number;
  meetingUrl?: string | null;
  now?: Date;
}): Promise<BookingResult> {
  const now = params.now ?? new Date();
  const endsAt = new Date(params.startsAt.getTime() + params.durationMinutes * 60_000);

  try {
    const sessionId = await prisma.$transaction(async (tx) => {
      const coach = await tx.coachProfile.findUnique({
        where: { id: params.coachId },
        select: { id: true, defaultMeetingUrl: true },
      });
      if (!coach) throw new BookingError("COACH_NOT_FOUND");

      const packages = await tx.clientPackage.findMany({
        where: { clientId: params.clientId, status: "ACTIVE" },
        select: {
          id: true,
          sessionsTotal: true,
          sessionsUsed: true,
          expiresAt: true,
          status: true,
        },
      });

      const chosen = selectCreditPackage(packages as CreditPackage[], params.startsAt);
      if (!chosen) throw new BookingError("NO_CREDIT");

      // Conditional so a concurrent booking cannot push the package past its limit; the
      // `client_package_credits_in_range` CHECK constraint is the backstop underneath.
      const consumed = await tx.$executeRaw`
        UPDATE "ClientPackage"
           SET "sessionsUsed" = "sessionsUsed" + 1
         WHERE id = ${chosen.id}
           AND "sessionsUsed" < "sessionsTotal"
      `;
      if (consumed === 0) throw new BookingError("NO_CREDIT");

      const after = { ...chosen, sessionsUsed: chosen.sessionsUsed + 1 };
      await tx.clientPackage.update({
        where: { id: chosen.id },
        data: { status: packageStatusAfterChange(after, now) },
      });

      const session = await tx.coachingSession.create({
        data: {
          coachId: params.coachId,
          clientId: params.clientId,
          startsAt: params.startsAt,
          endsAt,
          status: "SCHEDULED",
          meetingUrl: params.meetingUrl ?? coach.defaultMeetingUrl,
          clientPackageId: chosen.id,
        },
        select: { id: true },
      });

      return session.id;
    });

    return { ok: true, sessionId };
  } catch (error) {
    if (isSlotConflictError(error)) return { ok: false, reason: "SLOT_TAKEN" };
    if (error instanceof BookingError) return { ok: false, reason: error.reason };
    throw error;
  }
}

/**
 * Cancel a session, returning the credit when the cancellation is timely.
 *
 * Guarded on `status: SCHEDULED` inside the transaction so a double-submit cannot return
 * the same credit twice.
 */
export async function cancelSession(params: {
  sessionId: string;
  cancelledById: string;
  reason?: string | null;
  cancellationWindowHours: number;
  now?: Date;
}): Promise<CancelResult> {
  const now = params.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    const session = await tx.coachingSession.findUnique({
      where: { id: params.sessionId },
      select: { id: true, status: true, startsAt: true, clientPackageId: true },
    });

    if (!session) return { ok: false, reason: "NOT_FOUND" } as const;
    if (session.status !== "SCHEDULED") {
      return { ok: false, reason: "ALREADY_CANCELLED" } as const;
    }

    const returnCredit = shouldReturnCredit(
      session.startsAt,
      now,
      params.cancellationWindowHours,
    );

    // Only the row still in SCHEDULED is updated, so a concurrent cancel gets zero rows
    // and never reaches the credit refund below.
    const cancelled = await tx.coachingSession.updateMany({
      where: { id: session.id, status: "SCHEDULED" },
      data: {
        status: "CANCELLED",
        cancelledById: params.cancelledById,
        cancelReason: params.reason ?? null,
        creditForfeited: !returnCredit,
      },
    });
    if (cancelled.count === 0) return { ok: false, reason: "ALREADY_CANCELLED" } as const;

    if (returnCredit && session.clientPackageId) {
      await tx.$executeRaw`
        UPDATE "ClientPackage"
           SET "sessionsUsed" = "sessionsUsed" - 1
         WHERE id = ${session.clientPackageId}
           AND "sessionsUsed" > 0
      `;

      const pkg = await tx.clientPackage.findUnique({
        where: { id: session.clientPackageId },
        select: {
          id: true,
          sessionsTotal: true,
          sessionsUsed: true,
          expiresAt: true,
          status: true,
        },
      });
      if (pkg) {
        await tx.clientPackage.update({
          where: { id: pkg.id },
          data: { status: packageStatusAfterChange(pkg as CreditPackage, now) },
        });
      }
    }

    return { ok: true, creditReturned: returnCredit } as const;
  });
}

class BookingError extends Error {
  constructor(readonly reason: "NO_CREDIT" | "COACH_NOT_FOUND") {
    super(reason);
  }
}

/** Busy intervals for a coach over a range, in the shape `getAvailableSlots` expects. */
export async function loadBusyIntervals(coachId: string, from: Date, to: Date) {
  const sessions = await prisma.coachingSession.findMany({
    where: {
      coachId,
      status: "SCHEDULED",
      startsAt: { lt: to },
      endsAt: { gt: from },
    },
    select: { startsAt: true, endsAt: true },
    orderBy: { startsAt: "asc" },
  });
  return sessions;
}
