import { prisma } from "@/lib/db";
import { requireClient } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { formatJalaliDate } from "@/lib/jalali";
import { fa } from "@/lib/i18n/fa";
import { toggleActionItemAction } from "@/lib/actions/coaching";
import { ActionForm } from "@/components/form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";

const GOAL_TONE = { ACTIVE: "accent", ACHIEVED: "success", DROPPED: "neutral" } as const;

export default async function GoalsPage() {
  const user = await requireClient();
  const practice = await getPracticeSettings();

  const goals = await prisma.goal.findMany({
    where: { clientId: user.clientProfileId },
    include: { actionItems: { orderBy: [{ completedAt: "asc" }, { createdAt: "asc" }] } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });

  return (
    <>
      <PageHeader
        title={fa.goals.title}
        subtitle="اهداف را کوچ شما تعریف می‌کند؛ اقدام‌ها را خودتان تیک بزنید."
      />

      {goals.length === 0 ? (
        <EmptyState
          title={fa.goals.empty}
          description="در نخستین جلسه، همراه کوچ خود اهدافتان را مشخص می‌کنید."
        />
      ) : (
        <div className="space-y-4">
          {goals.map((goal) => (
            <Card key={goal.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-medium">{goal.title}</h2>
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
                          {fa.goals.dueAt} {formatJalaliDate(item.dueAt, practice.timezone)}
                        </span>
                      ) : null}
                    </li>
                  ))
                )}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
