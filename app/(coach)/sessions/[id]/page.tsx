import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { canViewClient, requireCoach, visibleNoteFilter } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { formatJalaliDateTime } from "@/lib/jalali";
import { nowUtc } from "@/lib/time";
import { fa } from "@/lib/i18n/fa";
import {
  addSessionNoteAction,
  deleteSessionNoteAction,
} from "@/lib/actions/coaching";
import { cancelSessionAction, setSessionOutcomeAction } from "@/lib/actions/booking";
import { ActionForm, SubmitButton } from "@/components/form";
import {
  Badge,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Select,
  Textarea,
} from "@/components/ui";

export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireCoach();
  const { id } = await params;
  const practice = await getPracticeSettings();

  const session = await prisma.coachingSession.findUnique({
    where: { id },
    include: {
      client: { include: { user: { select: { name: true, email: true } } } },
      coach: { include: { user: { select: { name: true } } } },
      notes: {
        // The visibility filter is applied in the query, not the template: a client's
        // request must never load a PRIVATE row, because hiding it in the UI would still
        // ship its text in the rendered page.
        where: visibleNoteFilter(user),
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!session) notFound();
  if (!canViewClient(user, session.clientId)) notFound();

  const isPast = session.endsAt.getTime() < nowUtc().getTime();

  return (
    <>
      <PageHeader
        title={session.client.user.name ?? session.client.user.email}
        subtitle={formatJalaliDateTime(session.startsAt, practice.timezone)}
        action={
          <Link href={`/clients/${session.clientId}`} className="text-sm text-accent hover:underline">
            ← پرونده مراجع
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Badge tone={session.status === "SCHEDULED" ? "accent" : "neutral"}>
          {fa.sessionStatus[session.status]}
        </Badge>
        <span className="text-sm text-text-muted">کوچ: {session.coach.user.name ?? "—"}</span>
        {session.meetingUrl ? (
          <a
            href={session.meetingUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-accent hover:underline"
          >
            {fa.booking.meetingLink}
          </a>
        ) : null}
      </div>

      {session.status === "SCHEDULED" ? (
        <Card className="mb-8">
          <div className="flex flex-wrap items-center gap-3">
            {isPast ? (
              <>
                <ActionForm action={setSessionOutcomeAction} hideMessage>
                  <input type="hidden" name="sessionId" value={session.id} />
                  <input type="hidden" name="outcome" value="COMPLETED" />
                  <SubmitButton variant="secondary">ثبت به‌عنوان برگزارشده</SubmitButton>
                </ActionForm>
                <ActionForm action={setSessionOutcomeAction} hideMessage>
                  <input type="hidden" name="sessionId" value={session.id} />
                  <input type="hidden" name="outcome" value="NO_SHOW" />
                  <SubmitButton variant="secondary">عدم حضور مراجع</SubmitButton>
                </ActionForm>
              </>
            ) : null}
            <ActionForm action={cancelSessionAction} className="flex-1">
              <input type="hidden" name="sessionId" value={session.id} />
              <SubmitButton variant="danger">{fa.booking.cancel}</SubmitButton>
            </ActionForm>
          </div>
        </Card>
      ) : null}

      <h2 className="mb-3 text-lg font-bold">{fa.notes.title}</h2>

      <Card className="mb-6">
        <ActionForm action={addSessionNoteAction} className="space-y-3">
          <input type="hidden" name="sessionId" value={session.id} />
          <Field label="یادداشت">
            <Textarea name="body" required rows={4} placeholder="آنچه در جلسه گذشت…" />
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1">
              <Field
                label="سطح دسترسی"
                hint="یادداشت خصوصی هرگز برای مراجع نمایش داده نمی‌شود."
              >
                <Select name="visibility" defaultValue="PRIVATE">
                  <option value="PRIVATE">{fa.notes.private}</option>
                  <option value="SHARED">{fa.notes.shared}</option>
                </Select>
              </Field>
            </div>
            <SubmitButton>{fa.notes.add}</SubmitButton>
          </div>
        </ActionForm>
      </Card>

      {session.notes.length === 0 ? (
        <EmptyState title={fa.notes.empty} />
      ) : (
        <div className="space-y-3">
          {session.notes.map((note) => (
            <Card key={note.id}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <Badge tone={note.visibility === "SHARED" ? "success" : "neutral"}>
                  {note.visibility === "SHARED" ? fa.notes.shared : fa.notes.private}
                </Badge>
                <span className="text-xs text-text-muted">
                  {note.author.name ?? "—"} —{" "}
                  {formatJalaliDateTime(note.createdAt, practice.timezone)}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm">{note.body}</p>
              {note.authorId === user.id ? (
                <div className="mt-3">
                  <ActionForm action={deleteSessionNoteAction} hideMessage>
                    <input type="hidden" name="noteId" value={note.id} />
                    <SubmitButton variant="ghost">{fa.common.delete}</SubmitButton>
                  </ActionForm>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
