/**
 * Integration tests against a real Postgres.
 *
 * Idempotency is fundamentally a database property — a mocked Prisma would test the mock,
 * not the guarantee. These run against `coaching_test`, which `tests/setup.ts` points at.
 */

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { FakeGateway } from "@/lib/payments/fake";
import {
  reconcilePendingPayments,
  settlePayment,
  startPackagePurchase,
} from "@/lib/payments/service";
import type { PaymentProvider, VerifyPaymentResult } from "@/lib/payments/provider";

const APP_URL = "http://localhost:3000";

async function reset() {
  // Order matters: children before parents, since not every FK cascades.
  await prisma.payment.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.coachingSession.deleteMany();
  await prisma.clientPackage.deleteMany();
  await prisma.package.deleteMany();
  await prisma.clientProfile.deleteMany();
  await prisma.coachProfile.deleteMany();
  await prisma.user.deleteMany();
}

async function fixtures() {
  const user = await prisma.user.create({
    data: { email: "client@test.local", role: "CLIENT", status: "ACTIVE", phone: "09120000000" },
  });
  const client = await prisma.clientProfile.create({ data: { userId: user.id } });
  const pkg = await prisma.package.create({
    data: {
      name: "بسته ۵ جلسه‌ای",
      sessionCount: 5,
      priceRial: 25_000_000,
      validityDays: 180,
    },
  });
  return { client, pkg };
}

async function authorityFor(invoiceId: string) {
  const payment = await prisma.payment.findFirstOrThrow({ where: { invoiceId } });
  return payment.authority;
}

beforeEach(reset);
afterAll(async () => {
  await reset();
  await prisma.$disconnect();
});

describe("startPackagePurchase", () => {
  it("creates a PENDING invoice, package and payment, granting nothing yet", async () => {
    const { client, pkg } = await fixtures();
    const gateway = new FakeGateway(APP_URL);

    const result = await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: gateway,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: result.invoiceId },
      include: { clientPackage: true, payments: true },
    });

    expect(invoice.status).toBe("PENDING");
    expect(invoice.amountRial).toBe(25_000_000);
    // The credits exist but are inert until the money arrives.
    expect(invoice.clientPackage?.status).toBe("PENDING");
    expect(invoice.payments).toHaveLength(1);
    expect(invoice.payments[0].status).toBe("PENDING");
  });

  it("bills the catalogue price, not anything a caller could supply", async () => {
    const { client, pkg } = await fixtures();
    const gateway = new FakeGateway(APP_URL);
    const result = await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: gateway,
    });
    if (!result.ok) throw new Error("purchase failed");

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: result.invoiceId },
    });
    expect(payment.amountRial).toBe(pkg.priceRial);
  });

  it("refuses an inactive package", async () => {
    const { client, pkg } = await fixtures();
    await prisma.package.update({ where: { id: pkg.id }, data: { isActive: false } });

    const result = await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: new FakeGateway(APP_URL),
    });
    expect(result.ok).toBe(false);
  });
});

describe("settlePayment", () => {
  async function purchase() {
    const { client, pkg } = await fixtures();
    const gateway = new FakeGateway(APP_URL);
    const started = await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: gateway,
    });
    if (!started.ok) throw new Error("purchase failed");
    return { client, pkg, gateway, invoiceId: started.invoiceId };
  }

  it("grants credits and marks the invoice paid", async () => {
    const { gateway, invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    const result = await settlePayment({ authority, gatewayReportedOk: true, provider: gateway });

    expect(result.status).toBe("PAID");
    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { clientPackage: true },
    });
    expect(invoice.status).toBe("PAID");
    expect(invoice.paidAt).not.toBeNull();
    expect(invoice.clientPackage?.status).toBe("ACTIVE");
    expect(invoice.clientPackage?.sessionsTotal).toBe(5);
    expect(invoice.clientPackage?.sessionsUsed).toBe(0);
    expect(invoice.clientPackage?.expiresAt).not.toBeNull();
  });

  it("does not grant credits twice when the callback is replayed", async () => {
    const { gateway, invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    const first = await settlePayment({ authority, gatewayReportedOk: true, provider: gateway });
    const second = await settlePayment({ authority, gatewayReportedOk: true, provider: gateway });
    const third = await settlePayment({ authority, gatewayReportedOk: true, provider: gateway });

    expect(first.status).toBe("PAID");
    expect(second.status).toBe("ALREADY_PAID");
    expect(third.status).toBe("ALREADY_PAID");

    // The guarantee this whole module exists for.
    const packages = await prisma.clientPackage.findMany();
    expect(packages).toHaveLength(1);
    expect(packages[0].sessionsTotal).toBe(5);

    const invoices = await prisma.invoice.findMany();
    expect(invoices).toHaveLength(1);
    expect(invoices[0].status).toBe("PAID");
  });

  it("treats a gateway 'already verified' response as success without re-granting", async () => {
    const { invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    // A provider that always answers like Zarinpal code 101.
    const alwaysAlreadyVerified: PaymentProvider = {
      name: "stub",
      createPayment: async () => {
        throw new Error("not used");
      },
      verifyPayment: async (): Promise<VerifyPaymentResult> => ({
        ok: true,
        alreadyVerified: true,
        refId: "REF-101",
        cardPan: null,
        raw: { code: 101 },
      }),
    };

    const first = await settlePayment({
      authority,
      gatewayReportedOk: true,
      provider: alwaysAlreadyVerified,
    });
    const second = await settlePayment({
      authority,
      gatewayReportedOk: true,
      provider: alwaysAlreadyVerified,
    });

    // The first call still grants: our database, not the gateway's flag, decides.
    expect(first.status).toBe("PAID");
    expect(second.status).toBe("ALREADY_PAID");
    const pkgs = await prisma.clientPackage.findMany();
    expect(pkgs[0].status).toBe("ACTIVE");
    expect(pkgs[0].sessionsUsed).toBe(0);
  });

  it("grants exactly once under concurrent settlement", async () => {
    const { gateway, invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        settlePayment({ authority, gatewayReportedOk: true, provider: gateway }),
      ),
    );

    expect(results.filter((r) => r.status === "PAID")).toHaveLength(1);
    const pkgs = await prisma.clientPackage.findMany();
    expect(pkgs).toHaveLength(1);
    expect(pkgs[0].status).toBe("ACTIVE");
  });

  it("fails the invoice when the client cancels at the gateway", async () => {
    const { gateway, invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    const result = await settlePayment({
      authority,
      gatewayReportedOk: false,
      provider: gateway,
    });

    expect(result.status).toBe("FAILED");
    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { clientPackage: true },
    });
    expect(invoice.status).toBe("FAILED");
    // Credits must stay inert.
    expect(invoice.clientPackage?.status).toBe("PENDING");
  });

  it("rejects a verification whose amount does not match the invoice", async () => {
    const { gateway, invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    // Tamper with the stored amount so the gateway's amount check disagrees.
    await prisma.payment.updateMany({ where: { authority }, data: { amountRial: 1_000 } });

    const result = await settlePayment({ authority, gatewayReportedOk: true, provider: gateway });

    expect(result.status).toBe("FAILED");
    const pkgs = await prisma.clientPackage.findMany();
    expect(pkgs[0].status).toBe("PENDING");
  });

  it("leaves the payment PENDING when the gateway is unreachable", async () => {
    const { invoiceId } = await purchase();
    const authority = await authorityFor(invoiceId);

    const unreachable: PaymentProvider = {
      name: "stub",
      createPayment: async () => {
        throw new Error("not used");
      },
      verifyPayment: async (): Promise<VerifyPaymentResult> => ({
        ok: false,
        code: null, // transport failure, not a gateway rejection
        message: "network",
        raw: null,
      }),
    };

    const result = await settlePayment({
      authority,
      gatewayReportedOk: true,
      provider: unreachable,
    });

    expect(result.status).toBe("UNRESOLVED");
    // Still PENDING, so the reconciliation sweep will retry rather than losing the money.
    const payment = await prisma.payment.findUniqueOrThrow({ where: { authority } });
    expect(payment.status).toBe("PENDING");
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(invoice.status).toBe("PENDING");
  });

  it("reports an unknown authority rather than throwing", async () => {
    const result = await settlePayment({
      authority: "DOES-NOT-EXIST",
      gatewayReportedOk: true,
      provider: new FakeGateway(APP_URL),
    });
    expect(result.status).toBe("NOT_FOUND");
  });
});

describe("reconcilePendingPayments", () => {
  it("settles a payment whose client never returned from the gateway", async () => {
    const { client, pkg } = await fixtures();
    const gateway = new FakeGateway(APP_URL);
    const started = await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: gateway,
    });
    if (!started.ok) throw new Error("purchase failed");

    // Backdate the attempt past the sweep's cutoff.
    await prisma.payment.updateMany({
      where: { invoiceId: started.invoiceId },
      data: { createdAt: new Date(Date.now() - 60 * 60_000) },
    });

    const result = await reconcilePendingPayments({ olderThanMinutes: 15, provider: gateway });

    expect(result).toEqual({ checked: 1, settled: 1 });
    const invoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: started.invoiceId },
      include: { clientPackage: true },
    });
    expect(invoice.status).toBe("PAID");
    expect(invoice.clientPackage?.status).toBe("ACTIVE");
  });

  it("ignores attempts that are still fresh", async () => {
    const { client, pkg } = await fixtures();
    const gateway = new FakeGateway(APP_URL);
    await startPackagePurchase({
      clientId: client.id,
      packageId: pkg.id,
      appUrl: APP_URL,
      provider: gateway,
    });

    const result = await reconcilePendingPayments({ olderThanMinutes: 15, provider: gateway });
    expect(result).toEqual({ checked: 0, settled: 0 });
  });
});
