import { describe, expect, it } from "vitest";
import {
  addDaysCivil,
  civilDateIn,
  civilDateRange,
  civilWeekday,
  minuteOfDayToLabel,
  overlaps,
  toIranWeekday,
  utcToZoned,
  zonedToUtc,
} from "@/lib/time";

const TEHRAN = "Asia/Tehran";

describe("zonedToUtc", () => {
  it("maps Tehran wall-clock time to the correct UTC instant", () => {
    // Iran is +03:30 with no DST, so 09:00 local is 05:30Z.
    expect(zonedToUtc("2026-09-01", 9 * 60, TEHRAN).toISOString()).toBe(
      "2026-09-01T05:30:00.000Z",
    );
  });

  it("rolls back across midnight when the local offset pushes it there", () => {
    // 02:00 Tehran on the 1st is 22:30Z on the previous day.
    expect(zonedToUtc("2026-09-01", 2 * 60, TEHRAN).toISOString()).toBe(
      "2026-08-31T22:30:00.000Z",
    );
  });

  it("round-trips through utcToZoned", () => {
    const instant = zonedToUtc("2026-12-21", 14 * 60 + 45, TEHRAN);
    const parts = utcToZoned(instant, TEHRAN);
    expect(parts).toMatchObject({
      year: 2026,
      month: 12,
      day: 21,
      minuteOfDay: 14 * 60 + 45,
    });
  });

  it("handles a timezone that does observe DST, on both sides of the transition", () => {
    // Europe/Berlin is +02:00 in August and +01:00 in December.
    expect(zonedToUtc("2026-08-15", 12 * 60, "Europe/Berlin").toISOString()).toBe(
      "2026-08-15T10:00:00.000Z",
    );
    expect(zonedToUtc("2026-12-15", 12 * 60, "Europe/Berlin").toISOString()).toBe(
      "2026-12-15T11:00:00.000Z",
    );
  });
});

describe("weekdays", () => {
  it("maps the JS week onto the Iranian week with Saturday first", () => {
    expect(toIranWeekday(6)).toBe(0); // Saturday
    expect(toIranWeekday(0)).toBe(1); // Sunday
    expect(toIranWeekday(5)).toBe(6); // Friday
  });

  it("reads the weekday off a civil date", () => {
    // 2026-08-29 is a Saturday.
    expect(civilWeekday("2026-08-29")).toBe(0);
    expect(civilWeekday("2026-08-28")).toBe(6); // Friday
  });
});

describe("civil date helpers", () => {
  it("walks an inclusive range across a month boundary", () => {
    expect(civilDateRange("2026-08-30", "2026-09-02")).toEqual([
      "2026-08-30",
      "2026-08-31",
      "2026-09-01",
      "2026-09-02",
    ]);
  });

  it("adds days across a year boundary", () => {
    expect(addDaysCivil("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysCivil("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("attributes a late-evening UTC instant to the next Tehran day", () => {
    // 21:00Z is 00:30 the following day in Tehran.
    expect(civilDateIn(new Date("2026-09-01T21:00:00Z"), TEHRAN)).toBe("2026-09-02");
  });
});

describe("overlaps", () => {
  const at = (iso: string) => new Date(iso);

  it("treats touching intervals as free", () => {
    expect(
      overlaps(
        at("2026-09-01T10:00:00Z"),
        at("2026-09-01T11:00:00Z"),
        at("2026-09-01T11:00:00Z"),
        at("2026-09-01T12:00:00Z"),
      ),
    ).toBe(false);
  });

  it("detects a partial overlap in either direction", () => {
    const a: [Date, Date] = [at("2026-09-01T10:00:00Z"), at("2026-09-01T11:00:00Z")];
    const b: [Date, Date] = [at("2026-09-01T10:30:00Z"), at("2026-09-01T11:30:00Z")];
    expect(overlaps(...a, ...b)).toBe(true);
    expect(overlaps(...b, ...a)).toBe(true);
  });
});

describe("minuteOfDayToLabel", () => {
  it("zero-pads", () => {
    expect(minuteOfDayToLabel(9 * 60 + 5)).toBe("09:05");
    expect(minuteOfDayToLabel(0)).toBe("00:00");
    expect(minuteOfDayToLabel(23 * 60 + 59)).toBe("23:59");
  });
});
