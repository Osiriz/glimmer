import { describe, expect, it } from "vitest";
import {
  DARK_KNEE,
  DARK_MODE_DEFAULT,
  DARK_PREVIEW_FILTER,
  DARK_WHITE,
  DayMinuteSchema,
  darkModeFromFields,
  darkenPixels,
  darkenedCopy,
  formatDayMinute,
  greyOf,
  isDarkModeActive,
  minuteOfDay,
  parseDayMinute,
} from "./darkMode";

/**
 * A moment on a fixed day in the local time zone, so the tests do not depend on where they run.
 * @param hours the hour
 * @param minutes the minute
 * @returns the moment
 */
function at(hours: number, minutes = 0): Date {
  return new Date(2026, 5, 15, hours, minutes, 30);
}

describe("DayMinuteSchema", () => {
  it("takes whole minutes of a day only", () => {
    expect(DayMinuteSchema.safeParse(0).success).toBe(true);
    expect(DayMinuteSchema.safeParse(1439).success).toBe(true);
    expect(DayMinuteSchema.safeParse(1440).success).toBe(false);
    expect(DayMinuteSchema.safeParse(-1).success).toBe(false);
    expect(DayMinuteSchema.safeParse(12.5).success).toBe(false);
    expect(DayMinuteSchema.safeParse("12").success).toBe(false);
  });
});

describe("minuteOfDay", () => {
  it("counts hours and minutes of the local time", () => {
    expect(minuteOfDay(at(0, 0))).toBe(0);
    expect(minuteOfDay(at(7, 5))).toBe(425);
    expect(minuteOfDay(at(23, 59))).toBe(1439);
  });
});

describe("isDarkModeActive", () => {
  it("is never active while switched off", () => {
    expect(isDarkModeActive({ enabled: false, from: 0, to: 0 }, at(12))).toBe(false);
    expect(isDarkModeActive({ ...DARK_MODE_DEFAULT, from: 600, to: 700 }, at(10, 30))).toBe(false);
  });

  it("is active all day from 00:00 to 00:00", () => {
    const all = { enabled: true, from: 0, to: 0 };
    for (const hour of [0, 3, 12, 23]) expect(isDarkModeActive(all, at(hour))).toBe(true);
    expect(isDarkModeActive(all, at(23, 59))).toBe(true);
  });

  it("is never active for another period that starts and ends at the same time", () => {
    const empty = { enabled: true, from: 480, to: 480 };
    for (const hour of [0, 7, 8, 9, 23]) expect(isDarkModeActive(empty, at(hour))).toBe(false);
  });

  it("is active from the start up to, not including, the end of a period on one day", () => {
    const day = { enabled: true, from: 9 * 60, to: 17 * 60 };
    expect(isDarkModeActive(day, at(8, 59))).toBe(false);
    expect(isDarkModeActive(day, at(9, 0))).toBe(true);
    expect(isDarkModeActive(day, at(16, 59))).toBe(true);
    expect(isDarkModeActive(day, at(17, 0))).toBe(false);
  });

  it("runs through midnight when the end is before the start", () => {
    const night = { enabled: true, from: 22 * 60, to: 6 * 60 };
    expect(isDarkModeActive(night, at(21, 59))).toBe(false);
    expect(isDarkModeActive(night, at(22, 0))).toBe(true);
    expect(isDarkModeActive(night, at(23, 59))).toBe(true);
    expect(isDarkModeActive(night, at(0, 0))).toBe(true);
    expect(isDarkModeActive(night, at(5, 59))).toBe(true);
    expect(isDarkModeActive(night, at(6, 0))).toBe(false);
    expect(isDarkModeActive(night, at(12))).toBe(false);
  });

  it("treats a period that ends at 00:00 as running up to midnight", () => {
    const evening = { enabled: true, from: 20 * 60, to: 0 };
    expect(isDarkModeActive(evening, at(19, 59))).toBe(false);
    expect(isDarkModeActive(evening, at(20, 0))).toBe(true);
    expect(isDarkModeActive(evening, at(23, 59))).toBe(true);
    expect(isDarkModeActive(evening, at(0, 0))).toBe(false);
  });
});

describe("formatDayMinute / parseDayMinute", () => {
  it("writes the time of a time field", () => {
    expect(formatDayMinute(0)).toBe("00:00");
    expect(formatDayMinute(425)).toBe("07:05");
    expect(formatDayMinute(1439)).toBe("23:59");
  });

  it("keeps out-of-range values inside the day", () => {
    expect(formatDayMinute(-5)).toBe("00:00");
    expect(formatDayMinute(5000)).toBe("23:59");
    expect(formatDayMinute(61.9)).toBe("01:01");
  });

  it("reads what a time field holds", () => {
    expect(parseDayMinute("00:00", 7)).toBe(0);
    expect(parseDayMinute("07:05", 7)).toBe(425);
    expect(parseDayMinute(" 23:59 ", 7)).toBe(1439);
    expect(parseDayMinute("7:05", 7)).toBe(425);
  });

  it("takes the fallback for text that is no time", () => {
    for (const text of ["", "24:00", "12:60", "12", "ab:cd", "12:5", "12:00:00", "-1:00"]) {
      expect(parseDayMinute(text, 99)).toBe(99);
    }
  });

  it("reads back what it wrote, for every minute of the day", () => {
    for (let minute = 0; minute < 1440; minute++)
      expect(parseDayMinute(formatDayMinute(minute), -1)).toBe(minute);
  });
});

describe("darkModeFromFields", () => {
  it("takes the switch and the two times of the fields", () => {
    expect(darkModeFromFields(true, "22:00", "06:30", DARK_MODE_DEFAULT)).toEqual({
      enabled: true,
      from: 1320,
      to: 390,
    });
  });

  it("keeps the earlier time of a field that holds no valid time", () => {
    const before = { enabled: true, from: 600, to: 700 };
    expect(darkModeFromFields(false, "", "25:00", before)).toEqual({ enabled: false, from: 600, to: 700 });
  });
});

describe("greyOf", () => {
  it("keeps greys and weighs green the most", () => {
    for (const grey of [0, 1, 100, 200, 255]) expect(greyOf(grey, grey, grey)).toBe(grey);
    expect(greyOf(255, 0, 0)).toBeLessThan(greyOf(0, 255, 0));
    expect(greyOf(0, 0, 255)).toBeLessThan(greyOf(255, 0, 0));
    expect(greyOf(255, 255, 255)).toBe(255);
    expect(greyOf(0, 0, 0)).toBe(0);
  });
});

/**
 * The grey a single pixel becomes.
 * @param r red
 * @param g green
 * @param b blue
 * @returns the darkened RGBA of the pixel
 */
function darkened(r: number, g: number, b: number): number[] {
  return [...darkenPixels(new Uint8ClampedArray([r, g, b, 255]))];
}

describe("darkenPixels", () => {
  it("removes the colour: red, green and blue become equal", () => {
    for (const [r, g, b] of [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [200, 120, 30],
      [12, 34, 56],
    ] as const) {
      const [dr, dg, db, alpha] = darkened(r, g, b);
      expect(dr).toBe(dg);
      expect(dg).toBe(db);
      expect(alpha).toBe(255);
    }
  });

  it("leaves black and the darker greys as they are", () => {
    for (const grey of [0, 1, 50, DARK_KNEE])
      expect(darkened(grey, grey, grey)).toEqual([grey, grey, grey, 255]);
  });

  it("dims white to the white level and the bright greys in between", () => {
    expect(darkened(255, 255, 255)).toEqual([DARK_WHITE, DARK_WHITE, DARK_WHITE, 255]);
    const [bright] = darkened(200, 200, 200);
    expect(bright).toBeGreaterThan(DARK_KNEE);
    expect(bright).toBeLessThan(200);
  });

  it("never makes a brighter grey darker than a darker one, and never brightens", () => {
    let last = -1;
    for (let grey = 0; grey < 256; grey++) {
      const [value] = darkened(grey, grey, grey);
      expect(value).toBeGreaterThanOrEqual(last);
      expect(value).toBeLessThanOrEqual(grey);
      last = value!;
    }
  });

  it("keeps the alpha channel and works in place on the given bytes", () => {
    const data = new Uint8ClampedArray([255, 0, 0, 77, 0, 0, 255, 255]);
    const result = darkenPixels(data);
    expect(result).toBe(data);
    expect(data[3]).toBe(77);
    expect(data[7]).toBe(255);
  });

  it("also takes plain bytes and ignores a trailing partial pixel", () => {
    const data = new Uint8Array([255, 255, 255, 255, 9, 9]);
    darkenPixels(data);
    expect([...data]).toEqual([DARK_WHITE, DARK_WHITE, DARK_WHITE, 255, 9, 9]);
  });

  it("copes with an empty picture", () => {
    expect(darkenPixels(new Uint8ClampedArray(0)).length).toBe(0);
  });
});

describe("darkenedCopy", () => {
  it("returns a new darkened picture and leaves the original alone", () => {
    const original = { data: new Uint8Array([255, 0, 0, 255, 255, 255, 255, 255]), width: 2, height: 1 };
    const copy = darkenedCopy(original);
    expect(copy).not.toBe(original);
    expect(copy.data).not.toBe(original.data);
    expect(copy.width).toBe(2);
    expect(copy.height).toBe(1);
    expect([...original.data]).toEqual([255, 0, 0, 255, 255, 255, 255, 255]);
    expect(copy.data.slice(4)).toEqual(Uint8ClampedArray.of(DARK_WHITE, DARK_WHITE, DARK_WHITE, 255));
    expect(copy.data[0]).toBe(copy.data[1]);
  });
});

describe("DARK_PREVIEW_FILTER", () => {
  it("is a grey filter dimmed like the white level", () => {
    expect(DARK_PREVIEW_FILTER).toBe("grayscale(1) brightness(0.78)");
  });
});
