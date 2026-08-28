import { describe, expect, it } from "vitest";
import {
  packageStatusAfterChange,
  remainingCredits,
  selectCreditPackage,
  shouldReturnCredit,
  type CreditPackage,
} from "@/lib/scheduling/credits";

function pkg(overrides: Partial<CreditPackage> & { id: string }): CreditPackage {
  return {
    sessionsTotal: 5,
    sessionsUsed: 0,
    expiresAt: null,
    status: "ACTIVE",
    ...overrides,
  };
}

const SESSION_AT = new Date("2026-10-01T08:00:00Z");

describe("selectCreditPackage", () => {
  it("returns null when the client has no packages", () => {
    expect(selectCreditPackage([], SESSION_AT)).toBeNull();
  });

  it("spends the package that expires soonest", () => {
    const chosen = selectCreditPackage(
      [
        pkg({ id: "later", expiresAt: new Date("2026-12-01T00:00:00Z") }),
        pkg({ id: "sooner", expiresAt: new Date("2026-11-01T00:00:00Z") }),
      ],
      SESSION_AT,
    );
    expect(chosen?.id).toBe("sooner");
  });

  it("spends a never-expiring package last", () => {
    const chosen = selectCreditPackage(
      [
        pkg({ id: "forever", expiresAt: null }),
        pkg({ id: "dated", expiresAt: new Date("2026-11-01T00:00:00Z") }),
      ],
      SESSION_AT,
    );
    expect(chosen?.id).toBe("dated");
  });

  it("skips an exhausted package", () => {
    expect(
      selectCreditPackage([pkg({ id: "spent", sessionsUsed: 5, sessionsTotal: 5 })], SESSION_AT),
    ).toBeNull();
  });

  it("skips a package that is not ACTIVE", () => {
    expect(selectCreditPackage([pkg({ id: "unpaid", status: "PENDING" })], SESSION_AT))
      .toBeNull();
    expect(selectCreditPackage([pkg({ id: "old", status: "EXPIRED" })], SESSION_AT))
      .toBeNull();
  });

  it("rejects a package that lapses before the session, even though it is valid today", () => {
    // The distinction that matters: valid at booking time, expired by the session date.
    expect(
      selectCreditPackage(
        [pkg({ id: "lapses", expiresAt: new Date("2026-09-15T00:00:00Z") })],
        SESSION_AT,
      ),
    ).toBeNull();
  });

  it("accepts a package expiring exactly at the session start", () => {
    expect(
      selectCreditPackage([pkg({ id: "edge", expiresAt: SESSION_AT })], SESSION_AT)?.id,
    ).toBe("edge");
  });

  it("is stable when two packages share an expiry", () => {
    const at = new Date("2026-11-01T00:00:00Z");
    const packages = [pkg({ id: "b", expiresAt: at }), pkg({ id: "a", expiresAt: at })];
    expect(selectCreditPackage(packages, SESSION_AT)?.id).toBe("a");
    expect(selectCreditPackage([...packages].reverse(), SESSION_AT)?.id).toBe("a");
  });
});

describe("shouldReturnCredit", () => {
  const sessionAt = new Date("2026-10-01T12:00:00Z");

  it("returns the credit with more notice than the window", () => {
    expect(shouldReturnCredit(sessionAt, new Date("2026-09-30T00:00:00Z"), 24)).toBe(true);
  });

  it("returns the credit at exactly the window boundary", () => {
    expect(shouldReturnCredit(sessionAt, new Date("2026-09-30T12:00:00Z"), 24)).toBe(true);
  });

  it("forfeits the credit inside the window", () => {
    expect(shouldReturnCredit(sessionAt, new Date("2026-09-30T12:00:01Z"), 24)).toBe(false);
  });

  it("forfeits the credit once the session has started", () => {
    expect(shouldReturnCredit(sessionAt, new Date("2026-10-01T13:00:00Z"), 24)).toBe(false);
  });
});

describe("packageStatusAfterChange", () => {
  const now = new Date("2026-10-01T00:00:00Z");

  it("becomes EXHAUSTED when the last credit is spent", () => {
    expect(packageStatusAfterChange(pkg({ id: "p", sessionsUsed: 5 }), now)).toBe("EXHAUSTED");
  });

  it("returns to ACTIVE when a credit comes back", () => {
    expect(
      packageStatusAfterChange(pkg({ id: "p", sessionsUsed: 4, status: "EXHAUSTED" }), now),
    ).toBe("ACTIVE");
  });

  it("becomes EXPIRED once past its expiry, even with credits left", () => {
    expect(
      packageStatusAfterChange(
        pkg({ id: "p", sessionsUsed: 1, expiresAt: new Date("2026-09-01T00:00:00Z") }),
        now,
      ),
    ).toBe("EXPIRED");
  });

  it("leaves an unpaid package PENDING", () => {
    expect(packageStatusAfterChange(pkg({ id: "p", status: "PENDING" }), now)).toBe("PENDING");
  });
});

describe("remainingCredits", () => {
  it("never reports a negative balance", () => {
    expect(remainingCredits(pkg({ id: "p", sessionsUsed: 7, sessionsTotal: 5 }))).toBe(0);
  });
});
