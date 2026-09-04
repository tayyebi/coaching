import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { auth, signIn } from "@/lib/auth";
import { fa } from "@/lib/i18n/fa";
import { Alert, Card, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

const ERROR_MESSAGES: Record<string, string> = {
  "not-invited": fa.auth.notInvited,
  "no-profile": "حساب شما هنوز کامل نشده است. با مدیر مرکز تماس بگیرید.",
  AccessDenied: fa.auth.notInvited,
  Verification: fa.auth.inviteExpired,
  Configuration: "پیکربندی ورود کامل نیست. با مدیر مرکز تماس بگیرید.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await auth();
  if (session?.user) redirect("/");

  const { error } = await searchParams;
  const googleEnabled = Boolean(
    process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
  );

  async function sendMagicLink(formData: FormData) {
    "use server";
    const email = String(formData.get("email") ?? "")
      .trim()
      .toLowerCase();
    if (!email) redirect("/signin?error=AccessDenied");

    try {
      await signIn("nodemailer", { email, redirectTo: "/" });
    } catch (caught) {
      // `signIn` signals success by throwing a redirect, so only AuthError is a failure.
      if (caught instanceof AuthError) redirect(`/signin?error=${caught.type}`);
      throw caught;
    }
  }

  async function signInWithGoogle() {
    "use server";
    try {
      await signIn("google", { redirectTo: "/" });
    } catch (caught) {
      if (caught instanceof AuthError) redirect(`/signin?error=${caught.type}`);
      throw caught;
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-bold">{fa.auth.signInTitle}</h1>
        <p className="mt-2 text-sm text-text-muted">{fa.app.tagline}</p>
      </div>

      <Card>
        {error ? (
          <div className="mb-4">
            <Alert tone="danger">{ERROR_MESSAGES[error] ?? fa.common.error}</Alert>
          </div>
        ) : null}

        <form action={sendMagicLink} className="space-y-4">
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
          <SubmitButton className="w-full" pendingText={fa.auth.sending}>
            {fa.auth.sendMagicLink}
          </SubmitButton>
        </form>

        {googleEnabled ? (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-text-muted">
              <span className="h-px flex-1 bg-border" />
              یا
              <span className="h-px flex-1 bg-border" />
            </div>
            <form action={signInWithGoogle}>
              <SubmitButton
                variant="secondary"
                className="w-full"
                pendingText={fa.auth.redirecting}
              >
                {fa.auth.continueWithGoogle}
              </SubmitButton>
            </form>
          </>
        ) : null}
      </Card>

      <p className="mt-6 text-center text-xs leading-6 text-text-muted">
        {fa.auth.inviteOnly}
      </p>
    </main>
  );
}
