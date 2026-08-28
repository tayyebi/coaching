import Link from "next/link";
import { requireCoach } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getPastSessions, getUpcomingSessions } from "@/lib/queries";
import { formatJalaliDateTime } from "@/lib/jalali";
import { fa } from "@/lib/i18n/fa";
import { Badge, DataList, DataRow, EmptyState, PageHeader } from "@/components/ui";

const STATUS_TONE = {
  SCHEDULED: "accent",
  COMPLETED: "success",
  CANCELLED: "neutral",
  NO_SHOW: "warning",
} as const;

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const user = await requireCoach();
  const practice = await getPracticeSettings();
  const { scope } = await searchParams;

  // The owner oversees the whole practice; a coach sees only their own column.
  const allCoaches = scope === "practice" && user.role === "OWNER";
  const filter = allCoaches ? {} : { coachId: user.coachProfileId };

  const [upcoming, past] = await Promise.all([
    getUpcomingSessions({ ...filter, limit: 100 }),
    getPastSessions({ ...filter, limit: 30 }),
  ]);

  return (
    <>
      <PageHeader
        title={fa.nav.schedule}
        subtitle={allCoaches ? "همه کوچ‌های مرکز" : "جلسات شما"}
        action={
          user.role === "OWNER" ? (
            <Link
              href={allCoaches ? "/schedule" : "/schedule?scope=practice"}
              className="text-sm text-accent hover:underline"
            >
              {allCoaches ? "فقط جلسات من" : "نمایش همه کوچ‌ها"}
            </Link>
          ) : null
        }
      />

      <h2 className="mb-3 text-lg font-bold">پیش‌رو</h2>
      {upcoming.length === 0 ? (
        <EmptyState title="جلسه‌ای در پیش نیست" />
      ) : (
        <DataList>
          {upcoming.map((session) => (
            <DataRow key={session.id}>
              <div className="min-w-0">
                <Link href={`/sessions/${session.id}`} className="font-medium hover:text-accent">
                  {session.client.user.name ?? session.client.user.email}
                </Link>
                <p className="text-sm text-text-muted">
                  {formatJalaliDateTime(session.startsAt, practice.timezone)}
                  {allCoaches ? ` — ${session.coach.user.name ?? ""}` : ""}
                </p>
              </div>
              <Badge tone={STATUS_TONE[session.status]}>
                {fa.sessionStatus[session.status]}
              </Badge>
            </DataRow>
          ))}
        </DataList>
      )}

      <h2 className="mb-3 mt-8 text-lg font-bold">گذشته</h2>
      {past.length === 0 ? (
        <EmptyState title="هنوز جلسه‌ای برگزار نشده است" />
      ) : (
        <DataList>
          {past.map((session) => (
            <DataRow key={session.id}>
              <div className="min-w-0">
                <Link href={`/sessions/${session.id}`} className="font-medium hover:text-accent">
                  {session.client.user.name ?? "—"}
                </Link>
                <p className="text-sm text-text-muted">
                  {formatJalaliDateTime(session.startsAt, practice.timezone)}
                </p>
              </div>
              <Badge tone={STATUS_TONE[session.status]}>
                {fa.sessionStatus[session.status]}
              </Badge>
            </DataRow>
          ))}
        </DataList>
      )}
    </>
  );
}
