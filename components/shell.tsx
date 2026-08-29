import Link from "next/link";
import { signOut } from "@/lib/auth";
import { fa } from "@/lib/i18n/fa";
import type { Actor } from "@/lib/authz";

export type NavItem = { href: string; label: string };

export const COACH_NAV: NavItem[] = [
  { href: "/dashboard", label: fa.nav.dashboard },
  { href: "/schedule", label: fa.nav.schedule },
  { href: "/clients", label: fa.nav.clients },
  { href: "/availability", label: fa.nav.availability },
  { href: "/packages", label: fa.nav.packages },
  { href: "/landing", label: fa.nav.landing },
];

export const CLIENT_NAV: NavItem[] = [
  { href: "/portal", label: fa.nav.portal },
  { href: "/portal/book", label: fa.nav.book },
  { href: "/portal/goals", label: fa.nav.goals },
  { href: "/portal/sessions", label: fa.nav.sessions },
  { href: "/portal/billing", label: fa.nav.billing },
];

export function Shell({
  user,
  nav,
  practiceName,
  children,
}: {
  user: Actor;
  nav: NavItem[];
  practiceName: string;
  children: React.ReactNode;
}) {
  async function doSignOut() {
    "use server";
    await signOut({ redirectTo: "/signin" });
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-border bg-surface/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
          <Link href="/" className="font-bold">
            {practiceName}
          </Link>

          <nav className="flex flex-1 flex-wrap items-center gap-1">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-text-muted sm:inline">
              {user.name ?? user.email}
            </span>
            <form action={doSignOut}>
              <button
                type="submit"
                className="rounded-lg px-3 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              >
                {fa.nav.signOut}
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
