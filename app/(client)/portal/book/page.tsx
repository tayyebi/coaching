import Link from "next/link";
import { requireClient } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getClientCredits, getCoaches } from "@/lib/queries";
import { getOfferedSlots } from "@/lib/scheduling/offer";
import { groupSlotsByDate } from "@/lib/scheduling/slots";
import { civilWeekdayName, formatCivilJalali, formatLocalTime } from "@/lib/jalali";
import { formatNumber } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import { bookSessionAction } from "@/lib/actions/booking";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";

export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ coach?: string }>;
}) {
  const user = await requireClient();
  const practice = await getPracticeSettings();
  const { coach: coachParam } = await searchParams;

  const [coaches, credits] = await Promise.all([
    getCoaches(),
    getClientCredits(user.clientProfileId),
  ]);

  if (coaches.length === 0) {
    return (
      <>
        <PageHeader title={fa.nav.book} />
        <EmptyState title="هنوز کوچی در مرکز ثبت نشده است" />
      </>
    );
  }

  const selectedCoach = coaches.find((c) => c.id === coachParam) ?? coaches[0];

  // The page offers exactly what the action will accept — both call getOfferedSlots.
  const slots = await getOfferedSlots({
    coachId: selectedCoach.id,
    days: 30,
    practice,
  });
  const byDate = groupSlotsByDate(slots, practice.timezone);

  return (
    <>
      <PageHeader
        title={fa.nav.book}
        subtitle={fa.booking.leadTimeNotice(formatNumber(practice.bookingLeadHours))}
      />

      {credits.totalRemaining === 0 ? (
        <div className="mb-6">
          <Alert tone="warning">
            {fa.booking.noCredit}{" "}
            <Link href="/portal/billing" className="font-medium underline">
              {fa.packages.buy}
            </Link>
          </Alert>
        </div>
      ) : (
        <p className="mb-6 text-sm text-text-muted">
          {fa.packages.remaining}: {formatNumber(credits.totalRemaining)}
        </p>
      )}

      {coaches.length > 1 ? (
        <div className="mb-6 flex flex-wrap gap-2">
          {coaches.map((coach) => (
            <Link
              key={coach.id}
              href={`/portal/book?coach=${coach.id}`}
              className={`rounded-xl border px-4 py-2 text-sm transition-colors ${
                coach.id === selectedCoach.id
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-border hover:bg-surface-muted"
              }`}
            >
              {coach.user.name ?? coach.user.email}
            </Link>
          ))}
        </div>
      ) : null}

      {byDate.size === 0 ? (
        <EmptyState title={fa.booking.noSlots} />
      ) : (
        <div className="space-y-4">
          {[...byDate.entries()].map(([date, daySlots]) => (
            <Card key={date}>
              <h3 className="mb-3 font-medium">
                {civilWeekdayName(date)} — {formatCivilJalali(date)}
              </h3>
              <div className="flex flex-wrap gap-2">
                {daySlots.map((slot) => (
                  <ActionForm key={slot.startsAt.toISOString()} action={bookSessionAction}>
                    <input type="hidden" name="coachId" value={selectedCoach.id} />
                    <input
                      type="hidden"
                      name="startsAt"
                      value={slot.startsAt.toISOString()}
                    />
                    <SubmitButton
                      variant="secondary"
                      className="tabular-nums"
                      pendingLabel="…"
                    >
                      {formatLocalTime(slot.startsAt, practice.timezone)}
                    </SubmitButton>
                  </ActionForm>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <p className="mt-8 text-sm text-text-muted">
        {fa.booking.cancellationNotice(formatNumber(practice.cancellationWindowHours))}
      </p>
      <div className="mt-4">
        <ButtonLink href="/portal/sessions" variant="ghost">
          {fa.nav.sessions} ←
        </ButtonLink>
      </div>
    </>
  );
}
