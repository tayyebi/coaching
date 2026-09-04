"use client";

import { useActionState, useEffect } from "react";
import { Alert, Card, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { fa } from "@/lib/i18n/fa";
import {
  requestSignIn,
  requestGoogleSignIn,
  verifySignInCode,
  type RequestSignInState,
  type GoogleSignInState,
  type VerifyCodeState,
} from "./actions";

const IDLE_REQUEST: RequestSignInState = { status: "idle" };
const IDLE_GOOGLE: GoogleSignInState = { status: "idle" };
const IDLE_VERIFY: VerifyCodeState = { status: "idle" };

/**
 * Everything here is client state, not navigation — sending the magic link/code and redeeming
 * a code both go through `signIn(..., { redirect: false })` (see actions.ts), so success is a
 * returned value this component reacts to, not a server-driven redirect the browser has to
 * receive and act on. The one real navigation, once a code or link is verified, is a plain
 * `window.location.href` — an ordinary top-level GET, not a Server Action response.
 */
export function SignInForm({ googleEnabled }: { googleEnabled: boolean }) {
  const [requestState, requestAction] = useActionState(requestSignIn, IDLE_REQUEST);
  const [googleState, googleAction] = useActionState(requestGoogleSignIn, IDLE_GOOGLE);
  const [verifyState, verifyAction] = useActionState(verifySignInCode, IDLE_VERIFY);

  useEffect(() => {
    if (googleState.status === "redirect") window.location.href = googleState.url;
  }, [googleState]);

  useEffect(() => {
    if (verifyState.status === "redirect") window.location.href = verifyState.url;
  }, [verifyState]);

  if (requestState.status === "sent") {
    return (
      <>
        <Card>
          <h1 className="text-lg font-bold">{fa.auth.magicLinkSent}</h1>
          <p className="mt-2 text-sm text-text-muted">
            صندوق ورودی خود را بررسی کنید. لینک ورود تا ۲۴ ساعت معتبر است.
          </p>
        </Card>

        <div className="mt-6">
          <Card>
            {verifyState.status === "error" ? (
              <div className="mb-4">
                <Alert tone="danger">{verifyState.message}</Alert>
              </div>
            ) : null}

            <p className="mb-4 text-sm text-text-muted">{fa.auth.enterCodeInstead}</p>

            <form action={verifyAction} className="space-y-4">
              <Field label={fa.auth.emailLabel}>
                <Input
                  name="email"
                  type="email"
                  readOnly
                  defaultValue={requestState.email}
                  dir="ltr"
                  className="ltr"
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
                  autoFocus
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
      </>
    );
  }

  return (
    <Card>
      {requestState.status === "error" ? (
        <div className="mb-4">
          <Alert tone="danger">{requestState.message}</Alert>
        </div>
      ) : null}
      {googleState.status === "error" ? (
        <div className="mb-4">
          <Alert tone="danger">{googleState.message}</Alert>
        </div>
      ) : null}

      <form action={requestAction} className="space-y-4">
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
          <form action={googleAction}>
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
  );
}
