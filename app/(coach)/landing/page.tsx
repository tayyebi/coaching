import { prisma } from "@/lib/db";
import { requireCoach } from "@/lib/authz";
import { saveLandingAction } from "@/lib/actions/landing";
import { canonicalAppUrl } from "@/lib/landing";
import { fa } from "@/lib/i18n/fa";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, PageHeader, Textarea } from "@/components/ui";

/** Each coach edits only their own landing page. */
export default async function LandingSettingsPage() {
  const user = await requireCoach();
  const profile = await prisma.coachProfile.findUniqueOrThrow({
    where: { id: user.coachProfileId },
    select: {
      landingEnabled: true,
      landingSlug: true,
      landingDomain: true,
      landingHeadline: true,
      landingIntro: true,
      landingCtaLabel: true,
    },
  });

  return (
    <>
      <PageHeader title={fa.landing.title} subtitle={fa.landing.subtitle} />

      <Card>
        <ActionForm action={saveLandingAction} className="grid gap-5">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={profile.landingEnabled}
              className="size-4"
            />
            <span className="font-medium">{fa.landing.enabled}</span>
          </label>

          <Field label={fa.landing.slug} hint={fa.landing.slugHint}>
            <Input name="slug" defaultValue={profile.landingSlug ?? ""} dir="ltr" placeholder="sara" />
          </Field>

          <Field label={fa.landing.domain} hint={fa.landing.domainHint}>
            <Input
              name="domain"
              defaultValue={profile.landingDomain ?? ""}
              dir="ltr"
              placeholder="sara-coaching.ir"
            />
          </Field>

          <Field label={fa.landing.headline}>
            <Input name="headline" defaultValue={profile.landingHeadline ?? ""} />
          </Field>

          <Field label={fa.landing.intro}>
            <Textarea name="intro" rows={6} defaultValue={profile.landingIntro ?? ""} />
          </Field>

          <Field label={fa.landing.ctaLabel}>
            <Input
              name="ctaLabel"
              defaultValue={profile.landingCtaLabel ?? ""}
              placeholder={fa.landing.defaultCta}
            />
          </Field>

          <div className="flex items-center gap-4">
            <SubmitButton>{fa.common.save}</SubmitButton>
            {profile.landingEnabled && profile.landingSlug ? (
              <a
                href={`${canonicalAppUrl()}/c/${profile.landingSlug}`}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-accent underline"
              >
                {fa.landing.preview}
              </a>
            ) : null}
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
