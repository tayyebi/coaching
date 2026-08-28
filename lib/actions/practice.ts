"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canInvite, canManageAvailability, requireCoach, requireUser } from "@/lib/authz";
import { normalizeDigits } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import { startPackagePurchase } from "@/lib/payments/service";
import type { ActionState } from "./booking";

/** Replace a coach's weekly availability wholesale — simpler to reason about than diffing. */
export async function saveAvailabilityAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireCoach();
  const coachId = String(formData.get("coachId") ?? "") || user.coachProfileId;
  if (!canManageAvailability(user, coachId)) {
    return { ok: false, message: fa.auth.unauthorized };
  }

  // Rows arrive as `rule-<weekday>-start` / `-end`; an empty pair means the day is off.
  const rules: Array<{ coachId: string; weekday: number; startMinute: number; endMinute: number }> =
    [];

  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (const slot of ["morning", "evening"]) {
      const start = parseTime(formData.get(`rule-${weekday}-${slot}-start`));
      const end = parseTime(formData.get(`rule-${weekday}-${slot}-end`));
      if (start === null || end === null) continue;
      if (end <= start) {
        return { ok: false, message: "ساعت پایان باید بعد از ساعت شروع باشد." };
      }
      rules.push({ coachId, weekday, startMinute: start, endMinute: end });
    }
  }

  await prisma.$transaction([
    prisma.availabilityRule.deleteMany({ where: { coachId } }),
    prisma.availabilityRule.createMany({ data: rules }),
  ]);

  revalidatePath("/availability");
  return { ok: true, message: "زمان‌های در دسترس ذخیره شد." };
}

/** "09:30" (in either digit set) to a minute-of-day, or null when blank. */
function parseTime(value: FormDataEntryValue | null): number | null {
  const raw = normalizeDigits(String(value ?? "").trim());
  if (!raw) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export async function blockDateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireCoach();
  const coachId = String(formData.get("coachId") ?? "") || user.coachProfileId;
  if (!canManageAvailability(user, coachId)) {
    return { ok: false, message: fa.auth.unauthorized };
  }

  const date = String(formData.get("date") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, message: "تاریخ نامعتبر است." };
  }

  await prisma.availabilityException.upsert({
    where: { coachId_date: { coachId, date: new Date(`${date}T00:00:00Z`) } },
    update: { isBlocked: true, startMinute: null, endMinute: null },
    create: { coachId, date: new Date(`${date}T00:00:00Z`), isBlocked: true },
  });

  revalidatePath("/availability");
  return { ok: true, message: "روز مسدود شد." };
}

export async function unblockDateAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireCoach();
  const id = String(formData.get("exceptionId") ?? "");

  const exception = await prisma.availabilityException.findUnique({
    where: { id },
    select: { coachId: true },
  });
  if (!exception) return { ok: false, message: fa.common.error };
  if (!canManageAvailability(user, exception.coachId)) {
    return { ok: false, message: fa.auth.unauthorized };
  }

  await prisma.availabilityException.delete({ where: { id } });
  revalidatePath("/availability");
  return { ok: true, message: "محدودیت برداشته شد." };
}

/** Invite a coach or client. Owner only; this is the sole route into the app. */
export async function createInviteAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!canInvite(user)) return { ok: false, message: fa.auth.unauthorized };

  const parsed = z
    .object({
      email: z.string().trim().toLowerCase().pipe(z.email()),
      role: z.enum(["COACH", "CLIENT"]),
    })
    .safeParse({ email: formData.get("email"), role: formData.get("role") });

  if (!parsed.success) return { ok: false, message: "ایمیل معتبر وارد کنید." };

  const existing = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  });
  if (existing) return { ok: false, message: "این ایمیل از قبل حساب دارد." };

  await prisma.invite.create({
    data: {
      email: parsed.data.email,
      role: parsed.data.role,
      token: crypto.randomUUID(),
      invitedById: user.id,
      expiresAt: new Date(Date.now() + 14 * 86_400_000),
    },
  });

  revalidatePath("/clients");
  return {
    ok: true,
    message: `دعوت‌نامه ثبت شد. ${parsed.data.email} اکنون می‌تواند از صفحه ورود وارد شود.`,
  };
}

export async function savePackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== "OWNER") return { ok: false, message: fa.auth.unauthorized };

  const parsed = z
    .object({
      id: z.string().optional(),
      name: z.string().trim().min(1),
      sessionCount: z.coerce.number().int().positive(),
      // Entered in Toman, the unit people actually think in; stored in Rial.
      priceToman: z.coerce.number().int().positive(),
      validityDays: z.coerce.number().int().positive(),
    })
    .safeParse({
      id: formData.get("id") || undefined,
      name: formData.get("name"),
      sessionCount: normalizeDigits(String(formData.get("sessionCount") ?? "")),
      priceToman: normalizeDigits(String(formData.get("priceToman") ?? "")),
      validityDays: normalizeDigits(String(formData.get("validityDays") ?? "")),
    });

  if (!parsed.success) return { ok: false, message: "اطلاعات بسته کامل نیست." };

  const data = {
    name: parsed.data.name,
    sessionCount: parsed.data.sessionCount,
    priceRial: parsed.data.priceToman * 10,
    validityDays: parsed.data.validityDays,
  };

  if (parsed.data.id) {
    await prisma.package.update({ where: { id: parsed.data.id }, data });
  } else {
    await prisma.package.create({ data });
  }

  revalidatePath("/packages");
  revalidatePath("/portal/billing");
  return { ok: true, message: "بسته ذخیره شد." };
}

export async function togglePackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== "OWNER") return { ok: false, message: fa.auth.unauthorized };

  const id = String(formData.get("packageId") ?? "");
  const pkg = await prisma.package.findUnique({ where: { id }, select: { isActive: true } });
  if (!pkg) return { ok: false, message: fa.common.error };

  await prisma.package.update({ where: { id }, data: { isActive: !pkg.isActive } });
  revalidatePath("/packages");
  return { ok: true, message: "بسته به‌روز شد." };
}

/**
 * Start a package purchase and hand the browser to the gateway.
 *
 * Redirects on success, so it never returns in that case; the redirect is thrown outside
 * the try/catch that would otherwise swallow it.
 */
export async function purchasePackageAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (!user.clientProfileId) return { ok: false, message: fa.auth.unauthorized };

  const packageId = String(formData.get("packageId") ?? "");
  if (!packageId) return { ok: false, message: fa.common.error };

  const result = await startPackagePurchase({
    clientId: user.clientProfileId,
    packageId,
    appUrl: process.env.APP_URL ?? "http://localhost:3000",
  });

  if (!result.ok) return { ok: false, message: result.message };

  redirect(result.redirectUrl);
}
