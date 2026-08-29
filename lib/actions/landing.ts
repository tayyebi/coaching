"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireCoach } from "@/lib/authz";
import { canonicalHost, normalizeHost } from "@/lib/landing";
import { fa } from "@/lib/i18n/fa";
import type { ActionState } from "./booking";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

const schema = z.object({
  enabled: z.boolean(),
  slug: z.string().trim().toLowerCase().optional(),
  domain: z.string().trim().optional(),
  headline: z.string().trim().optional(),
  intro: z.string().trim().optional(),
  ctaLabel: z.string().trim().optional(),
});

/** A coach edits their own landing page; there is no cross-coach editing. */
export async function saveLandingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireCoach();

  const parsed = schema.safeParse({
    enabled: formData.get("enabled") === "on",
    slug: formData.get("slug") ?? undefined,
    domain: formData.get("domain") ?? undefined,
    headline: formData.get("headline") ?? undefined,
    intro: formData.get("intro") ?? undefined,
    ctaLabel: formData.get("ctaLabel") ?? undefined,
  });
  if (!parsed.success) return { ok: false, message: fa.common.error };

  const slug = parsed.data.slug || null;
  if (slug && !SLUG.test(slug)) return { ok: false, message: fa.landing.slugInvalid };
  // Without an address the page cannot be reached, so enabling it would be a silent no-op.
  if (parsed.data.enabled && !slug) return { ok: false, message: fa.landing.needsSlug };

  // Stored in the same normalised form the Host header is reduced to, so the two compare
  // directly at request time.
  const domain = parsed.data.domain ? normalizeHost(parsed.data.domain) : null;
  if (domain) {
    if (!DOMAIN.test(domain)) return { ok: false, message: fa.landing.domainInvalid };
    // Claiming the app's own domain would route the whole app to one coach's landing page.
    if (domain === canonicalHost()) return { ok: false, message: fa.landing.domainReserved };
  }

  const data = {
    landingEnabled: parsed.data.enabled,
    landingSlug: slug,
    landingDomain: domain,
    landingHeadline: parsed.data.headline || null,
    landingIntro: parsed.data.intro || null,
    landingCtaLabel: parsed.data.ctaLabel || null,
  };

  try {
    await prisma.coachProfile.update({ where: { id: user.coachProfileId }, data });
  } catch (error) {
    // Both columns are unique. Checking first and then writing is a race, so let the
    // constraint decide and translate the violation instead.
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      const target = String((error as { meta?: { target?: unknown } }).meta?.target ?? "");
      return {
        ok: false,
        message: target.includes("landingDomain") ? fa.landing.domainTaken : fa.landing.slugTaken,
      };
    }
    throw error;
  }

  revalidatePath("/landing");
  if (slug) revalidatePath(`/c/${slug}`);
  return { ok: true, message: fa.landing.saved };
}
