import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { fa } from "@/lib/i18n/fa";
import { Alert } from "@/components/ui";
import { SignInForm } from "./sign-in-form";
import { AUTH_ERROR_MESSAGES } from "./error-messages";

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

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-12">
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-bold">{fa.auth.signInTitle}</h1>
        <p className="mt-2 text-sm text-text-muted">{fa.app.tagline}</p>
      </div>

      {/* Only ever populated by a real HTTP redirect — the Google OAuth callback — not by the
          email/code flow below, which reports its own errors inline via client state. */}
      {error ? (
        <div className="mb-4">
          <Alert tone="danger">{AUTH_ERROR_MESSAGES[error] ?? fa.common.error}</Alert>
        </div>
      ) : null}

      <SignInForm googleEnabled={googleEnabled} />

      <p className="mt-6 text-center text-xs leading-6 text-text-muted">
        {fa.auth.inviteOnly}
      </p>
    </main>
  );
}
