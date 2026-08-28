/**
 * Integration tests for booking and cancellation.
 *
 * The races these cover cannot be tested against a mock: they are settled by the exclusion
 * constraint and by conditional UPDATEs, both of which live in Postgres.
 */

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { bookSession, cancelSession } from "@/lib/scheduling/booking";

const SLOT = new Date("2026-11-07T06:00:00Z");
const LATER_SLOT = new Date("2026-11-07T09:00:00Z");

async function reset() {
  await prisma.payment.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.coachingSession.deleteMany();
  await prisma.clientPackage.deleteMany();
  await prisma.package.deleteMany();
  await prisma.clientProfile.deleteMany();
  await prisma.coachProfile.deleteMany();
  await prisma.user.deleteMany();
}

async function fixtures({ credits = 5 }: { credits?: number } = {}) {
  const coachUser = await prisma.user.create({
    data: { email: "coach@test.local", role: "COACH", status: "ACTIVE" },
  });
  const coach = await prisma.coachProfile.create({
    data: { userId: coachUser.id, defaultMeetingUrl: "https://meet.example/room" },
  });

  const clientUser = await prisma.user.create({
    data: { email: "client@test.local", role: "CLIENT", status: "ACTIVE" },
  });
  const client = await prisma.clientProfile.create({ data: { userId: clientUser.id } });

  const pkg = await prisma.package.create({
    data: { name: "بسته آزمایشی", sessionCount: credits, priceRial: 1_000_000 },
  });

  const clientPackage = credits
    ? await prisma.clientPackage.create({
        data: {
          clientId: client.id,
          packageId: pkg.id,
          sessionsTotal: credits,
          status: "ACTIVE",
          purchasedAt: new Date(),
          expiresAt: new Date("2027-01-01T00:00:00Z"),
        },
      })
    : null;

  return { coach, client, clientUser, clientPackage };
}

beforeEach(reset);
afterAll(async () => {
  await reset();
  await prisma.$disconnect();
});

describe("bookSession", () => {
  it("books a session and consumes one credit", async () => {
    const { coach, client, clientPackage } = await fixtures();

    const result = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });

    expect(result.ok).toBe(true);
    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(1);
    expect(pkg.status).toBe("ACTIVE");

    const session = await prisma.coachingSession.findFirstOrThrow();
    expect(session.status).toBe("SCHEDULED");
    expect(session.clientPackageId).toBe(clientPackage!.id);
    expect(session.endsAt.toISOString()).toBe("2026-11-07T07:00:00.000Z");
    // Falls back to the coach's default meeting link.
    expect(session.meetingUrl).toBe("https://meet.example/room");
  });

  it("marks the package EXHAUSTED when the last credit is spent", async () => {
    const { coach, client, clientPackage } = await fixtures({ credits: 1 });

    await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });

    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.status).toBe("EXHAUSTED");
  });

  it("refuses to book without credit", async () => {
    const { coach, client } = await fixtures({ credits: 0 });

    const result = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });

    expect(result).toEqual({ ok: false, reason: "NO_CREDIT" });
    expect(await prisma.coachingSession.count()).toBe(0);
  });

  it("gives the slot to exactly one of two simultaneous bookings", async () => {
    const { coach, client } = await fixtures({ credits: 5 });

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        bookSession({
          clientId: client.id,
          coachId: coach.id,
          startsAt: SLOT,
          durationMinutes: 60,
        }),
      ),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "SLOT_TAKEN")).toHaveLength(3);
    expect(await prisma.coachingSession.count({ where: { status: "SCHEDULED" } })).toBe(1);
  });

  it("does not consume a credit for a booking that loses the slot race", async () => {
    const { coach, client, clientPackage } = await fixtures({ credits: 5 });

    await Promise.all(
      Array.from({ length: 4 }, () =>
        bookSession({
          clientId: client.id,
          coachId: coach.id,
          startsAt: SLOT,
          durationMinutes: 60,
        }),
      ),
    );

    // The losers' transactions roll back, so only the winner's credit is spent.
    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(1);
  });

  it("never over-consumes a package when the last credit is contested", async () => {
    const { coach, client, clientPackage } = await fixtures({ credits: 1 });

    // Different slots, so the exclusion constraint is not what stops the second booking —
    // the conditional credit UPDATE is.
    const results = await Promise.all([
      bookSession({ clientId: client.id, coachId: coach.id, startsAt: SLOT, durationMinutes: 60 }),
      bookSession({
        clientId: client.id,
        coachId: coach.id,
        startsAt: LATER_SLOT,
        durationMinutes: 60,
      }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(1);
    expect(await prisma.coachingSession.count()).toBe(1);
  });

  it("allows an adjacent, non-overlapping slot", async () => {
    const { coach, client } = await fixtures();

    const first = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });
    const second = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: new Date(SLOT.getTime() + 60 * 60_000),
      durationMinutes: 60,
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  it("skips a package that expires before the session", async () => {
    const { coach, client, clientPackage } = await fixtures();
    await prisma.clientPackage.update({
      where: { id: clientPackage!.id },
      data: { expiresAt: new Date("2026-10-01T00:00:00Z") }, // before SLOT
    });

    const result = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });

    expect(result).toEqual({ ok: false, reason: "NO_CREDIT" });
  });

  it("reports a missing coach rather than throwing", async () => {
    const { client } = await fixtures();
    const result = await bookSession({
      clientId: client.id,
      coachId: "no-such-coach",
      startsAt: SLOT,
      durationMinutes: 60,
    });
    expect(result).toEqual({ ok: false, reason: "COACH_NOT_FOUND" });
  });
});

describe("cancelSession", () => {
  async function booked(credits = 5) {
    const f = await fixtures({ credits });
    const result = await bookSession({
      clientId: f.client.id,
      coachId: f.coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });
    if (!result.ok) throw new Error("booking failed");
    return { ...f, sessionId: result.sessionId };
  }

  it("returns the credit when cancelled outside the window", async () => {
    const { sessionId, clientUser, clientPackage } = await booked();

    const result = await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now: new Date("2026-11-01T00:00:00Z"), // days of notice
    });

    expect(result).toEqual({ ok: true, creditReturned: true });
    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(0);
    expect(pkg.status).toBe("ACTIVE");

    const session = await prisma.coachingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.status).toBe("CANCELLED");
    expect(session.creditForfeited).toBe(false);
  });

  it("forfeits the credit when cancelled inside the window", async () => {
    const { sessionId, clientUser, clientPackage } = await booked();

    const result = await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now: new Date("2026-11-07T00:00:00Z"), // 6 hours' notice
    });

    expect(result).toEqual({ ok: true, creditReturned: false });
    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(1);

    const session = await prisma.coachingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.creditForfeited).toBe(true);
  });

  it("reactivates an exhausted package when the credit comes back", async () => {
    const { sessionId, clientUser, clientPackage } = await booked(1);
    expect(
      (await prisma.clientPackage.findUniqueOrThrow({ where: { id: clientPackage!.id } })).status,
    ).toBe("EXHAUSTED");

    await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now: new Date("2026-11-01T00:00:00Z"),
    });

    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.status).toBe("ACTIVE");
    expect(pkg.sessionsUsed).toBe(0);
  });

  it("returns the credit only once when cancelled twice", async () => {
    const { sessionId, clientUser, clientPackage } = await booked();
    const now = new Date("2026-11-01T00:00:00Z");

    const first = await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now,
    });
    const second = await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now,
    });

    expect(first).toEqual({ ok: true, creditReturned: true });
    expect(second).toEqual({ ok: false, reason: "ALREADY_CANCELLED" });

    const pkg = await prisma.clientPackage.findUniqueOrThrow({
      where: { id: clientPackage!.id },
    });
    expect(pkg.sessionsUsed).toBe(0); // not -1
  });

  it("frees the slot for rebooking", async () => {
    const { sessionId, clientUser, coach, client } = await booked();

    await cancelSession({
      sessionId,
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
      now: new Date("2026-11-01T00:00:00Z"),
    });

    const rebooked = await bookSession({
      clientId: client.id,
      coachId: coach.id,
      startsAt: SLOT,
      durationMinutes: 60,
    });
    expect(rebooked.ok).toBe(true);
  });

  it("reports a missing session rather than throwing", async () => {
    const { clientUser } = await fixtures();
    const result = await cancelSession({
      sessionId: "no-such-session",
      cancelledById: clientUser.id,
      cancellationWindowHours: 24,
    });
    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
  });
});
