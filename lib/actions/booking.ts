"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canViewClient, isCoach, requireUser } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { bookSession, cancelSession } from "@/lib/scheduling/booking";
import { getOfferedSlots } from "@/lib/scheduling/offer";
import { fa } from "@/lib/i18n/fa";

export type ActionState = { ok: boolean; message: string } | null;

const bookSchema = z.object({
  coachId: z.string().min(1),
  startsAt: z.string().min(1),
});

/**
 * Book a slot for the signed-in client.
 *
 * `startsAt` arrives as a UTC ISO string chosen from the server-rendered slot list, so it
 * is re-validated here: the client could post any instant, and the only thing standing
 * between that and a booking outside the coach's hours is this check.
 */
export async function bookSessionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!user.clientProfileId) return { ok: false, message: fa.auth.unauthorized };

  const parsed = bookSchema.safeParse({
    coachId: formData.get("coachId"),
    startsAt: formData.get("startsAt"),
  });
  if (!parsed.success) return { ok: false, message: fa.common.error };

  const startsAt = new Date(parsed.data.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { ok: false, message: fa.common.error };

  const practice = await getPracticeSettings();
  const coach = await prisma.coachProfile.findUnique({
    where: { id: parsed.data.coachId },
    select: { defaultDurationMinutes: true },
  });
  if (!coach) return { ok: false, message: fa.common.error };

  // Re-derive the offered slots server-side and require an exact match. Without this a
  // crafted request could book 03:00 on a day the coach does not work.
  const slots = await getOfferedSlots({
    coachId: parsed.data.coachId,
    days: 60,
    practice,
  });
  const offered = slots.some((slot) => slot.startsAt.getTime() === startsAt.getTime());
  if (!offered) return { ok: false, message: fa.booking.slotTaken };

  const result = await bookSession({
    clientId: user.clientProfileId,
    coachId: parsed.data.coachId,
    startsAt,
    durationMinutes: coach.defaultDurationMinutes,
  });

  if (!result.ok) {
    const messages = {
      SLOT_TAKEN: fa.booking.slotTaken,
      NO_CREDIT: fa.booking.noCredit,
      COACH_NOT_FOUND: fa.common.error,
    } as const;
    return { ok: false, message: messages[result.reason] };
  }

  revalidatePath("/portal");
  revalidatePath("/portal/book");
  revalidatePath("/portal/sessions");
  revalidatePath("/schedule");
  return { ok: true, message: fa.booking.booked };
}

/** Cancel a session. A client may cancel their own; a coach may cancel any. */
export async function cancelSessionAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const sessionId = String(formData.get("sessionId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim() || null;
  if (!sessionId) return { ok: false, message: fa.common.error };

  const session = await prisma.coachingSession.findUnique({
    where: { id: sessionId },
    select: { clientId: true },
  });
  if (!session) return { ok: false, message: fa.common.error };
  if (!canViewClient(user, session.clientId)) {
    return { ok: false, message: fa.auth.unauthorized };
  }

  const practice = await getPracticeSettings();
  const result = await cancelSession({
    sessionId,
    cancelledById: user.id,
    reason,
    cancellationWindowHours: practice.cancellationWindowHours,
  });

  if (!result.ok) return { ok: false, message: fa.common.error };

  revalidatePath("/portal");
  revalidatePath("/portal/sessions");
  revalidatePath("/schedule");
  return {
    ok: true,
    message: result.creditReturned
      ? `${fa.booking.cancelled} ${fa.booking.creditReturned}`
      : `${fa.booking.cancelled} ${fa.booking.creditForfeited}`,
  };
}

/** Mark a past session as held or missed. Coaches only. */
export async function setSessionOutcomeAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const sessionId = String(formData.get("sessionId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  if (outcome !== "COMPLETED" && outcome !== "NO_SHOW") {
    return { ok: false, message: fa.common.error };
  }

  await prisma.coachingSession.updateMany({
    where: { id: sessionId, status: "SCHEDULED" },
    data: { status: outcome },
  });

  revalidatePath("/schedule");
  revalidatePath(`/sessions/${sessionId}`);
  return { ok: true, message: "وضعیت جلسه ثبت شد." };
}
