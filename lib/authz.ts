/**
 * Every authorization decision in the app.
 *
 * Route handlers, Server Actions and pages call these rather than testing roles inline —
 * one place to read, and one place to change when the practice's rules change.
 */

import { redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/lib/auth";

export type Actor = Session["user"];

export async function currentUser(): Promise<Actor | null> {
  const session = await auth();
  return session?.user ?? null;
}

/** Any signed-in user, or a redirect to sign-in. */
export async function requireUser(): Promise<Actor> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}

/**
 * A coach or the practice owner.
 *
 * OWNER is a superset of COACH: the owner runs sessions too, and also has a CoachProfile.
 */
export async function requireCoach(): Promise<Actor & { coachProfileId: string }> {
  const user = await requireUser();
  if (user.role !== "COACH" && user.role !== "OWNER") redirect("/portal");
  if (!user.coachProfileId) redirect("/signin?error=no-profile");
  return user as Actor & { coachProfileId: string };
}

export async function requireOwner(): Promise<Actor> {
  const user = await requireUser();
  if (user.role !== "OWNER") redirect("/dashboard");
  return user;
}

export async function requireClient(): Promise<Actor & { clientProfileId: string }> {
  const user = await requireUser();
  if (!user.clientProfileId) redirect("/dashboard");
  return user as Actor & { clientProfileId: string };
}

export function isCoach(user: Actor): boolean {
  return user.role === "COACH" || user.role === "OWNER";
}

/**
 * Clients are shared across the practice, so any coach may view any client. Kept as a
 * function anyway: if the practice ever moves to assigned caseloads, this is the only
 * place that changes.
 */
export function canViewClient(user: Actor, clientProfileId: string): boolean {
  if (isCoach(user)) return true;
  return user.clientProfileId === clientProfileId;
}

/** Private session notes are for coaches only. Clients must never load one. */
export function canSeePrivateNotes(user: Actor): boolean {
  return isCoach(user);
}

/**
 * The note visibilities a viewer is allowed to read. Pass straight into a Prisma `where`
 * so a client's query cannot return a PRIVATE row in the first place — hiding it in the UI
 * would still ship it in the page payload.
 */
export function visibleNoteFilter(user: Actor): { visibility?: "SHARED" } {
  return canSeePrivateNotes(user) ? {} : { visibility: "SHARED" };
}

export function canManageAvailability(user: Actor, coachProfileId: string): boolean {
  if (user.role === "OWNER") return true;
  return user.role === "COACH" && user.coachProfileId === coachProfileId;
}

export function canManagePackages(user: Actor): boolean {
  return user.role === "OWNER";
}

export function canInvite(user: Actor): boolean {
  return user.role === "OWNER";
}
