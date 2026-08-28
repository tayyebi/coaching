import { fa } from "@/lib/i18n/fa";
import { Card } from "@/components/ui";

export default function CheckEmailPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <Card>
        <h1 className="text-lg font-bold">{fa.auth.magicLinkSent}</h1>
        <p className="mt-2 text-sm text-text-muted">
          صندوق ورودی خود را بررسی کنید. لینک ورود تا ۲۴ ساعت معتبر است.
        </p>
      </Card>
    </main>
  );
}
