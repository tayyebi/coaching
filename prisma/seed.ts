/**
 * Creates the first owner, and nothing else.
 *
 * Sign-up is invite-only and there is no bootstrap screen, so one account has to be made from
 * outside the app; everyone else is invited from inside it. Idempotent — safe to re-run.
 *
 *   docker compose run --rm migrate npx tsx prisma/seed.ts
 *
 * The owner has no password. They sign in with a link, which the app prints to
 * `docker compose logs web` as well as emailing when EMAIL_SERVER is set.
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const OWNER_EMAIL = (process.env.SEED_OWNER_EMAIL ?? "").trim().toLowerCase();

async function main() {
  if (!OWNER_EMAIL) {
    throw new Error("SEED_OWNER_EMAIL is not set. Put it in .env, or run ./setup.sh.");
  }

  await prisma.practiceSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: "مرکز کوچینگ",
      timezone: "Asia/Tehran",
      bookingLeadHours: 12,
      cancellationWindowHours: 24,
    },
  });

  // Re-running must not overwrite a name or phone the owner has since edited in the app, so
  // `update` only asserts the two things that make the account usable: role and status.
  const owner = await prisma.user.upsert({
    where: { email: OWNER_EMAIL },
    update: { role: "OWNER", status: "ACTIVE" },
    create: { email: OWNER_EMAIL, name: "مدیر مرکز", role: "OWNER", status: "ACTIVE" },
  });

  // An OWNER runs sessions like any coach, and every scheduling query keys off CoachProfile —
  // without this row the owner would sign in to a portal that cannot show them anything.
  await prisma.coachProfile.upsert({
    where: { userId: owner.id },
    update: {},
    create: {
      userId: owner.id,
      title: "مدیر و کوچ ارشد",
      defaultDurationMinutes: 60,
      bufferMinutes: 15,
    },
  });

  console.log(`\n✓ مدیر ساخته شد: ${OWNER_EMAIL}`);
  console.log(`  ایمیل را در /signin وارد کنید؛ لینک ورود در لاگ چاپ می‌شود:`);
  console.log(`  docker compose logs web\n`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
