import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { canViewClient, requireCoach } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getClientCredits, getPastSessions, getUpcomingSessions } from "@/lib/queries";
import { formatJalaliDate, formatJalaliDateTime } from "@/lib/jalali";
import { formatNumber } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import {
  createActionItemAction,
  createGoalAction,
  setGoalStatusAction,
  toggleActionItemAction,
} from "@/lib/actions/coaching";
import { ActionForm, SubmitButton } from "@/components/form";
import {
  Badge,
  Card,
  DataList,
  DataRow,
  EmptyState,
  Field,
  Input,
  PageHeader,
  StatTile,
  Textarea,
} from "@/components/ui";

const GOAL_TONE = { ACTIVE: "accent", ACHIEVED: "success", DROPPED: "neutral" } as const;

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireCoach();
  const { id } = await params;
  if (!canViewClient(user, id)) notFound();

  const practice = await getPracticeSettings();

  const client = await prisma.clientProfile.findUnique({
    where: { id },
    include: { user: true, primaryCoach: { select: { name: true } } },
  });
  if (!client) notFound();

  const [goals, credits, upcoming, past, openItems] = await Promise.all([
    prisma.goal.findMany({
      where: { clientId: id },
      include: { actionItems: { orderBy: { createdAt: "asc" } } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    }),
    getClientCredits(id),
    getUpcomingSessions({ clientId: id, limit: 5 }),
    getPastSessions({ clientId: id, limit: 10 }),
    prisma.actionItem.count({ where: { clientId: id, completedAt: null } }),
  ]);

  return (
    <>
      <PageHeader
        title={client.user.name ?? client.user.email}
        subtitle={client.user.phone ?? undefined}
        action={
          <Link href="/clients" className="text-sm text-accent hover:underline">
            ← {fa.nav.clients}
          </Link>
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <StatTile label={fa.packages.remaining} value={formatNumber(credits.totalRemaining)} />
        <StatTile label="اقدام‌های باز" value={formatNumber(openItems)} />
        <StatTile label="جلسات برگزارشده" value={formatNumber(past.length)} />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <section>
          <h2 className="mb-3 text-lg font-bold">{fa.goals.title}</h2>

          <Card className="mb-4">
            <ActionForm action={createGoalAction} className="space-y-3">
              <input type="hidden" name="clientId" value={id} />
              <Field label="عنوان هدف">
                <Input name="title" required placeholder="مثلاً: بهبود مهارت مذاکره" />
              </Field>
              <Field label="توضیح">
                <Textarea name="description" rows={2} />
              </Field>
              <SubmitButton>{fa.goals.add}</SubmitButton>
            </ActionForm>
          </Card>

          {goals.length === 0 ? (
            <EmptyState title={fa.goals.empty} />
          ) : (
            <div className="space-y-4">
              {goals.map((goal) => (
                <Card key={goal.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-medium">{goal.title}</h3>
                      {goal.description ? (
                        <p className="mt-1 text-sm text-text-muted">{goal.description}</p>
                      ) : null}
                    </div>
                    <Badge tone={GOAL_TONE[goal.status]}>{fa.goalStatus[goal.status]}</Badge>
                  </div>

                  <ul className="mt-4 space-y-2">
                    {goal.actionItems.length === 0 ? (
                      <li className="text-sm text-text-muted">{fa.goals.noActionItems}</li>
                    ) : (
                      goal.actionItems.map((item) => (
                        <li key={item.id} className="flex items-center gap-3">
                          <ActionForm action={toggleActionItemAction} hideMessage>
                            <input type="hidden" name="itemId" value={item.id} />
                            <button
                              type="submit"
                              aria-label={fa.goals.done}
                              className={`grid size-5 place-items-center rounded-md border text-xs ${
                                item.completedAt
                                  ? "border-success bg-success-soft text-success"
                                  : "border-border"
                              }`}
                            >
                              {item.completedAt ? "✓" : ""}
                            </button>
                          </ActionForm>
                          <span
                            className={`flex-1 text-sm ${
                              item.completedAt ? "text-text-muted line-through" : ""
                            }`}
                          >
                            {item.title}
                          </span>
                          {item.dueAt ? (
                            <span className="text-xs text-text-muted">
                              {formatJalaliDate(item.dueAt, practice.timezone)}
                            </span>
                          ) : null}
                        </li>
                      ))
                    )}
                  </ul>

                  <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4">
                    <ActionForm action={createActionItemAction} className="flex flex-1 items-end gap-2" hideMessage>
                      <input type="hidden" name="clientId" value={id} />
                      <input type="hidden" name="goalId" value={goal.id} />
                      <Input name="title" required placeholder={fa.goals.addActionItem} />
                      <SubmitButton variant="secondary">{fa.common.add}</SubmitButton>
                    </ActionForm>

                    {goal.status === "ACTIVE" ? (
                      <ActionForm action={setGoalStatusAction} hideMessage>
                        <input type="hidden" name="goalId" value={goal.id} />
                        <input type="hidden" name="status" value="ACHIEVED" />
                        <SubmitButton variant="ghost">محقق شد</SubmitButton>
                      </ActionForm>
                    ) : null}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-8">
          <section>
            <h2 className="mb-3 text-lg font-bold">{fa.packages.title}</h2>
            {credits.packages.length === 0 ? (
              <EmptyState title="بسته فعالی ندارد" />
            ) : (
              <DataList>
                {credits.packages.map((pkg) => (
                  <DataRow key={pkg.id}>
                    <div>
                      <p className="font-medium">{pkg.package.name}</p>
                      <p className="text-sm text-text-muted">
                        {formatNumber(pkg.sessionsTotal - pkg.sessionsUsed)} از{" "}
                        {formatNumber(pkg.sessionsTotal)} باقی‌مانده
                        {pkg.expiresAt
                          ? ` — تا ${formatJalaliDate(pkg.expiresAt, practice.timezone)}`
                          : ""}
                      </p>
                    </div>
                    <Badge tone={pkg.status === "ACTIVE" ? "success" : "neutral"}>
                      {fa.packageStatus[pkg.status]}
                    </Badge>
                  </DataRow>
                ))}
              </DataList>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-bold">{fa.nav.sessions}</h2>
            {upcoming.length === 0 && past.length === 0 ? (
              <EmptyState title="جلسه‌ای ثبت نشده است" />
            ) : (
              <DataList>
                {[...upcoming, ...past].slice(0, 12).map((session) => (
                  <DataRow key={session.id}>
                    <Link href={`/sessions/${session.id}`} className="text-sm hover:text-accent">
                      {formatJalaliDateTime(session.startsAt, practice.timezone)}
                    </Link>
                    <Badge
                      tone={
                        session.status === "SCHEDULED"
                          ? "accent"
                          : session.status === "COMPLETED"
                            ? "success"
                            : "neutral"
                      }
                    >
                      {fa.sessionStatus[session.status]}
                    </Badge>
                  </DataRow>
                ))}
              </DataList>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
