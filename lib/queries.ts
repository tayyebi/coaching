/**
 * Shared read queries.
 *
 * Anything that both a coach page and a client page need to read lives here, so the two
 * sides cannot drift into showing different truths about the same session.
 */

import { prisma } from "@/lib/db";
import { remainingCredits } from "@/lib/scheduling/credits";

export async function getUpcomingSessions(params: {
  coachId?: string;
  clientId?: string;
  limit?: number;
}) {
  return prisma.coachingSession.findMany({
    where: {
      status: "SCHEDULED",
      endsAt: { gt: new Date() },
      ...(params.coachId ? { coachId: params.coachId } : {}),
      ...(params.clientId ? { clientId: params.clientId } : {}),
    },
    include: {
      client: { include: { user: { select: { name: true, email: true } } } },
      coach: { include: { user: { select: { name: true } } } },
    },
    orderBy: { startsAt: "asc" },
    take: params.limit ?? 50,
  });
}

export async function getPastSessions(params: {
  coachId?: string;
  clientId?: string;
  limit?: number;
}) {
  return prisma.coachingSession.findMany({
    where: {
      ...(params.coachId ? { coachId: params.coachId } : {}),
      ...(params.clientId ? { clientId: params.clientId } : {}),
      OR: [{ endsAt: { lte: new Date() } }, { status: { in: ["CANCELLED", "NO_SHOW"] } }],
    },
    include: {
      client: { include: { user: { select: { name: true } } } },
      coach: { include: { user: { select: { name: true } } } },
    },
    orderBy: { startsAt: "desc" },
    take: params.limit ?? 50,
  });
}

/** Live packages plus the credit total, which is what every page actually wants to show. */
export async function getClientCredits(clientId: string) {
  const packages = await prisma.clientPackage.findMany({
    where: { clientId, status: { in: ["ACTIVE", "EXHAUSTED"] } },
    include: { package: { select: { name: true } } },
    orderBy: { expiresAt: "asc" },
  });

  const now = new Date();
  const usable = packages.filter(
    (pkg) =>
      pkg.status === "ACTIVE" &&
      (pkg.expiresAt === null || pkg.expiresAt.getTime() >= now.getTime()),
  );

  return {
    packages,
    totalRemaining: usable.reduce((sum, pkg) => sum + remainingCredits(pkg), 0),
  };
}

export async function getClientRoster() {
  return prisma.clientProfile.findMany({
    where: { status: "ACTIVE" },
    include: {
      user: { select: { name: true, email: true, phone: true } },
      primaryCoach: { select: { name: true } },
      _count: { select: { sessions: true, goals: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getCoaches() {
  return prisma.coachProfile.findMany({
    include: { user: { select: { name: true, email: true } } },
    orderBy: { user: { name: "asc" } },
  });
}
