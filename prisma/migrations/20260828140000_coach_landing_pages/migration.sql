-- Optional public landing page per coach.
--
-- landingSlug addresses the page on the main domain (/c/<slug>); landingDomain is a domain
-- CNAME'd to this server, matched against the request Host. Both are unique so two coaches
-- cannot claim the same address, and both are nullable because the feature is opt-in.


-- AlterTable
ALTER TABLE "CoachProfile" ADD COLUMN     "landingCtaLabel" TEXT,
ADD COLUMN     "landingDomain" TEXT,
ADD COLUMN     "landingEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "landingHeadline" TEXT,
ADD COLUMN     "landingIntro" TEXT,
ADD COLUMN     "landingSlug" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CoachProfile_landingSlug_key" ON "CoachProfile"("landingSlug");

-- CreateIndex
CREATE UNIQUE INDEX "CoachProfile_landingDomain_key" ON "CoachProfile"("landingDomain");

