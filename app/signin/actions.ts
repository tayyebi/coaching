"use server";

import { AuthError } from "next-auth";
import { signIn, redeemSignInCode } from "@/lib/auth";
import { fa } from "@/lib/i18n/fa";
import { AUTH_ERROR_MESSAGES } from "./error-messages";

/**
 * `signIn(..., { redirect: false })` still does the real work (creates the verification
 * token, calls `sendVerificationRequest`, sets cookies) — it just returns the URL it would
 * otherwise have navigated to, instead of throwing Next's redirect signal. That return value
 * is what these actions inspect, rather than relying on the browser to receive and act on a
 * server-driven redirect.
 */
function errorMessageFor(url: string): string | null {
  const type = new URL(url, "http://internal").searchParams.get("error");
  if (!type) return null;
  return AUTH_ERROR_MESSAGES[type] ?? fa.common.error;
}

export type RequestSignInState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "sent"; email: string };

export async function requestSignIn(
  _prev: RequestSignInState,
  formData: FormData,
): Promise<RequestSignInState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) return { status: "error", message: fa.common.error };

  try {
    const url = await signIn("nodemailer", { email, redirectTo: "/", redirect: false });
    const message = errorMessageFor(url);
    return message ? { status: "error", message } : { status: "sent", email };
  } catch (caught) {
    if (caught instanceof AuthError) {
      return { status: "error", message: AUTH_ERROR_MESSAGES[caught.type] ?? fa.common.error };
    }
    throw caught;
  }
}

export type GoogleSignInState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "redirect"; url: string };

export async function requestGoogleSignIn(): Promise<GoogleSignInState> {
  try {
    const url = await signIn("google", { redirectTo: "/", redirect: false });
    const message = errorMessageFor(url);
    return message ? { status: "error", message } : { status: "redirect", url };
  } catch (caught) {
    if (caught instanceof AuthError) {
      return { status: "error", message: AUTH_ERROR_MESSAGES[caught.type] ?? fa.common.error };
    }
    throw caught;
  }
}

export type VerifyCodeState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "redirect"; url: string };

export async function verifySignInCode(
  _prev: VerifyCodeState,
  formData: FormData,
): Promise<VerifyCodeState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const code = String(formData.get("code") ?? "").trim();

  const url = email && code ? await redeemSignInCode(email, code) : null;
  return url ? { status: "redirect", url } : { status: "error", message: fa.auth.invalidCode };
}
