import { NextResponse, type NextRequest } from "next/server";
import { settlePayment } from "@/lib/payments/service";

/**
 * Where the gateway sends the browser after payment.
 *
 * Zarinpal appends `Authority` and `Status`. This handler is deliberately safe to hit
 * repeatedly — clients refresh it, and the reconciliation sweep can race it — so it does no
 * idempotency work of its own beyond delegating to `settlePayment`, which owns that.
 *
 * It always redirects rather than rendering, so a refresh cannot re-submit anything.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  // Zarinpal capitalises these; be tolerant of either casing.
  const authority = params.get("Authority") ?? params.get("authority");
  const status = params.get("Status") ?? params.get("status");

  const billing = new URL("/portal/billing", request.nextUrl.origin);

  if (!authority) {
    billing.searchParams.set("payment", "notfound");
    return NextResponse.redirect(billing);
  }

  const result = await settlePayment({
    authority,
    gatewayReportedOk: status === "OK",
  });

  switch (result.status) {
    case "PAID":
      billing.searchParams.set("payment", "success");
      billing.searchParams.set("ref", result.refId);
      break;
    case "ALREADY_PAID":
      billing.searchParams.set("payment", "already");
      if (result.refId) billing.searchParams.set("ref", result.refId);
      break;
    case "UNRESOLVED":
      billing.searchParams.set("payment", "pending");
      break;
    case "NOT_FOUND":
      billing.searchParams.set("payment", "notfound");
      break;
    default:
      billing.searchParams.set("payment", "failed");
  }

  return NextResponse.redirect(billing);
}
