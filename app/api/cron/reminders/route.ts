import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { isAuthorizedCron } from "@/lib/cron";
import { getPracticeSettings } from "@/lib/practice";
import { formatJalaliDateTime } from "@/lib/jalali";
import { sendEmail } from "@/lib/notify";

export const dynamic = "force-dynamic";

const WINDOWS = [
  { kind: "REMINDER_24H" as const, hoursAhead: 24, label: "فردا" },
  { kind: "REMINDER_1H" as const, hoursAhead: 1, label: "به‌زودی" },
];

/**
 * Session reminders at 24h and 1h.
 *
 * Idempotency comes from `NotificationLog`'s unique (sessionId, kind): the insert is
 * attempted first and a duplicate-key error means someone already sent it, so a re-run —
 * or two overlapping cron invocations — sends nothing twice.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const practice = await getPracticeSettings();
  const now = new Date();
  let sent = 0;

  for (const window of WINDOWS) {
    // Sessions whose start falls inside the next `hoursAhead`, not yet reminded for this kind.
    const upcoming = await prisma.coachingSession.findMany({
      where: {
        status: "SCHEDULED",
        startsAt: {
          gt: now,
          lte: new Date(now.getTime() + window.hoursAhead * 3_600_000),
        },
        notificationsSent: { none: { kind: window.kind } },
      },
      include: {
        client: { include: { user: { select: { email: true, name: true } } } },
        coach: { include: { user: { select: { name: true } } } },
      },
      take: 200,
    });

    for (const session of upcoming) {
      try {
        // Claim first. If this throws on the unique constraint, another run already sent it.
        await prisma.notificationLog.create({
          data: { sessionId: session.id, kind: window.kind },
        });
      } catch {
        continue;
      }

      const when = formatJalaliDateTime(session.startsAt, practice.timezone);
      await sendEmail({
        to: session.client.user.email,
        subject: `یادآوری جلسه کوچینگ (${window.label})`,
        text: [
          `${session.client.user.name ?? ""} عزیز،`,
          `جلسه شما با ${session.coach.user.name ?? "کوچ"} در ${when} برگزار می‌شود.`,
          session.meetingUrl ? `لینک جلسه: ${session.meetingUrl}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      });
      sent += 1;
    }
  }

  return NextResponse.json({ sent });
}
