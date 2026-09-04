import { redirect } from "next/navigation";
import { redeemSignInCode } from "@/lib/auth";
import { fa } from "@/lib/i18n/fa";
import { Alert, Card, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  async function verifyCode(formData: FormData) {
    "use server";
    const email = String(formData.get("email") ?? "")
      .trim()
      .toLowerCase();
    const code = String(formData.get("code") ?? "").trim();

    const url = email && code ? await redeemSignInCode(email, code) : null;
    if (!url) redirect("/signin/check-email?error=invalid-code");
    redirect(url);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <Card>
        <h1 className="text-lg font-bold">{fa.auth.magicLinkSent}</h1>
        <p className="mt-2 text-sm text-text-muted">
          صندوق ورودی خود را بررسی کنید. لینک ورود تا ۲۴ ساعت معتبر است.
        </p>
      </Card>

      <div className="mt-6">
        <Card>
          {error ? (
            <div className="mb-4">
              <Alert tone="danger">{fa.auth.invalidCode}</Alert>
            </div>
          ) : null}

          <p className="mb-4 text-sm text-text-muted">{fa.auth.enterCodeInstead}</p>

          <form action={verifyCode} className="space-y-4">
            <Field label={fa.auth.emailLabel}>
              <Input
                name="email"
                type="email"
                required
                autoComplete="email"
                dir="ltr"
                className="ltr"
                placeholder="you@example.com"
              />
            </Field>
            <Field label={fa.auth.codeLabel}>
              <Input
                name="code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                dir="ltr"
                className="ltr text-center tracking-[0.5em]"
                placeholder="000000"
              />
            </Field>
            <SubmitButton className="w-full" pendingText={fa.auth.verifying}>
              {fa.auth.verifyCode}
            </SubmitButton>
          </form>
        </Card>
      </div>
    </main>
  );
}
