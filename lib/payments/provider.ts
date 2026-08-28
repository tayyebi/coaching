/**
 * The gateway boundary.
 *
 * Everything above this interface is provider-agnostic; the Zarinpal specifics live in
 * `zarinpal.ts` and a `FakeGateway` stands in for local development and tests. Swapping
 * providers, or pointing at a sandbox, is a config change rather than a code change.
 */

export type CreatePaymentInput = {
  /** Always Rial. The caller reads this off our own Invoice, never off a request body. */
  amountRial: number;
  description: string;
  callbackUrl: string;
  email?: string | null;
  mobile?: string | null;
};

export type CreatePaymentResult =
  | { ok: true; authority: string; redirectUrl: string; raw: unknown }
  | { ok: false; code: number | null; message: string; raw: unknown };

export type VerifyPaymentInput = {
  authority: string;
  /** Read from the stored Invoice. This is the tamper check. */
  amountRial: number;
};

export type VerifyPaymentResult =
  | {
      ok: true;
      /** True when the gateway reports the transaction was already verified (Zarinpal 101). */
      alreadyVerified: boolean;
      refId: string;
      cardPan: string | null;
      raw: unknown;
    }
  | { ok: false; code: number | null; message: string; raw: unknown };

export interface PaymentProvider {
  readonly name: string;
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult>;
}
