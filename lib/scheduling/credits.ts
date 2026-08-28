/**
 * Which package credit pays for a booking, and whether a cancellation earns it back.
 *
 * Pure, like slot generation: the caller loads the packages and passes `now` in. The
 * database enforces the invariant these rules assume (`sessionsUsed <= sessionsTotal`),
 * so a bug here cannot over-consume a package.
 */

export type CreditPackage = {
  id: string;
  sessionsTotal: number;
  sessionsUsed: number;
  /** Null means the package never expires. */
  expiresAt: Date | null;
  status: "PENDING" | "ACTIVE" | "EXPIRED" | "EXHAUSTED";
};

export function remainingCredits(pkg: CreditPackage): number {
  return Math.max(0, pkg.sessionsTotal - pkg.sessionsUsed);
}

/**
 * The package a new booking should draw from, or null when the client has no usable credit.
 *
 * Soonest expiry first, so a client with two packages spends the one that would otherwise
 * go to waste. Expiry is measured against the *session's* start rather than against now:
 * a package that lapses before the session cannot legitimately cover it, even though it is
 * still valid at the moment of booking.
 */
export function selectCreditPackage(
  packages: CreditPackage[],
  sessionStartsAt: Date,
): CreditPackage | null {
  const usable = packages.filter(
    (pkg) =>
      pkg.status === "ACTIVE" &&
      remainingCredits(pkg) > 0 &&
      (pkg.expiresAt === null || pkg.expiresAt.getTime() >= sessionStartsAt.getTime()),
  );

  if (usable.length === 0) return null;

  return usable.sort((a, b) => {
    // A package that never expires is spent last.
    const aExpiry = a.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const bExpiry = b.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
    if (aExpiry !== bExpiry) return aExpiry - bExpiry;
    return a.id.localeCompare(b.id); // stable, so tests and retries agree
  })[0];
}

/**
 * Whether cancelling now returns the credit.
 *
 * Inside the window the credit is forfeited — that is the point of the window. A
 * cancellation after the session has already started is always a forfeit.
 */
export function shouldReturnCredit(
  sessionStartsAt: Date,
  now: Date,
  cancellationWindowHours: number,
): boolean {
  const noticeMs = sessionStartsAt.getTime() - now.getTime();
  return noticeMs >= cancellationWindowHours * 3_600_000;
}

/** The status a package settles into after its credit count changes. */
export function packageStatusAfterChange(
  pkg: CreditPackage,
  now: Date,
): CreditPackage["status"] {
  if (pkg.status === "PENDING") return "PENDING";
  if (pkg.expiresAt !== null && pkg.expiresAt.getTime() < now.getTime()) return "EXPIRED";
  return remainingCredits(pkg) === 0 ? "EXHAUSTED" : "ACTIVE";
}
