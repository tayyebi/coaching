import { requireCoach } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { COACH_NAV, Shell } from "@/components/shell";

/**
 * The coach-side guard. Every page in this group is behind `requireCoach`, so individual
 * pages never repeat the role check — they only check resource-level permissions.
 */
export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const user = await requireCoach();
  const practice = await getPracticeSettings();

  return (
    <Shell user={user} nav={COACH_NAV} practiceName={practice.name}>
      {children}
    </Shell>
  );
}
