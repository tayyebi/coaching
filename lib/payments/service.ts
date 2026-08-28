/**
 * Purchase and settlement.
 *
 * The one rule everything here exists to protect: **a paid invoice grants credits exactly
 * once**, no matter how many times settlement is attempted. It is attempted more than once
 * routinely — the client refreshes the callback URL, the reconciliation sweep races the
 * live callback, or Zarinpal answers 101 ("already verified").
 *
 * Three independent guards, deliberately overlapping:
 *   1. `Payment.authority` is unique, so a replayed callback cannot create a second row.
 *   2. Settlement claims the invoice with a conditional UPDATE that only matches while it
 *      is still PENDING; a losing racer updates zero rows and grants nothing.
 *   3. The gateway's `alreadyVerified` flag is logged but never itself used to decide —
 *      the database state decides.
 *
 * Note the ordering: the gateway round trip happens *between* transactions, never inside
 * one. Holding a transaction open across a network call is how connection pools die.
 */

import { prisma } from "@/lib/db";
import { getPaymentProvider, type PaymentProvider } from ".";

export type StartPurchaseResult =
  | { ok: true; redirectUrl: string; invoiceId: string }
  | { ok: false; message: string };

export type SettleResult =
  | { status: "PAID"; invoiceId: string; refId: string }
  | { status: "ALREADY_PAID"; invoiceId: string; refId: string | null }
  | { status: "FAILED"; invoiceId: string; message: string }
  | { status: "UNRESOLVED"; invoiceId: string; message: string }
  | { status: "NOT_FOUND"; message: string };

export async function startPackagePurchase(params: {
  clientId: string;
  packageId: string;
  appUrl: string;
  provider?: PaymentProvider;
}): Promise<StartPurchaseResult> {
  const provider = params.provider ?? getPaymentProvider();

  const pkg = await prisma.package.findUnique({ where: { id: params.packageId } });
  if (!pkg || !pkg.isActive) return { ok: false, message: "این بسته در دسترس نیست." };

  const client = await prisma.clientProfile.findUnique({
    where: { id: params.clientId },
    include: { user: { select: { email: true, phone: true } } },
  });
  if (!client) return { ok: false, message: "پروفایل مراجع یافت نشد." };

  // The package is created up front but stays PENDING and grants nothing until settlement.
  const { invoice } = await prisma.$transaction(async (tx) => {
    const clientPackage = await tx.clientPackage.create({
      data: {
        clientId: params.clientId,
        packageId: pkg.id,
        sessionsTotal: pkg.sessionCount,
        status: "PENDING",
      },
    });

    const invoice = await tx.invoice.create({
      data: {
        clientId: params.clientId,
        clientPackageId: clientPackage.id,
        amountRial: pkg.priceRial,
        status: "PENDING",
        description: `خرید بسته «${pkg.name}»`,
      },
    });

    return { invoice, clientPackage };
  });

  const callbackUrl = new URL("/api/payments/callback", params.appUrl).toString();
  const created = await provider.createPayment({
    // Read from the invoice we just wrote, never from anything client-supplied.
    amountRial: invoice.amountRial,
    description: invoice.description,
    callbackUrl,
    email: client.user.email,
    mobile: client.user.phone,
  });

  if (!created.ok) {
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: "FAILED" },
    });
    return { ok: false, message: created.message };
  }

  await prisma.payment.create({
    data: {
      invoiceId: invoice.id,
      provider: provider.name,
      authority: created.authority,
      amountRial: invoice.amountRial,
      status: "PENDING",
      rawRequest: { callbackUrl, amountRial: invoice.amountRial },
      rawResponse: created.raw as object,
    },
  });

  return { ok: true, redirectUrl: created.redirectUrl, invoiceId: invoice.id };
}

/**
 * Settle one payment attempt. Safe to call repeatedly with the same authority — that is
 * the whole point.
 *
 * `gatewayReportedOk` is Zarinpal's `Status` query parameter. The reconciliation sweep
 * passes `true` because it has no callback to read it from, and lets verification decide.
 */
export async function settlePayment(params: {
  authority: string;
  gatewayReportedOk: boolean;
  provider?: PaymentProvider;
  now?: Date;
}): Promise<SettleResult> {
  const provider = params.provider ?? getPaymentProvider();
  const now = params.now ?? new Date();

  const payment = await prisma.payment.findUnique({
    where: { authority: params.authority },
    include: { invoice: true },
  });

  if (!payment) {
    return { status: "NOT_FOUND", message: "تراکنش موردنظر یافت نشد." };
  }

  // Fast path for a replayed callback on an invoice that is already settled.
  if (payment.invoice.status === "PAID") {
    return {
      status: "ALREADY_PAID",
      invoiceId: payment.invoiceId,
      refId: payment.refId,
    };
  }

  if (!params.gatewayReportedOk) {
    await markFailed(payment.id, payment.invoiceId, "CANCELLED");
    return {
      status: "FAILED",
      invoiceId: payment.invoiceId,
      message: "پرداخت توسط شما لغو شد.",
    };
  }

  // Network round trip, deliberately outside any transaction.
  const verified = await provider.verifyPayment({
    authority: params.authority,
    amountRial: payment.amountRial,
  });

  if (!verified.ok) {
    // A transport failure leaves the payment PENDING on purpose: the money may have moved,
    // and the reconciliation sweep will ask again. Only a definite gateway rejection fails it.
    if (verified.code === null) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { rawResponse: verified.raw as object },
      });
      return {
        status: "UNRESOLVED",
        invoiceId: payment.invoiceId,
        message: "وضعیت پرداخت هنوز مشخص نیست. تا دقایقی دیگر بررسی می‌شود.",
      };
    }

    await markFailed(payment.id, payment.invoiceId, "FAILED", verified.code, verified.raw);
    return { status: "FAILED", invoiceId: payment.invoiceId, message: verified.message };
  }

  const granted = await prisma.$transaction(async (tx) => {
    // The claim. Only the caller that flips PENDING -> PAID grants credits; everyone else
    // sees zero rows and falls through to ALREADY_PAID.
    const claimed = await tx.invoice.updateMany({
      where: { id: payment.invoiceId, status: "PENDING" },
      data: { status: "PAID", paidAt: now },
    });

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "PAID",
        refId: verified.refId,
        cardPan: verified.cardPan,
        verifiedAt: now,
        rawResponse: verified.raw as object,
      },
    });

    if (claimed.count === 0) return false;

    if (payment.invoice.clientPackageId) {
      const clientPackage = await tx.clientPackage.findUnique({
        where: { id: payment.invoice.clientPackageId },
        include: { package: { select: { validityDays: true } } },
      });

      if (clientPackage && clientPackage.status === "PENDING") {
        const expiresAt = new Date(
          now.getTime() + clientPackage.package.validityDays * 86_400_000,
        );
        await tx.clientPackage.update({
          where: { id: clientPackage.id },
          data: { status: "ACTIVE", purchasedAt: now, expiresAt },
        });
      }
    }

    return true;
  });

  return granted
    ? { status: "PAID", invoiceId: payment.invoiceId, refId: verified.refId }
    : { status: "ALREADY_PAID", invoiceId: payment.invoiceId, refId: verified.refId };
}

async function markFailed(
  paymentId: string,
  invoiceId: string,
  paymentStatus: "FAILED" | "CANCELLED",
  failureCode?: number | null,
  raw?: unknown,
) {
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: paymentId },
      data: {
        status: paymentStatus,
        failureCode: failureCode ?? null,
        ...(raw === undefined ? {} : { rawResponse: raw as object }),
      },
    });
    // Only fail an invoice that is still pending; never downgrade a paid one.
    await tx.invoice.updateMany({
      where: { id: invoiceId, status: "PENDING" },
      data: { status: "FAILED" },
    });
  });
}

/**
 * Re-verify payments left hanging because the client never came back from the gateway.
 *
 * Without this, a client who closes the browser after paying is charged and gets nothing.
 * Run from `/api/cron/reconcile-payments`.
 */
export async function reconcilePendingPayments(params: {
  olderThanMinutes?: number;
  provider?: PaymentProvider;
  now?: Date;
}): Promise<{ checked: number; settled: number }> {
  const now = params.now ?? new Date();
  const cutoff = new Date(now.getTime() - (params.olderThanMinutes ?? 15) * 60_000);

  const stale = await prisma.payment.findMany({
    where: { status: "PENDING", createdAt: { lt: cutoff } },
    select: { authority: true },
    take: 100,
  });

  let settled = 0;
  for (const { authority } of stale) {
    const result = await settlePayment({
      authority,
      // No callback to read a status from; verification is the source of truth here.
      gatewayReportedOk: true,
      provider: params.provider,
      now,
    });
    if (result.status === "PAID") settled += 1;
  }

  return { checked: stale.length, settled };
}
