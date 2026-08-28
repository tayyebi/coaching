import { prisma } from "@/lib/db";

export type PracticeConfig = {
  name: string;
  timezone: string;
  bookingLeadHours: number;
  cancellationWindowHours: number;
};

const FALLBACK: PracticeConfig = {
  name: "مرکز کوچینگ",
  timezone: "Asia/Tehran",
  bookingLeadHours: 12,
  cancellationWindowHours: 24,
};

/**
 * The practice's single settings row, creating it on first read.
 *
 * Every availability rule is interpreted in `timezone`, so this is effectively required
 * reading for anything that touches scheduling.
 */
export async function getPracticeSettings(): Promise<PracticeConfig> {
  const settings = await prisma.practiceSettings.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, ...FALLBACK },
    select: {
      name: true,
      timezone: true,
      bookingLeadHours: true,
      cancellationWindowHours: true,
    },
  });
  return settings;
}
