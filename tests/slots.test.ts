import { describe, expect, it } from "vitest";
import { getAvailableSlots, groupSlotsByDate, type SlotQuery } from "@/lib/scheduling/slots";
import { civilDateIn, utcToZoned } from "@/lib/time";

const TEHRAN = "Asia/Tehran";

/** Saturday 09:00-13:00 by default; `now` sits well before the range so lead time never bites. */
function query(overrides: Partial<SlotQuery> = {}): SlotQuery {
  return {
    timezone: TEHRAN,
    from: "2026-09-05", // Saturday
    to: "2026-09-05",
    durationMinutes: 60,
    bufferMinutes: 0,
    leadHours: 0,
    now: new Date("2026-09-01T00:00:00Z"),
    rules: [{ weekday: 0, startMinute: 9 * 60, endMinute: 13 * 60 }],
    overrides: [],
    busy: [],
    ...overrides,
  };
}

/** Local "HH:MM" labels, which are far easier to assert on than UTC instants. */
function localTimes(query: SlotQuery): string[] {
  return getAvailableSlots(query).map((slot) => {
    const { minuteOfDay } = utcToZoned(slot.startsAt, query.timezone);
    return `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(
      minuteOfDay % 60,
    ).padStart(2, "0")}`;
  });
}

describe("weekly rules", () => {
  it("slices a window into back-to-back slots", () => {
    expect(localTimes(query())).toEqual(["09:00", "10:00", "11:00", "12:00"]);
  });

  it("never emits a slot that would run past the end of the window", () => {
    // 09:00-12:30 at 60 minutes leaves no room for a 12:00 start plus a full hour.
    const times = localTimes(
      query({ rules: [{ weekday: 0, startMinute: 9 * 60, endMinute: 12 * 60 + 30 }] }),
    );
    expect(times).toEqual(["09:00", "10:00", "11:00"]);
  });

  it("ignores rules for other weekdays", () => {
    expect(localTimes(query({ rules: [{ weekday: 3, startMinute: 540, endMinute: 780 }] })))
      .toEqual([]);
  });

  it("emits slots in UTC that correspond to the local wall clock", () => {
    const [first] = getAvailableSlots(query());
    expect(first.startsAt.toISOString()).toBe("2026-09-05T05:30:00.000Z");
    expect(first.endsAt.toISOString()).toBe("2026-09-05T06:30:00.000Z");
  });

  it("handles multiple windows on the same day", () => {
    expect(
      localTimes(
        query({
          rules: [
            { weekday: 0, startMinute: 9 * 60, endMinute: 11 * 60 },
            { weekday: 0, startMinute: 16 * 60, endMinute: 18 * 60 },
          ],
        }),
      ),
    ).toEqual(["09:00", "10:00", "16:00", "17:00"]);
  });
});

describe("buffers", () => {
  it("advances by duration plus buffer", () => {
    expect(localTimes(query({ bufferMinutes: 15 }))).toEqual(["09:00", "10:15", "11:30"]);
  });

  it("rejects a slot that a booked session's buffer runs into", () => {
    // 09:00-10:00 is booked with a 15-minute buffer, so 10:00 is not free but 10:15 is.
    const times = localTimes(
      query({
        bufferMinutes: 15,
        rules: [{ weekday: 0, startMinute: 9 * 60, endMinute: 14 * 60 }],
        busy: [
          {
            startsAt: new Date("2026-09-05T05:30:00Z"), // 09:00 local
            endsAt: new Date("2026-09-05T06:30:00Z"), // 10:00 local
          },
        ],
      }),
    );
    expect(times).not.toContain("09:00");
    expect(times).not.toContain("10:00");
    expect(times).toContain("10:15");
  });
});

describe("busy intervals", () => {
  it("removes exactly the overlapping slot and leaves the rest", () => {
    const times = localTimes(
      query({
        busy: [
          {
            startsAt: new Date("2026-09-05T06:30:00Z"), // 10:00 local
            endsAt: new Date("2026-09-05T07:30:00Z"), // 11:00 local
          },
        ],
      }),
    );
    expect(times).toEqual(["09:00", "11:00", "12:00"]);
  });

  it("removes a slot a session only partially covers", () => {
    const times = localTimes(
      query({
        busy: [
          {
            startsAt: new Date("2026-09-05T07:00:00Z"), // 10:30 local
            endsAt: new Date("2026-09-05T07:30:00Z"), // 11:00 local
          },
        ],
      }),
    );
    expect(times).toEqual(["09:00", "11:00", "12:00"]);
  });
});

describe("overrides", () => {
  it("yields nothing for a blocked day", () => {
    expect(
      localTimes(
        query({
          overrides: [
            { date: "2026-09-05", isBlocked: true, startMinute: null, endMinute: null },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it("opens a day that has no weekly rule at all", () => {
    expect(
      localTimes(
        query({
          from: "2026-09-11", // Friday, no rule
          to: "2026-09-11",
          overrides: [
            {
              date: "2026-09-11",
              isBlocked: false,
              startMinute: 10 * 60,
              endMinute: 12 * 60,
            },
          ],
        }),
      ),
    ).toEqual(["10:00", "11:00"]);
  });

  it("replaces the day's rules rather than adding to them", () => {
    // The Saturday rule is 09:00-13:00; an override of 15:00-17:00 must not yield both.
    expect(
      localTimes(
        query({
          overrides: [
            {
              date: "2026-09-05",
              isBlocked: false,
              startMinute: 15 * 60,
              endMinute: 17 * 60,
            },
          ],
        }),
      ),
    ).toEqual(["15:00", "16:00"]);
  });
});

describe("lead time", () => {
  it("drops slots inside the lead window but keeps later ones", () => {
    // now = 09:00 local on the booking day itself, 12 hours' notice required.
    const times = localTimes(
      query({
        now: new Date("2026-09-05T05:30:00Z"),
        leadHours: 12,
        rules: [{ weekday: 0, startMinute: 9 * 60, endMinute: 23 * 60 }],
      }),
    );
    expect(times).toEqual(["21:00", "22:00"]);
  });

  it("drops the whole day when nothing clears the lead window", () => {
    expect(localTimes(query({ now: new Date("2026-09-05T00:00:00Z"), leadHours: 48 })))
      .toEqual([]);
  });
});

describe("range boundaries", () => {
  it("does not leak slots from the day before or after the requested range", () => {
    const slots = getAvailableSlots(
      query({
        from: "2026-09-05",
        to: "2026-09-05",
        rules: [
          { weekday: 6, startMinute: 9 * 60, endMinute: 13 * 60 }, // Friday, the 4th and 11th
          { weekday: 0, startMinute: 9 * 60, endMinute: 13 * 60 }, // Saturday, the 5th
        ],
      }),
    );
    const dates = new Set(slots.map((s) => civilDateIn(s.startsAt, TEHRAN)));
    expect([...dates]).toEqual(["2026-09-05"]);
  });

  it("keeps a late-evening slot whose UTC instant falls on the next calendar day", () => {
    // 23:00 Tehran on the 5th is 19:30Z on the 5th; a naive UTC clip would still hold it,
    // but the local-day grouping must report it as the 5th.
    const slots = getAvailableSlots(
      query({ rules: [{ weekday: 0, startMinute: 23 * 60, endMinute: 24 * 60 }] }),
    );
    expect(slots).toHaveLength(1);
    expect(civilDateIn(slots[0].startsAt, TEHRAN)).toBe("2026-09-05");
  });

  it("spans a multi-day range in chronological order", () => {
    const slots = getAvailableSlots(
      query({
        from: "2026-09-05",
        to: "2026-09-12",
        rules: [{ weekday: 0, startMinute: 9 * 60, endMinute: 11 * 60 }],
      }),
    );
    const dates = [...new Set(slots.map((s) => civilDateIn(s.startsAt, TEHRAN)))];
    expect(dates).toEqual(["2026-09-05", "2026-09-12"]);
    const times = slots.map((s) => s.startsAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});

describe("degenerate input", () => {
  it("returns nothing for a non-positive duration", () => {
    expect(getAvailableSlots(query({ durationMinutes: 0 }))).toEqual([]);
  });

  it("returns nothing when the coach has no rules", () => {
    expect(getAvailableSlots(query({ rules: [] }))).toEqual([]);
  });
});

describe("groupSlotsByDate", () => {
  it("buckets by practice-local day", () => {
    const slots = getAvailableSlots(
      query({ from: "2026-09-05", to: "2026-09-12", rules: [
        { weekday: 0, startMinute: 9 * 60, endMinute: 11 * 60 },
      ] }),
    );
    const grouped = groupSlotsByDate(slots, TEHRAN);
    expect([...grouped.keys()]).toEqual(["2026-09-05", "2026-09-12"]);
    expect(grouped.get("2026-09-05")).toHaveLength(2);
  });
});
