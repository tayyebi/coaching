/**
 * Development seed.
 *
 * Idempotent — safe to re-run. Users are created directly rather than through the invite
 * flow so there is something to sign in to immediately; the magic-link provider prints its
 * link to the server console when no SMTP server is configured.
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const OWNER_EMAIL = process.env.SEED_OWNER_EMAIL ?? "owner@coaching.local";
/**
 * Optional. With it the owner can sign in with a password straight away, which matters on a
 * server where SMTP is not configured yet and the magic link would only reach a log file.
 * Without it the owner is magic-link only, exactly as before.
 */
const OWNER_PASSWORD = process.env.SEED_OWNER_PASSWORD ?? "";

/** Saturday(0) through Wednesday(4); the Iranian working week. */
const WORKING_DAYS = [0, 1, 2, 3, 4];

async function upsertPerson(params: {
  email: string;
  name: string;
  phone: string;
  role: "OWNER" | "COACH" | "CLIENT";
  password?: string;
}) {
  const { password, ...person } = params;
  // Re-running the seed with no SEED_OWNER_PASSWORD must not wipe a password set earlier,
  // so the field is only ever written when there is something to write.
  const passwordHash = password ? { passwordHash: await hashPassword(password) } : {};

  const user = await prisma.user.upsert({
    where: { email: person.email },
    update: { name: person.name, phone: person.phone, role: person.role, status: "ACTIVE", ...passwordHash },
    create: { ...person, status: "ACTIVE", ...passwordHash },
  });

  if (params.role === "CLIENT") {
    await prisma.clientProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });
  } else {
    await prisma.coachProfile.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        title: params.role === "OWNER" ? "مدیر و کوچ ارشد" : "کوچ",
        defaultDurationMinutes: 60,
        bufferMinutes: 15,
        defaultMeetingUrl: "https://meet.google.com/xxx-yyyy-zzz",
      },
    });
  }

  return user;
}

async function main() {
  if (OWNER_PASSWORD && OWNER_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SEED_OWNER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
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

  const owner = await upsertPerson({
    email: OWNER_EMAIL,
    name: "مدیر مرکز",
    phone: "09120000000",
    role: "OWNER",
    password: OWNER_PASSWORD || undefined,
  });

  const coaches = await Promise.all([
    upsertPerson({
      email: "sara@coaching.local",
      name: "سارا احمدی",
      phone: "09121111111",
      role: "COACH",
    }),
    upsertPerson({
      email: "reza@coaching.local",
      name: "رضا کریمی",
      phone: "09122222222",
      role: "COACH",
    }),
  ]);

  // One coach gets a landing page, so the feature is visible straight after seeding: reachable
  // at /c/sara on the main domain, and at the root of demo-sara.local if that host is pointed
  // here. The other coach deliberately has none — the feature is opt-in.
  await prisma.coachProfile.update({
    where: { userId: coaches[0]!.id },
    data: {
      landingEnabled: true,
      landingSlug: "sara",
      landingDomain: "demo-sara.local",
      landingHeadline: "همراه شما در مسیر رشد فردی و حرفه‌ای",
      landingIntro:
        "بیش از ده سال تجربه در کوچینگ مدیران و تیم‌های در حال رشد.\n\nدر جلسات، روی اهداف مشخص و گام‌های عملی تمرکز می‌کنیم.",
      landingCtaLabel: "رزرو جلسه آشنایی",
    },
  });

  const clients = await Promise.all([
    upsertPerson({
      email: "client1@coaching.local",
      name: "نیلوفر رضایی",
      phone: "09123333333",
      role: "CLIENT",
    }),
    upsertPerson({
      email: "client2@coaching.local",
      name: "امیر موسوی",
      phone: "09124444444",
      role: "CLIENT",
    }),
    upsertPerson({
      email: "client3@coaching.local",
      name: "مریم حسینی",
      phone: "09125555555",
      role: "CLIENT",
    }),
  ]);

  // Availability: 09:00-13:00 and 15:00-18:00, Saturday to Wednesday, for every coach.
  const coachProfiles = await prisma.coachProfile.findMany({
    where: { userId: { in: [owner.id, ...coaches.map((c) => c.id)] } },
  });

  for (const coach of coachProfiles) {
    await prisma.availabilityRule.deleteMany({ where: { coachId: coach.id } });
    await prisma.availabilityRule.createMany({
      data: WORKING_DAYS.flatMap((weekday) => [
        { coachId: coach.id, weekday, startMinute: 9 * 60, endMinute: 13 * 60 },
        { coachId: coach.id, weekday, startMinute: 15 * 60, endMinute: 18 * 60 },
      ]),
    });
  }

  // Prices in Rial. 25,000,000 Rial = 2,500,000 Toman.
  const packages = [
    {
      name: "جلسه تکی",
      description: "یک جلسه کوچینگ ۶۰ دقیقه‌ای",
      sessionCount: 1,
      priceRial: 6_000_000,
      validityDays: 90,
    },
    {
      name: "بسته ۵ جلسه‌ای",
      description: "پنج جلسه کوچینگ با ۱۰٪ تخفیف",
      sessionCount: 5,
      priceRial: 27_000_000,
      validityDays: 180,
    },
    {
      name: "بسته ۱۰ جلسه‌ای",
      description: "ده جلسه کوچینگ با ۲۰٪ تخفیف",
      sessionCount: 10,
      priceRial: 48_000_000,
      validityDays: 365,
    },
  ];

  for (const pkg of packages) {
    const existing = await prisma.package.findFirst({ where: { name: pkg.name } });
    if (existing) {
      await prisma.package.update({ where: { id: existing.id }, data: pkg });
    } else {
      await prisma.package.create({ data: pkg });
    }
  }

  // Give the first client a paid, active package so the booking flow is usable immediately.
  const fivePack = await prisma.package.findFirstOrThrow({
    where: { name: "بسته ۵ جلسه‌ای" },
  });
  const firstClient = await prisma.clientProfile.findFirstOrThrow({
    where: { userId: clients[0].id },
  });

  const alreadyHasPackage = await prisma.clientPackage.findFirst({
    where: { clientId: firstClient.id, status: "ACTIVE" },
  });

  if (!alreadyHasPackage) {
    const now = new Date();
    const clientPackage = await prisma.clientPackage.create({
      data: {
        clientId: firstClient.id,
        packageId: fivePack.id,
        sessionsTotal: fivePack.sessionCount,
        status: "ACTIVE",
        purchasedAt: now,
        expiresAt: new Date(now.getTime() + fivePack.validityDays * 86_400_000),
      },
    });
    await prisma.invoice.create({
      data: {
        clientId: firstClient.id,
        clientPackageId: clientPackage.id,
        amountRial: fivePack.priceRial,
        status: "PAID",
        description: `خرید بسته «${fivePack.name}»`,
        paidAt: now,
      },
    });
  }

  // A goal with action items, so the client portal is not empty on first load.
  const existingGoal = await prisma.goal.findFirst({ where: { clientId: firstClient.id } });
  if (!existingGoal) {
    const goal = await prisma.goal.create({
      data: {
        clientId: firstClient.id,
        title: "بهبود مهارت ارائه و سخنرانی",
        description: "آماده شدن برای ارائه سالانه تیم در سه ماه آینده.",
        status: "ACTIVE",
        createdById: owner.id,
      },
    });
    await prisma.actionItem.createMany({
      data: [
        {
          clientId: firstClient.id,
          goalId: goal.id,
          title: "تمرین ارائه ۵ دقیقه‌ای مقابل آینه، سه بار در هفته",
          dueAt: new Date(Date.now() + 7 * 86_400_000),
        },
        {
          clientId: firstClient.id,
          goalId: goal.id,
          title: "ضبط ویدیو از یک ارائه کوتاه و بازبینی آن",
          dueAt: new Date(Date.now() + 14 * 86_400_000),
        },
      ],
    });
  }

  console.log(`\n✓ داده اولیه ساخته شد.`);
  console.log(`  مدیر:   ${OWNER_EMAIL}${OWNER_PASSWORD ? " (ورود با گذرواژه فعال است)" : ""}`);
  console.log(`  کوچ‌ها:  sara@coaching.local، reza@coaching.local`);
  console.log(`  مراجعان: client1@coaching.local (دارای بسته فعال)، client2، client3`);
  console.log(`\n  برای ورود، ایمیل را در /signin وارد کنید؛ لینک ورود در همین کنسول چاپ می‌شود.\n`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
