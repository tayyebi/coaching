import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireCoach } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getUpcomingSessions } from "@/lib/queries";
import { formatJalaliDateTime } from "@/lib/jalali";
import { formatNumber, formatToman } from "@/lib/format";
import { nowUtc } from "@/lib/time";
import { fa } from "@/lib/i18n/fa";
import { Card, DataList, DataRow, EmptyState, PageHeader, StatTile } from "@/components/ui";

export default async function DashboardPage() {
  const user = await requireCoach();
  const practice = await getPracticeSettings();

  const now = nowUtc();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const in7Days = new Date(now.getTime() + 7 * 86_400_000);

  const [mySessions, weekCount, activeClients, unpaidTotal] = await Promise.all([
    getUpcomingSessions({ coachId: user.coachProfileId, limit: 8 }),
    prisma.coachingSession.count({
      where: {
        coachId: user.coachProfileId,
        status: "SCHEDULED",
        startsAt: { gte: startOfToday, lte: in7Days },
      },
    }),
    prisma.clientProfile.count({ where: { status: "ACTIVE" } }),
    prisma.invoice.aggregate({
      where: { status: "PENDING" },
      _sum: { amountRial: true },
    }),
  ]);

  return (
    <>
      <PageHeader
        title={`سلام${user.name ? `، ${user.name}` : ""}`}
        subtitle="نگاهی کوتاه به جلسات و مراجعان شما"
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="جلسات هفته پیش‌رو" value={formatNumber(weekCount)} />
        <StatTile label="مراجعان فعال" value={formatNumber(activeClients)} />
        <StatTile
          label="صورت‌حساب‌های پرداخت‌نشده"
          value={formatToman(unpaidTotal._sum.amountRial ?? 0)}
        />
        <StatTile
          label="زمان مرکز"
          value={practice.timezone === "Asia/Tehran" ? "تهران" : practice.timezone}
          hint={`رزرو تا ${formatNumber(practice.bookingLeadHours)} ساعت پیش از جلسه`}
        />
      </div>

      <h2 className="mb-3 text-lg font-bold">جلسات پیش‌روی شما</h2>
      {mySessions.length === 0 ? (
        <EmptyState
          title="جلسه‌ای در پیش ندارید"
          description="وقتی مراجعی جلسه‌ای رزرو کند، اینجا نمایش داده می‌شود."
        />
      ) : (
        <DataList>
          {mySessions.map((session) => (
            <DataRow key={session.id}>
              <div className="min-w-0">
                <Link
                  href={`/sessions/${session.id}`}
                  className="font-medium hover:text-accent"
                >
                  {session.client.user.name ?? session.client.user.email}
                </Link>
                <p className="text-sm text-text-muted">
                  {formatJalaliDateTime(session.startsAt, practice.timezone)}
                </p>
              </div>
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
            </DataRow>
          ))}
        </DataList>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Card>
          <h3 className="font-medium">زمان‌های در دسترس</h3>
          <p className="mt-1 text-sm text-text-muted">
            ساعات کاری هفتگی و روزهای تعطیل خود را تنظیم کنید.
          </p>
          <Link href="/availability" className="mt-3 inline-block text-sm text-accent hover:underline">
            تنظیم زمان‌ها ←
          </Link>
        </Card>
        <Card>
          <h3 className="font-medium">مراجعان</h3>
          <p className="mt-1 text-sm text-text-muted">
            اهداف، اقدام‌ها و سوابق جلسات هر مراجع.
          </p>
          <Link href="/clients" className="mt-3 inline-block text-sm text-accent hover:underline">
            فهرست مراجعان ←
          </Link>
        </Card>
      </div>
    </>
  );
}
