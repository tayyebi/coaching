import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findLandingByDomain, findLandingBySlug, normalizeHost } from "@/lib/landing";

describe("normalizeHost", () => {
  it("lowercases the host", () => {
    expect(normalizeHost("Sara-Coaching.IR")).toBe("sara-coaching.ir");
  });

  it("strips the port, which the Host header carries when the app is published on 9234", () => {
    expect(normalizeHost("sara-coaching.ir:9234")).toBe("sara-coaching.ir");
    expect(normalizeHost("sara-coaching.ir:443")).toBe("sara-coaching.ir");
  });

  it("treats www as the same site, so a coach need not claim both", () => {
    expect(normalizeHost("www.sara-coaching.ir")).toBe("sara-coaching.ir");
  });

  it("keeps only the first value when proxies append to the header", () => {
    expect(normalizeHost("sara-coaching.ir, internal.lb")).toBe("sara-coaching.ir");
  });

  it("does not mistake an inner www for a prefix", () => {
    expect(normalizeHost("my-www.example.ir")).toBe("my-www.example.ir");
  });

  it("leaves a bracketed IPv6 literal intact apart from its port", () => {
    expect(normalizeHost("[::1]:9234")).toBe("[::1]");
  });

  it("returns null for a missing or empty host", () => {
    expect(normalizeHost(null)).toBeNull();
    expect(normalizeHost(undefined)).toBeNull();
    expect(normalizeHost("")).toBeNull();
  });
});

/**
 * Resolution is what decides whether a request gets a landing page or the app, so it is
 * tested against a real database rather than a mock.
 */
describe("landing resolution", () => {
  beforeEach(async () => {
    await prisma.coachProfile.deleteMany();
    await prisma.user.deleteMany();

    const user = await prisma.user.create({
      data: { email: "sara@test.local", name: "سارا", role: "COACH", status: "ACTIVE" },
    });
    await prisma.coachProfile.create({
      data: {
        userId: user.id,
        landingEnabled: true,
        landingSlug: "sara",
        landingDomain: "sara-coaching.ir",
      },
    });
  });

  afterAll(async () => {
    await prisma.coachProfile.deleteMany();
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  it("resolves a coach's custom domain", async () => {
    expect(await findLandingByDomain("sara-coaching.ir")).not.toBeNull();
  });

  it("resolves it through the port and www the proxy may add", async () => {
    expect(await findLandingByDomain("WWW.sara-coaching.ir:9234")).not.toBeNull();
  });

  // The rest of these are the "any other domain launches the app normally" requirement:
  // returning null is what makes the root route fall through to its usual redirect.
  it("returns null for an unknown domain", async () => {
    expect(await findLandingByDomain("somewhere-else.example")).toBeNull();
  });

  it("returns null for the app's own domain", async () => {
    const appHost = new URL(process.env.APP_URL!).host;
    expect(await findLandingByDomain(appHost)).toBeNull();
  });

  it("returns null when the coach has not enabled the page", async () => {
    await prisma.coachProfile.updateMany({ data: { landingEnabled: false } });
    expect(await findLandingByDomain("sara-coaching.ir")).toBeNull();
    expect(await findLandingBySlug("sara")).toBeNull();
  });

  it("resolves by slug on the main domain", async () => {
    const landing = await findLandingBySlug("sara");
    expect(landing?.user.name).toBe("سارا");
  });
});
