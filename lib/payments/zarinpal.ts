/**
 * Zarinpal Payment Gateway, REST v4.
 *
 *   request  POST {base}/pg/v4/payment/request.json
 *   redirect GET  {base}/pg/StartPay/{authority}
 *   callback GET  {our callback}?Authority=...&Status=OK|NOK
 *   verify   POST {base}/pg/v4/payment/verify.json
 *
 * Amounts are sent in Rial with `currency: "IRR"`, matching how they are stored.
 *
 * The code that matters most is **101 on verify: already verified**. Zarinpal returns it
 * when a transaction has been verified before, which happens routinely — a client
 * double-submits, or the reconciliation sweep races the callback. It is a success, but the
 * caller must not grant credit for it a second time; `alreadyVerified` carries that signal
 * and the callback handler re-reads the invoice inside a transaction before granting.
 */

import type {
  CreatePaymentInput,
  CreatePaymentResult,
  PaymentProvider,
  VerifyPaymentInput,
  VerifyPaymentResult,
} from "./provider";

const ERROR_MESSAGES: Record<number, string> = {
  [-9]: "اطلاعات ارسال‌شده به درگاه معتبر نیست.",
  [-10]: "شناسه پذیرنده یا آی‌پی درگاه معتبر نیست.",
  [-11]: "درخواست مورد نظر یافت نشد.",
  [-12]: "تعداد تلاش‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.",
  [-15]: "درگاه پرداخت غیرفعال است.",
  [-16]: "سطح تأیید پذیرنده پایین‌تر از حد مجاز است.",
  [-30]: "این پذیرنده مجاز به این نوع تراکنش نیست.",
  [-31]: "حساب پذیرنده برای انجام تراکنش کامل نیست.",
  [-33]: "مبلغ تراکنش با مبلغ پرداخت‌شده مطابقت ندارد.",
  [-34]: "مبلغ از سقف مجاز تراکنش بیشتر است.",
  [-40]: "دسترسی به این متد مجاز نیست.",
  [-50]: "مبلغ پرداخت‌شده با مبلغ درخواست‌شده برابر نیست.",
  [-51]: "پرداخت ناموفق بود.",
  [-52]: "خطای غیرمنتظره در درگاه. با پشتیبانی زرین‌پال تماس بگیرید.",
  [-53]: "این تراکنش متعلق به پذیرنده دیگری است.",
  [-54]: "شناسه تراکنش نامعتبر است.",
};

function messageForCode(code: number | null, fallback: string): string {
  if (code !== null && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  return fallback;
}

/** Zarinpal returns `errors` as an object on failure and as an empty array on success. */
function readError(payload: unknown): { code: number | null; message: string } {
  const errors = (payload as { errors?: unknown } | null)?.errors;
  if (errors && !Array.isArray(errors) && typeof errors === "object") {
    const e = errors as { code?: number; message?: string };
    return {
      code: typeof e.code === "number" ? e.code : null,
      message: messageForCode(e.code ?? null, e.message ?? "خطای نامشخص از درگاه پرداخت."),
    };
  }
  return { code: null, message: "پاسخ نامعتبر از درگاه پرداخت دریافت شد." };
}

export type ZarinpalConfig = {
  merchantId: string;
  /** e.g. https://payment.zarinpal.com — swap for a sandbox host via env. */
  baseUrl: string;
  timeoutMs?: number;
};

export class ZarinpalProvider implements PaymentProvider {
  readonly name = "zarinpal";

  constructor(private readonly config: ZarinpalConfig) {}

  private async post(path: string, body: Record<string, unknown>): Promise<unknown> {
    const response = await fetch(`${this.config.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 20_000),
      cache: "no-store",
    });
    // Zarinpal answers with a JSON body on failures too, so parse before checking status.
    return response.json();
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    const request = {
      merchant_id: this.config.merchantId,
      amount: input.amountRial,
      currency: "IRR",
      callback_url: input.callbackUrl,
      description: input.description,
      metadata: {
        ...(input.email ? { email: input.email } : {}),
        ...(input.mobile ? { mobile: input.mobile } : {}),
      },
    };

    let payload: unknown;
    try {
      payload = await this.post("/pg/v4/payment/request.json", request);
    } catch {
      return {
        ok: false,
        code: null,
        message: "ارتباط با درگاه پرداخت برقرار نشد. لطفاً دوباره تلاش کنید.",
        raw: null,
      };
    }

    const data = (payload as { data?: { code?: number; authority?: string } })?.data;
    if (data?.code === 100 && data.authority) {
      return {
        ok: true,
        authority: data.authority,
        redirectUrl: `${this.config.baseUrl}/pg/StartPay/${data.authority}`,
        raw: payload,
      };
    }

    const { code, message } = readError(payload);
    return { ok: false, code: code ?? data?.code ?? null, message, raw: payload };
  }

  async verifyPayment(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    const request = {
      merchant_id: this.config.merchantId,
      amount: input.amountRial,
      authority: input.authority,
    };

    let payload: unknown;
    try {
      payload = await this.post("/pg/v4/payment/verify.json", request);
    } catch {
      // Deliberately not a failure: the money may well have moved. Leaving the payment
      // PENDING lets the reconciliation sweep retry rather than wrongly marking it failed.
      return {
        ok: false,
        code: null,
        message: "ارتباط با درگاه پرداخت برقرار نشد. وضعیت پرداخت نامشخص است.",
        raw: null,
      };
    }

    const data = (payload as {
      data?: { code?: number; ref_id?: number | string; card_pan?: string };
    })?.data;

    if (data && (data.code === 100 || data.code === 101) && data.ref_id !== undefined) {
      return {
        ok: true,
        alreadyVerified: data.code === 101,
        refId: String(data.ref_id),
        cardPan: data.card_pan ?? null,
        raw: payload,
      };
    }

    const { code, message } = readError(payload);
    return { ok: false, code: code ?? data?.code ?? null, message, raw: payload };
  }
}
