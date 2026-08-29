import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { findLandingBySlug } from "@/lib/landing";
import { CoachLanding } from "@/components/landing";

/**
 * Slug-addressed landing page on the main domain. Always available once a coach enables their
 * page, so a coach can share and preview it before — or without ever — setting up a domain.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const landing = await findLandingBySlug((await params).slug);
  if (!landing) return {};
  return {
    title: landing.user.name ?? undefined,
    description: landing.landingHeadline ?? landing.title ?? undefined,
  };
}

export default async function CoachLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const landing = await findLandingBySlug((await params).slug);
  if (!landing) notFound();
  return <CoachLanding landing={landing} />;
}
