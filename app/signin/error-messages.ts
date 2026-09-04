import { fa } from "@/lib/i18n/fa";

/**
 * Shared between the server component (for errors that arrive via a real HTTP redirect, e.g.
 * the Google OAuth callback) and the sign-in server actions (for errors returned directly from
 * `signIn(..., { redirect: false })`) so the two paths can't drift apart.
 */
export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  "not-invited": fa.auth.notInvited,
  "no-profile": "حساب شما هنوز کامل نشده است. با مدیر مرکز تماس بگیرید.",
  AccessDenied: fa.auth.notInvited,
  Verification: fa.auth.inviteExpired,
  Configuration: "پیکربندی ورود کامل نیست. با مدیر مرکز تماس بگیرید.",
};
