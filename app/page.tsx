import { redirect } from "next/navigation";
import { currentUser, isCoach } from "@/lib/authz";

/** The only job of the root route is to send each role to its own home. */
export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  redirect(isCoach(user) ? "/dashboard" : "/portal");
}
