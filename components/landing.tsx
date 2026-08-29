import { canonicalAppUrl, type Landing } from "@/lib/landing";
import { fa } from "@/lib/i18n/fa";

/**
 * A coach's public landing page. Rendered both at /c/<slug> on the main domain and at the
 * root of a coach's own CNAME'd domain, so it must not assume which host it is served from.
 *
 * Every asset and stylesheet reference here is host-relative (Next emits /_next/... and the
 * font is served from /fonts/...), which is what lets the identical markup work on any
 * domain pointed at this server.
 */
export function CoachLanding({ landing }: { landing: Landing }) {
  const name = landing.user.name ?? "";
  const initial = name.trim().charAt(0);
  const app = canonicalAppUrl();

  return (
    <main className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-6 py-16">
      <div className="mb-8 flex items-center gap-4">
        <div
          aria-hidden
          className="flex size-16 shrink-0 items-center justify-center rounded-full bg-accent-soft text-2xl font-semibold text-accent"
        >
          {initial}
        </div>
        <div>
          <h1 className="text-2xl font-semibold">{name}</h1>
          {landing.title ? <p className="text-text-muted">{landing.title}</p> : null}
        </div>
      </div>

      {landing.landingHeadline ? (
        <p className="mb-6 text-xl leading-relaxed font-medium text-balance">
          {landing.landingHeadline}
        </p>
      ) : null}

      {landing.landingIntro ?? landing.bio ? (
        <div className="mb-10 space-y-4 leading-loose text-text-muted">
          {(landing.landingIntro ?? landing.bio ?? "")
            .split(/\n{2,}/)
            .filter(Boolean)
            .map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
        </div>
      ) : null}

      {/*
        The one deliberately absolute URL on this page. Booking needs a session, and Auth.js
        issues its cookies and callbacks against APP_URL only — a sign-in begun on a coach's
        own domain would come back to a cookie that origin cannot read. So the call to action
        crosses to the canonical origin on purpose, while assets stay relative.
      */}
      <a
        href={`${app}/signin`}
        className="inline-flex w-fit items-center rounded-lg bg-accent px-5 py-3 font-medium text-accent-text transition hover:bg-accent-hover"
      >
        {landing.landingCtaLabel?.trim() || fa.landing.defaultCta}
      </a>

      <p className="mt-12 text-sm text-text-muted">{fa.app.name}</p>
    </main>
  );
}
