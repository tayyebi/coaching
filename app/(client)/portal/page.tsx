import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireClient } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getClientCredits, getUpcomingSessions } from "@/lib/queries";
import { formatJalaliDate, formatJalaliDateTime } from "@/lib/jalali";
import { formatNumber } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import { toggleActionItemAction } from "@/lib/actions/coaching";
import { ActionForm } from "@/components/form";
import {
  ButtonLink,
  Card,
  DataList,
  DataRow,
  EmptyState,
  PageHeader,
  StatTile,
} from "@/components/ui";

export default async function PortalPage() {
  const user = await requireClient();
  const practice = await getPracticeSettings();

  const [credits, upcoming, openItems, activeGoals] = await Promise.all([
    getClientCredits(user.clientProfileId),
    getUpcomingSessions({ clientId: user.clientProfileId, limit: 5 }),
    prisma.actionItem.findMany({
      where: { clientId: user.clientProfileId, completedAt: null },
      include: { goal: { select: { title: true } } },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
      take: 6,
    }),
    prisma.goal.count({ where: { clientId: user.clientProfileId, status: "ACTIVE" } }),
  ]);

  const nextSession = upcoming[0];

  return (
    <>
      <PageHeader
        title={`سلام${user.name ? `، ${user.name}` : ""}`}
        action={<ButtonLink href="/portal/book">{fa.nav.book}</ButtonLink>}
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatTile
          label={fa.packages.remaining}
          value={formatNumber(credits.totalRemaining)}
          hint={credits.totalRemaining === 0 ? fa.booking.noCredit : undefined}
        />
        <StatTile label="اهداف در جریان" value={formatNumber(activeGoals)} />
        <StatTile label="اقدام‌های باز" value={formatNumber(openItems.length)} />
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 text-lg font-bold">جلسه بعدی</h2>
          {nextSession ? (
            <Card>
              <p className="text-lg font-medium">
                {formatJalaliDateTime(nextSession.startsAt, practice.timezone)}
              </p>
              <p className="mt-1 text-sm text-text-muted">
                با {nextSession.coach.user.name ?? "کوچ"}
              </p>
              {nextSession.meetingUrl ? (
                <a
                  href={nextSession.meetingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block text-sm text-accent hover:underline"
                >
                  {fa.booking.meetingLink} ←
                </a>
              ) : null}
            </Card>
          ) : (
            <EmptyState
              title="جلسه‌ای در پیش ندارید"
              action={<ButtonLink href="/portal/book">{fa.nav.book}</ButtonLink>}
            />
          )}

          {upcoming.length > 1 ? (
            <div className="mt-4">
              <DataList>
                {upcoming.slice(1).map((session) => (
                  <DataRow key={session.id}>
                    <span className="text-sm">
                      {formatJalaliDateTime(session.startsAt, practice.timezone)}
                    </span>
                    <span className="text-sm text-text-muted">
                      {session.coach.user.name ?? ""}
                    </span>
                  </DataRow>
                ))}
              </DataList>
            </div>
          ) : null}
        </section>

        <section>
          <h2 className="mb-3 text-lg font-bold">{fa.goals.actionItems}</h2>
          {openItems.length === 0 ? (
            <EmptyState title="اقدام بازی ندارید" />
          ) : (
            <DataList>
              {openItems.map((item) => (
                <DataRow key={item.id}>
                  <div className="flex min-w-0 items-center gap-3">
                    <ActionForm action={toggleActionItemAction} hideMessage>
                      <input type="hidden" name="itemId" value={item.id} />
                      <button
                        type="submit"
                        aria-label={fa.goals.done}
                        className="grid size-5 place-items-center rounded-md border border-border text-xs"
                      />
                    </ActionForm>
                    <div className="min-w-0">
                      <p className="truncate text-sm">{item.title}</p>
                      {item.goal ? (
                        <p className="truncate text-xs text-text-muted">{item.goal.title}</p>
                      ) : null}
                    </div>
                  </div>
                  {item.dueAt ? (
                    <span className="text-xs text-text-muted">
                      {formatJalaliDate(item.dueAt, practice.timezone)}
                    </span>
                  ) : null}
                </DataRow>
              ))}
            </DataList>
          )}
          <Link href="/portal/goals" className="mt-3 inline-block text-sm text-accent hover:underline">
            همه اهداف ←
          </Link>
        </section>
      </div>
    </>
  );
}
