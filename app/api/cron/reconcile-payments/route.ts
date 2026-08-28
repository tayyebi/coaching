import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron";
import { reconcilePendingPayments } from "@/lib/payments/service";

export const dynamic = "force-dynamic";

/**
 * Catches payments where the client paid but never returned to the callback — a closed tab,
 * a dead connection on the way back from the bank. Without this they are charged and get
 * nothing. Run every few minutes.
 */
export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const result = await reconcilePendingPayments({ olderThanMinutes: 15 });
  return NextResponse.json(result);
}
