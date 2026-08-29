import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { currentUser, isCoach } from "@/lib/authz";
import { findLandingByDomain } from "@/lib/landing";
import { CoachLanding } from "@/components/landing";

/**
 * The root route does double duty, decided by the request's Host.
 *
 * A host that matches a coach's custom domain serves that coach's landing page. Every other
 * host — the app's own domain, or anything else pointed here — falls through to the normal
 * role redirect. Resolving this here rather than in a proxy keeps the lookup off every
 * request in the app and lets an unrecognised domain behave exactly as before.
 */
export default async function Home() {
  const landing = await findLandingByDomain((await headers()).get("host"));
  if (landing) return <CoachLanding landing={landing} />;

  const user = await currentUser();
  if (!user) redirect("/signin");
  redirect(isCoach(user) ? "/dashboard" : "/portal");
}
