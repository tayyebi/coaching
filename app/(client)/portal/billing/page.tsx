import { prisma } from "@/lib/db";
import { requireClient } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { getClientCredits } from "@/lib/queries";
import { formatJalaliDate } from "@/lib/jalali";
import { formatNumber, formatToman } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
import { purchasePackageAction } from "@/lib/actions/practice";
import { ActionForm, SubmitButton } from "@/components/form";
import {
  Alert,
  Badge,
  Card,
  DataList,
  DataRow,
  EmptyState,
  PageHeader,
} from "@/components/ui";

/** Outcomes the payment callback can redirect back with. */
const PAYMENT_FEEDBACK = {
  success: { tone: "success", message: fa.payment.success },
  already: { tone: "neutral", message: fa.payment.alreadyProcessed },
  failed: { tone: "danger", message: fa.payment.failed },
  pending: { tone: "warning", message: fa.payment.pending },
  notfound: { tone: "danger", message: fa.payment.unknownAuthority },
} as const;

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ payment?: string; ref?: string }>;
}) {
  const user = await requireClient();
  const practice = await getPracticeSettings();
  const { payment, ref } = await searchParams;

  const [packages, credits, invoices] = await Promise.all([
    prisma.package.findMany({ where: { isActive: true }, orderBy: { sessionCount: "asc" } }),
    getClientCredits(user.clientProfileId),
    prisma.invoice.findMany({
      where: { clientId: user.clientProfileId },
      include: { payments: { orderBy: { createdAt: "desc" }, take: 1 } },
      orderBy: { issuedAt: "desc" },
    }),
  ]);

  const feedback = payment ? PAYMENT_FEEDBACK[payment as keyof typeof PAYMENT_FEEDBACK] : null;

  return (
    <>
      <PageHeader
        title={fa.nav.billing}
        subtitle={`${fa.packages.remaining}: ${formatNumber(credits.totalRemaining)}`}
      />

      {feedback ? (
        <div className="mb-6">
          <Alert tone={feedback.tone}>
            {feedback.message}
            {ref ? (
              <>
                {" — "}
                {fa.payment.refId}: <span className="ltr">{ref}</span>
              </>
            ) : null}
          </Alert>
        </div>
      ) : null}

      <h2 className="mb-3 text-lg font-bold">{fa.packages.title}</h2>
      {packages.length === 0 ? (
        <EmptyState title={fa.packages.empty} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {packages.map((pkg) => (
            <Card key={pkg.id} className="flex flex-col">
              <h3 className="font-medium">{pkg.name}</h3>
              {pkg.description ? (
                <p className="mt-1 flex-1 text-sm text-text-muted">{pkg.description}</p>
              ) : (
                <div className="flex-1" />
              )}
              <p className="mt-4 text-xl font-bold">{formatToman(pkg.priceRial)}</p>
              <p className="mt-1 text-sm text-text-muted">
                {formatNumber(pkg.sessionCount)} جلسه — اعتبار {formatNumber(pkg.validityDays)} روز
              </p>
              <div className="mt-4">
                <ActionForm action={purchasePackageAction}>
                  <input type="hidden" name="packageId" value={pkg.id} />
                  <SubmitButton className="w-full" pendingLabel={fa.payment.redirecting}>
                    {fa.packages.buy}
                  </SubmitButton>
                </ActionForm>
              </div>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-8 text-lg font-bold">بسته‌های من</h2>
      {credits.packages.length === 0 ? (
        <EmptyState title="بسته فعالی ندارید" />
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
                    ? ` — ${fa.packages.expiresAt} ${formatJalaliDate(pkg.expiresAt, practice.timezone)}`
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

      <h2 className="mb-3 mt-8 text-lg font-bold">{fa.nav.invoices}</h2>
      {invoices.length === 0 ? (
        <EmptyState title="صورت‌حسابی ندارید" />
      ) : (
        <DataList>
          {invoices.map((invoice) => (
            <DataRow key={invoice.id}>
              <div>
                <p className="text-sm">{invoice.description}</p>
                <p className="text-xs text-text-muted">
                  {formatJalaliDate(invoice.issuedAt, practice.timezone)}
                  {invoice.payments[0]?.refId ? (
                    <>
                      {" — "}
                      {fa.payment.refId}:{" "}
                      <span className="ltr">{invoice.payments[0].refId}</span>
                    </>
                  ) : null}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm tabular-nums">{formatToman(invoice.amountRial)}</span>
                <Badge
                  tone={
                    invoice.status === "PAID"
                      ? "success"
                      : invoice.status === "PENDING"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {fa.invoiceStatus[invoice.status]}
                </Badge>
              </div>
            </DataRow>
          ))}
        </DataList>
      )}
    </>
  );
}
