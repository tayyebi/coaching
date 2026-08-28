import { describe, expect, it } from "vitest";
import {
  civilWeekdayName,
  formatCivilJalali,
  formatJalaliDate,
  formatJalaliDateTime,
  formatLocalTime,
} from "@/lib/jalali";

const TEHRAN = "Asia/Tehran";

describe("jalali formatting", () => {
  it("converts a Gregorian instant to the right Jalali date", () => {
    // 2026-09-05 is 14 Shahrivar 1405.
    expect(formatJalaliDate(new Date("2026-09-05T05:30:00Z"), TEHRAN)).toBe("۱۴۰۵/۰۶/۱۴");
  });

  it("uses Persian digits throughout", () => {
    const formatted = formatJalaliDateTime(new Date("2026-09-05T05:30:00Z"), TEHRAN);
    expect(formatted).toContain("شنبه");
    expect(formatted).toContain("۰۹:۰۰");
    expect(formatted).not.toMatch(/[0-9]/); // no Latin digits leak through
  });

  it("attributes a late-evening UTC instant to the correct Tehran day", () => {
    // 21:00Z on the 5th is 00:30 on the 6th in Tehran, so the Jalali day must advance.
    expect(formatJalaliDate(new Date("2026-09-05T21:00:00Z"), TEHRAN)).toBe("۱۴۰۵/۰۶/۱۵");
  });

  it("renders the local wall-clock time, not UTC", () => {
    expect(formatLocalTime(new Date("2026-09-05T05:30:00Z"), TEHRAN)).toBe("۰۹:۰۰");
  });

  it("crosses a Jalali month boundary correctly", () => {
    // 22 Sep 2026 is the last day of Shahrivar; 23 Sep is 1 Mehr.
    expect(formatCivilJalali("2026-09-22", "yyyy/MM/dd")).toBe("۱۴۰۵/۰۶/۳۱");
    expect(formatCivilJalali("2026-09-23", "yyyy/MM/dd")).toBe("۱۴۰۵/۰۷/۰۱");
  });

  it("crosses Nowruz into the next Jalali year", () => {
    // 20 March 2027 is the last day of 1405; 21 March is 1 Farvardin 1406.
    expect(formatCivilJalali("2027-03-20", "yyyy/MM/dd")).toBe("۱۴۰۵/۱۲/۲۹");
    expect(formatCivilJalali("2027-03-21", "yyyy/MM/dd")).toBe("۱۴۰۶/۰۱/۰۱");
  });

  it("names weekdays in the Iranian week", () => {
    expect(civilWeekdayName("2026-09-05")).toBe("شنبه");
    expect(civilWeekdayName("2026-09-11")).toBe("جمعه");
  });
});
