import { prisma } from "@/lib/db";
import { requireCoach } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { minuteOfDayToLabel, nowUtc } from "@/lib/time";
import { formatCivilJalali } from "@/lib/jalali";
import { formatNumber } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import {
  blockDateAction,
  saveAvailabilityAction,
  unblockDateAction,
} from "@/lib/actions/practice";
import { ActionForm, SubmitButton } from "@/components/form";
import {
  Card,
  DataList,
  DataRow,
  EmptyState,
  Field,
  Input,
  PageHeader,
} from "@/components/ui";

/** Two editable bands per day covers the common split-shift pattern without a rule builder. */
const BANDS = ["morning", "evening"] as const;

export default async function AvailabilityPage() {
  const user = await requireCoach();
  const practice = await getPracticeSettings();

  const [rules, exceptions, coach] = await Promise.all([
    prisma.availabilityRule.findMany({
      where: { coachId: user.coachProfileId },
      orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    }),
    prisma.availabilityException.findMany({
      where: { coachId: user.coachProfileId, date: { gte: nowUtc() } },
      orderBy: { date: "asc" },
    }),
    prisma.coachProfile.findUnique({
      where: { id: user.coachProfileId },
      select: { defaultDurationMinutes: true, bufferMinutes: true },
    }),
  ]);

  /** The nth band for a weekday, so the saved rules reload into the right inputs. */
  function bandFor(weekday: number, index: number) {
    const dayRules = rules.filter((r) => r.weekday === weekday);
    return dayRules[index];
  }

  return (
    <>
      <PageHeader
        title={fa.nav.availability}
        subtitle={`ساعت‌ها به وقت ${practice.timezone === "Asia/Tehran" ? "تهران" : practice.timezone} است. جلسات ${formatNumber(coach?.defaultDurationMinutes ?? 60)} دقیقه‌ای با ${formatNumber(coach?.bufferMinutes ?? 0)} دقیقه فاصله.`}
      />

      <Card className="mb-8">
        <h2 className="mb-4 font-medium">ساعات کاری هفتگی</h2>
        <ActionForm action={saveAvailabilityAction} className="space-y-3">
          <input type="hidden" name="coachId" value={user.coachProfileId} />

          <div className="hidden gap-3 px-1 text-xs text-text-muted sm:grid sm:grid-cols-[6rem_1fr_1fr_1fr_1fr]">
            <span>روز</span>
            <span>شروع نوبت اول</span>
            <span>پایان نوبت اول</span>
            <span>شروع نوبت دوم</span>
            <span>پایان نوبت دوم</span>
          </div>

          {fa.weekdays.map((dayName, weekday) => (
            <div
              key={weekday}
              className="grid items-center gap-3 rounded-xl border border-border p-3 sm:grid-cols-[6rem_1fr_1fr_1fr_1fr] sm:border-0 sm:p-1"
            >
              <span className="text-sm font-medium">{dayName}</span>
              {BANDS.map((band, index) => {
                const rule = bandFor(weekday, index);
                return [
                  <Input
                    key={`${band}-start`}
                    name={`rule-${weekday}-${band}-start`}
                    defaultValue={rule ? minuteOfDayToLabel(rule.startMinute) : ""}
                    placeholder="09:00"
                    dir="ltr"
                    className="ltr"
                    aria-label={`${dayName} شروع ${index + 1}`}
                  />,
                  <Input
                    key={`${band}-end`}
                    name={`rule-${weekday}-${band}-end`}
                    defaultValue={rule ? minuteOfDayToLabel(rule.endMinute) : ""}
                    placeholder="13:00"
                    dir="ltr"
                    className="ltr"
                    aria-label={`${dayName} پایان ${index + 1}`}
                  />,
                ];
              })}
            </div>
          ))}

          <p className="text-xs text-text-muted">
            روزهایی که خالی بمانند، تعطیل در نظر گرفته می‌شوند.
          </p>
          <SubmitButton>{fa.common.save}</SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className="mb-4 font-medium">روزهای تعطیل</h2>
        <ActionForm action={blockDateAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="coachId" value={user.coachProfileId} />
          <div className="flex-1">
            <Field label="تاریخ (میلادی)" hint="این روز به‌طور کامل از دسترس خارج می‌شود.">
              <Input name="date" type="date" required dir="ltr" className="ltr" />
            </Field>
          </div>
          <SubmitButton variant="secondary">مسدود کردن</SubmitButton>
        </ActionForm>

        <div className="mt-5">
          {exceptions.length === 0 ? (
            <EmptyState title="روز تعطیلی ثبت نشده است" />
          ) : (
            <DataList>
              {exceptions.map((exception) => (
                <DataRow key={exception.id}>
                  <span className="text-sm">
                    {formatCivilJalali(exception.date.toISOString().slice(0, 10))}
                  </span>
                  <ActionForm action={unblockDateAction} hideMessage>
                    <input type="hidden" name="exceptionId" value={exception.id} />
                    <SubmitButton variant="ghost">{fa.common.delete}</SubmitButton>
                  </ActionForm>
                </DataRow>
              ))}
            </DataList>
          )}
        </div>
      </Card>
    </>
  );
}
