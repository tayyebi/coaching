import { notFound } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { formatToman } from "@/lib/format";

/**
 * Stand-in for the bank's payment page, used when PAYMENT_PROVIDER=fake.
 *
 * It exists so the full purchase round trip — redirect out, pay, come back to the callback —
 * can be walked end to end without a merchant account. Refuses to render in production.
 */
export default async function DevGatewayPage({
  searchParams,
}: {
  searchParams: Promise<{ authority?: string; amount?: string; callback?: string }>;
}) {
  if (process.env.PAYMENT_PROVIDER === "zarinpal") notFound();

  const { authority, amount, callback } = await searchParams;
  if (!authority || !callback) notFound();

  const approve = new URL(callback);
  approve.searchParams.set("Authority", authority);
  approve.searchParams.set("Status", "OK");

  const decline = new URL(callback);
  decline.searchParams.set("Authority", authority);
  decline.searchParams.set("Status", "NOK");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <Card>
        <p className="mb-1 text-xs font-medium text-warning">درگاه آزمایشی — پرداخت واقعی نیست</p>
        <h1 className="text-lg font-bold">تأیید پرداخت</h1>
        <p className="mt-3 text-sm text-text-muted">مبلغ قابل پرداخت</p>
        <p className="text-2xl font-bold">{formatToman(Number(amount ?? 0))}</p>

        <div className="mt-6 flex gap-3">
          <a href={approve.toString()} className="flex-1">
            <Button className="w-full">پرداخت موفق</Button>
          </a>
          <a href={decline.toString()} className="flex-1">
            <Button variant="secondary" className="w-full">
              انصراف
            </Button>
          </a>
        </div>
      </Card>
    </main>
  );
}
