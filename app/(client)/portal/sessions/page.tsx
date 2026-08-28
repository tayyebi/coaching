import { prisma } from "@/lib/db";
import { requireClient, visibleNoteFilter } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { formatJalaliDateTime } from "@/lib/jalali";
import { nowUtc } from "@/lib/time";
import { formatNumber } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import { cancelSessionAction } from "@/lib/actions/booking";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";

const STATUS_TONE = {
  SCHEDULED: "accent",
  COMPLETED: "success",
  CANCELLED: "neutral",
  NO_SHOW: "warning",
} as const;

export default async function ClientSessionsPage() {
  const user = await requireClient();
  const practice = await getPracticeSettings();

  const sessions = await prisma.coachingSession.findMany({
    where: { clientId: user.clientProfileId },
    include: {
      coach: { include: { user: { select: { name: true } } } },
      notes: {
        // A client's query filters to SHARED, so a PRIVATE note is never fetched and
        // therefore never reaches the rendered page.
        where: visibleNoteFilter(user),
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { startsAt: "desc" },
  });

  const now = nowUtc();
  const upcoming = sessions.filter(
    (s) => s.status === "SCHEDULED" && s.endsAt.getTime() > now.getTime(),
  );
  const past = sessions.filter((s) => !upcoming.includes(s));

  return (
    <>
      <PageHeader
        title={fa.nav.sessions}
        subtitle={fa.booking.cancellationNotice(formatNumber(practice.cancellationWindowHours))}
        action={<ButtonLink href="/portal/book">{fa.nav.book}</ButtonLink>}
      />

      <h2 className="mb-3 text-lg font-bold">پیش‌رو</h2>
      {upcoming.length === 0 ? (
        <EmptyState title="جلسه‌ای در پیش ندارید" />
      ) : (
        <div className="space-y-3">
          {upcoming.map((session) => (
            <Card key={session.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {formatJalaliDateTime(session.startsAt, practice.timezone)}
                  </p>
                  <p className="mt-1 text-sm text-text-muted">
                    با {session.coach.user.name ?? "کوچ"}
                  </p>
                  {session.meetingUrl ? (
                    <a
                      href={session.meetingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-block text-sm text-accent hover:underline"
                    >
                      {fa.booking.meetingLink} ←
                    </a>
                  ) : null}
                </div>
                <ActionForm action={cancelSessionAction}>
                  <input type="hidden" name="sessionId" value={session.id} />
                  <SubmitButton variant="danger">{fa.booking.cancel}</SubmitButton>
                </ActionForm>
              </div>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-8 text-lg font-bold">گذشته</h2>
      {past.length === 0 ? (
        <EmptyState title="هنوز جلسه‌ای برگزار نشده است" />
      ) : (
        <div className="space-y-3">
          {past.map((session) => (
            <Card key={session.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-medium">
                  {formatJalaliDateTime(session.startsAt, practice.timezone)}
                </p>
                <Badge tone={STATUS_TONE[session.status]}>
                  {fa.sessionStatus[session.status]}
                </Badge>
              </div>

              {session.notes.length > 0 ? (
                <div className="mt-4 space-y-3 border-t border-border pt-4">
                  <p className="text-sm font-medium">{fa.notes.title}</p>
                  {session.notes.map((note) => (
                    <div key={note.id}>
                      <p className="whitespace-pre-wrap text-sm">{note.body}</p>
                      <p className="mt-1 text-xs text-text-muted">
                        {note.author.name ?? "کوچ"}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
