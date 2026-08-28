import type { NextRequest } from "next/server";

/**
 * Cron routes are reachable from the internet, so they carry a shared secret.
 *
 * An unset CRON_SECRET denies rather than allows — a misconfigured deploy should break the
 * cron job, not expose it.
 */
export function isAuthorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const header = request.headers.get("authorization");
  return header === `Bearer ${secret}`;
}
