import type { PaymentProvider } from "./provider";
import { ZarinpalProvider } from "./zarinpal";
import { FakeGateway } from "./fake";

let cached: PaymentProvider | null = null;

/**
 * The configured gateway. `PAYMENT_PROVIDER=fake` routes through an in-app page that plays
 * the role of the bank, so the whole purchase flow is exercisable without a merchant account.
 */
export function getPaymentProvider(): PaymentProvider {
  if (cached) return cached;

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";

  if (process.env.PAYMENT_PROVIDER === "zarinpal") {
    const merchantId = process.env.ZARINPAL_MERCHANT_ID;
    if (!merchantId) {
      throw new Error("PAYMENT_PROVIDER is zarinpal but ZARINPAL_MERCHANT_ID is not set.");
    }
    cached = new ZarinpalProvider({
      merchantId,
      baseUrl: process.env.ZARINPAL_BASE_URL ?? "https://payment.zarinpal.com",
    });
  } else {
    cached = new FakeGateway(appUrl);
  }

  return cached;
}

export type { PaymentProvider } from "./provider";
