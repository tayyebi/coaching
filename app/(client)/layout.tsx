import { requireClient } from "@/lib/authz";
import { getPracticeSettings } from "@/lib/practice";
import { CLIENT_NAV, Shell } from "@/components/shell";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const user = await requireClient();
  const practice = await getPracticeSettings();

  return (
    <Shell user={user} nav={CLIENT_NAV} practiceName={practice.name}>
      {children}
    </Shell>
  );
}
