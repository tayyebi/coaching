"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canViewClient, isCoach, requireUser } from "@/lib/authz";
import { fa } from "@/lib/i18n/fa";
import type { ActionState } from "./booking";

/**
 * Add a note to a session.
 *
 * Visibility is coach-controlled and defaults to PRIVATE: the safe default is the one where
 * nothing leaks. Clients cannot write notes at all.
 */
export async function addSessionNoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const parsed = z
    .object({
      sessionId: z.string().min(1),
      body: z.string().trim().min(1),
      visibility: z.enum(["PRIVATE", "SHARED"]).default("PRIVATE"),
    })
    .safeParse({
      sessionId: formData.get("sessionId"),
      body: formData.get("body"),
      visibility: formData.get("visibility") ?? "PRIVATE",
    });

  if (!parsed.success) return { ok: false, message: "متن یادداشت را وارد کنید." };

  await prisma.sessionNote.create({
    data: {
      sessionId: parsed.data.sessionId,
      authorId: user.id,
      body: parsed.data.body,
      visibility: parsed.data.visibility,
    },
  });

  revalidatePath(`/sessions/${parsed.data.sessionId}`);
  return { ok: true, message: "یادداشت ثبت شد." };
}

export async function deleteSessionNoteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const noteId = String(formData.get("noteId") ?? "");
  const note = await prisma.sessionNote.findUnique({
    where: { id: noteId },
    select: { sessionId: true, authorId: true },
  });
  if (!note) return { ok: false, message: fa.common.error };
  // A coach may only delete their own notes, not a colleague's record of a session.
  if (note.authorId !== user.id) return { ok: false, message: fa.auth.unauthorized };

  await prisma.sessionNote.delete({ where: { id: noteId } });
  revalidatePath(`/sessions/${note.sessionId}`);
  return { ok: true, message: "یادداشت حذف شد." };
}

export async function createGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const parsed = z
    .object({
      clientId: z.string().min(1),
      title: z.string().trim().min(1),
      description: z.string().trim().optional(),
    })
    .safeParse({
      clientId: formData.get("clientId"),
      title: formData.get("title"),
      description: formData.get("description") ?? undefined,
    });

  if (!parsed.success) return { ok: false, message: "عنوان هدف را وارد کنید." };

  await prisma.goal.create({
    data: {
      clientId: parsed.data.clientId,
      title: parsed.data.title,
      description: parsed.data.description || null,
      createdById: user.id,
    },
  });

  revalidatePath(`/clients/${parsed.data.clientId}`);
  revalidatePath("/portal/goals");
  return { ok: true, message: "هدف ثبت شد." };
}

export async function setGoalStatusAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const goalId = String(formData.get("goalId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["ACTIVE", "ACHIEVED", "DROPPED"].includes(status)) {
    return { ok: false, message: fa.common.error };
  }

  const goal = await prisma.goal.update({
    where: { id: goalId },
    data: { status: status as "ACTIVE" | "ACHIEVED" | "DROPPED" },
    select: { clientId: true },
  });

  revalidatePath(`/clients/${goal.clientId}`);
  revalidatePath("/portal/goals");
  return { ok: true, message: "وضعیت هدف به‌روز شد." };
}

export async function createActionItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!isCoach(user)) return { ok: false, message: fa.auth.unauthorized };

  const parsed = z
    .object({
      clientId: z.string().min(1),
      goalId: z.string().optional(),
      title: z.string().trim().min(1),
    })
    .safeParse({
      clientId: formData.get("clientId"),
      goalId: formData.get("goalId") || undefined,
      title: formData.get("title"),
    });

  if (!parsed.success) return { ok: false, message: "عنوان اقدام را وارد کنید." };

  await prisma.actionItem.create({
    data: {
      clientId: parsed.data.clientId,
      goalId: parsed.data.goalId || null,
      title: parsed.data.title,
    },
  });

  revalidatePath(`/clients/${parsed.data.clientId}`);
  revalidatePath("/portal/goals");
  return { ok: true, message: "اقدام ثبت شد." };
}

/**
 * Tick or untick an action item.
 *
 * Clients may complete their own — that is the point of the accountability loop — so this
 * checks resource ownership rather than role.
 */
export async function toggleActionItemAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const itemId = String(formData.get("itemId") ?? "");

  const item = await prisma.actionItem.findUnique({
    where: { id: itemId },
    select: { id: true, clientId: true, completedAt: true },
  });
  if (!item) return { ok: false, message: fa.common.error };
  if (!canViewClient(user, item.clientId)) {
    return { ok: false, message: fa.auth.unauthorized };
  }

  await prisma.actionItem.update({
    where: { id: item.id },
    data: { completedAt: item.completedAt ? null : new Date() },
  });

  revalidatePath(`/clients/${item.clientId}`);
  revalidatePath("/portal/goals");
  revalidatePath("/portal");
  return { ok: true, message: "به‌روز شد." };
}
