import { prisma } from "@/lib/db";
import { canManagePackages, requireCoach } from "@/lib/authz";
import { savePackageAction, togglePackageAction } from "@/lib/actions/practice";
import { getPracticeSettings } from "@/lib/practice";
import { formatJalaliDate } from "@/lib/jalali";
import { formatNumber, formatToman } from "@/lib/format";
import { fa } from "@/lib/i18n/fa";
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
} from "@/components/ui";

export default async function PackagesPage() {
  const user = await requireCoach();
  const practice = await getPracticeSettings();
  const canManage = canManagePackages(user);

  const [packages, recentInvoices] = await Promise.all([
    prisma.package.findMany({ orderBy: { sessionCount: "asc" } }),
    prisma.invoice.findMany({
      include: { client: { include: { user: { select: { name: true } } } } },
      orderBy: { issuedAt: "desc" },
      take: 20,
    }),
  ]);

  return (
    <>
      <PageHeader
        title={fa.packages.title}
        subtitle="قیمت‌ها به تومان وارد می‌شوند و به ریال ذخیره می‌گردند."
      />

      {canManage ? (
        <Card className="mb-8">
          <h2 className="mb-4 font-medium">بسته جدید</h2>
          <ActionForm action={savePackageAction} className="grid gap-4 sm:grid-cols-4 sm:items-end">
            <Field label={fa.common.name}>
              <Input name="name" required placeholder="بسته ۵ جلسه‌ای" />
            </Field>
            <Field label={fa.packages.sessionCount}>
              <Input name="sessionCount" required inputMode="numeric" defaultValue="5" />
            </Field>
            <Field label="قیمت (تومان)">
              <Input name="priceToman" required inputMode="numeric" placeholder="2700000" />
            </Field>
            <Field label="اعتبار (روز)">
              <Input name="validityDays" required inputMode="numeric" defaultValue="180" />
            </Field>
            <div className="sm:col-span-4">
              <SubmitButton>{fa.common.save}</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      ) : null}

      {packages.length === 0 ? (
        <EmptyState title={fa.packages.empty} />
      ) : (
        <DataList>
          {packages.map((pkg) => (
            <DataRow key={pkg.id}>
              <div>
                <p className="font-medium">{pkg.name}</p>
                <p className="text-sm text-text-muted">
                  {formatNumber(pkg.sessionCount)} جلسه — {formatToman(pkg.priceRial)} — اعتبار{" "}
                  {formatNumber(pkg.validityDays)} روز
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge tone={pkg.isActive ? "success" : "neutral"}>
                  {pkg.isActive ? "فعال" : "غیرفعال"}
                </Badge>
                {canManage ? (
                  <ActionForm action={togglePackageAction} hideMessage>
                    <input type="hidden" name="packageId" value={pkg.id} />
                    <SubmitButton variant="ghost">
                      {pkg.isActive ? "غیرفعال کردن" : "فعال کردن"}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            </DataRow>
          ))}
        </DataList>
      )}

      <h2 className="mb-3 mt-8 text-lg font-bold">{fa.nav.invoices}</h2>
      {recentInvoices.length === 0 ? (
        <EmptyState title="صورت‌حسابی ثبت نشده است" />
      ) : (
        <DataList>
          {recentInvoices.map((invoice) => (
            <DataRow key={invoice.id}>
              <div>
                <p className="font-medium">{invoice.client.user.name ?? "—"}</p>
                <p className="text-sm text-text-muted">
                  {invoice.description} — {formatJalaliDate(invoice.issuedAt, practice.timezone)}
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
