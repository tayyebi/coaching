/**
 * Stand-in gateway for local development and tests.
 *
 * Behaves like a real one for the flow that matters: it hands back an authority, redirects
 * to an in-app page that plays the role of the bank, and — importantly — returns code 101
 * semantics (`alreadyVerified: true`) on a second verify of the same authority, so the
 * double-credit guard is exercised without touching Zarinpal.
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentProvider,
  VerifyPaymentInput,
  VerifyPaymentResult,
} from "./provider";

export class FakeGateway implements PaymentProvider {
  readonly name = "fake";

  private readonly issued = new Map<string, { amountRial: number; callbackUrl: string }>();
  private readonly verified = new Set<string>();

  constructor(private readonly appUrl: string) {}

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const authority = `FAKE${Date.now().toString(36).toUpperCase()}${Math.random()
      .toString(36)
      .slice(2, 8)
      .toUpperCase()}`.padEnd(36, "0");

    this.issued.set(authority, {
      amountRial: input.amountRial,
      callbackUrl: input.callbackUrl,
    });

    const redirect = new URL("/dev/gateway", this.appUrl);
    redirect.searchParams.set("authority", authority);
    redirect.searchParams.set("amount", String(input.amountRial));
    redirect.searchParams.set("callback", input.callbackUrl);

    return { ok: true, authority, redirectUrl: redirect.toString(), raw: { fake: true } };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const issued = this.issued.get(input.authority);

    // In-memory state does not survive a dev-server reload, so an unknown authority is
    // treated as valid; the amount check still runs whenever we do remember the request.
    if (issued && issued.amountRial !== input.amountRial) {
      return { ok: false, code: -50, message: "مبلغ تراکنش مطابقت ندارد.", raw: null };
    }

    const alreadyVerified = this.verified.has(input.authority);
    this.verified.add(input.authority);

    return {
      ok: true,
      alreadyVerified,
      refId: `FAKE-${input.authority.slice(4, 14)}`,
      cardPan: "603799******1234",
      raw: { fake: true, code: alreadyVerified ? 101 : 100 },
    };
  }
}
