import { prisma } from "@/lib/db";

/**
 * Public landing pages are addressed two ways: by a slug on the main domain (/c/sara) and by
 * a custom domain CNAME'd to this server. Both resolve through here.
 */

/**
 * Reduce a Host header to a comparable hostname.
 *
 * The header carries things the stored domain never should: a port (the app is published on
 * 9234 and sits behind a proxy, so `example.com:9234` reaches us in some setups), arbitrary
 * casing, and possibly a comma-joined list if more than one proxy appended a value.
 *
 * `www.` is stripped so a coach who registers `sara.com` is also reachable at `www.sara.com`
 * without having to claim both.
 */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]!.trim().toLowerCase();
  // Strip the port, but not the colons inside a bracketed IPv6 literal.
  const withoutPort = first.replace(/:\d+$/, "");
  const withoutWww = withoutPort.replace(/^www\./, "");
  return withoutWww || null;
}

/**
 * The origin the app itself answers on. Landing pages link back here for anything that needs
 * a session, because Auth.js issues cookies and callbacks against this origin only — a
 * sign-in started on a coach's custom domain would land on a cookie it cannot read.
 */
export function canonicalAppUrl(): string {
  return (process.env.APP_URL ?? "").replace(/\/+$/, "");
}

/** The app's own hostname, which no coach may claim as a landing domain. */
export function canonicalHost(): string | null {
  try {
    return normalizeHost(new URL(canonicalAppUrl()).host);
  } catch {
    return null;
  }
}

const landingSelect = {
  id: true,
  title: true,
  bio: true,
  landingSlug: true,
  landingDomain: true,
  landingHeadline: true,
  landingIntro: true,
  landingCtaLabel: true,
  user: { select: { name: true } },
} as const;

export type Landing = NonNullable<Awaited<ReturnType<typeof findLandingBySlug>>>;

/**
 * Resolve a request's Host to a coach landing page.
 *
 * Returns null for the app's own domain and for any unrecognised host, which is what lets the
 * root route fall through and serve the app normally.
 */
export async function findLandingByDomain(host: string | null | undefined) {
  const domain = normalizeHost(host);
  if (!domain || domain === canonicalHost()) return null;

  return prisma.coachProfile.findFirst({
    where: { landingDomain: domain, landingEnabled: true },
    select: landingSelect,
  });
}

export async function findLandingBySlug(slug: string) {
  return prisma.coachProfile.findFirst({
    where: { landingSlug: slug.toLowerCase(), landingEnabled: true },
    select: landingSelect,
  });
}
