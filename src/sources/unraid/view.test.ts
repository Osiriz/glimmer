import { describe, expect, it } from "vitest";
import type { StatusCard, UnraidHealth } from "./model";
import { PLACEHOLDER } from "../../sourcekit/format";
import { buildStatusView, buildUnraidRoundView, diskColumns } from "./view";
import { digitGroups } from "../../testUtils";
import { arcPath } from "../../sourcekit/roundShapes";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const GB = 1024 ** 3;
const TB = 1024 ** 4;
const NOW = Date.parse("2026-12-05T12:00:00Z");

const card = (overrides: Partial<StatusCard> = {}): StatusCard => ({
  kind: "status",
  stale: false,
  hostname: "tower",
  version: "7.2.0",
  health: "ok",
  parityProgress: null,
  cpu: { percent: 16, threads: 16, tempC: 48 },
  ram: { percent: 58, usedBytes: 37.1 * GB, totalBytes: 64 * GB },
  array: { percent: 71, usedBytes: 28.4 * TB, totalBytes: 40 * TB, disks: 6, avgTempC: 34, temps: [] },
  cache: { percent: 21, usedBytes: 420 * GB, totalBytes: 2 * TB, label: "fast" },
  morePools: [],
  docker: { running: 14, total: 16 },
  vms: { running: 2, total: 3 },
  bootTimeMs: NOW - (18 * DAY + 4 * HOUR + 5 * MIN),
  ...overrides,
});

describe("buildStatusView: full card", () => {
  const view = buildStatusView(card(), NOW);

  it("carries the identity and the badge state code", () => {
    expect(view.stale).toBe(false);
    expect(view.hostname).toBe("tower");
    expect(digitGroups(view.versionText)).toEqual(["7", "2", "0"]);
    expect(view.badge.state).toBe("ok");
  });

  it("fills the CPU card", () => {
    expect(digitGroups(view.cpu.percentText)).toEqual(["16"]);
    expect(view.cpu.percent).toBe(16);
    expect(view.cpu.level).toBe("normal");
    expect(digitGroups(view.cpu.tempText)).toEqual(["48"]);
    expect(digitGroups(view.cpu.threadsText)).toEqual(["16"]);
  });

  it("fills the RAM card", () => {
    expect(digitGroups(view.ram.percentText)).toEqual(["58"]);
    expect(view.ram.percent).toBe(58);
    expect(digitGroups(view.ram.totalText)).toEqual(["64"]);
    expect(digitGroups(view.ram.usedText)).toEqual(["37", "1"]);
  });

  it("fills the storage card", () => {
    expect(view.storage.array.percent).toBe(71);
    expect(view.storage.array.level).toBe("normal");
    expect(digitGroups(view.storage.array.labelText)).toEqual(["6"]);
    expect(digitGroups(view.storage.array.sizeText)).toEqual(["28", "4", "40", "71"]);
    expect(view.storage.cache?.percent).toBe(21);
    expect(view.storage.cache?.labelText).toContain("fast");
    expect(digitGroups(view.storage.cache?.sizeText ?? "")).toEqual(["420", "2", "21"]);
    expect(digitGroups(view.storage.avgTempText)).toEqual(["34"]);
    expect(view.storage.parityText).not.toBe("");
    expect(view.storage.arrayStateText).not.toBe(PLACEHOLDER);
  });

  it("fills the three tiles", () => {
    expect(digitGroups(view.docker.valueText)).toEqual(["14", "16"]);
    expect(digitGroups(view.vms.valueText)).toEqual(["2", "3"]);
    expect(digitGroups(view.uptime.valueText)).toEqual(["18", "4"]);
    expect(view.docker.subText).toBe(view.vms.subText);
  });

  it("is serializable and changes with the uptime only when its text changes", () => {
    const a = JSON.stringify(buildStatusView(card(), NOW));
    expect(JSON.stringify(buildStatusView(card(), NOW + 10_000))).toBe(a);
    expect(JSON.stringify(buildStatusView(card(), NOW + HOUR))).not.toBe(a);
  });
});

describe("buildStatusView: health states", () => {
  const states: UnraidHealth[] = ["ok", "checking", "attention", "stopped"];

  it("keeps the state code and gives every state its own texts", () => {
    const views = states.map((health) => buildStatusView(card({ health, parityProgress: 42 }), NOW));
    expect(views.map((v) => v.badge.state)).toEqual(states);
    expect(new Set(views.map((v) => v.badge.text)).size).toBe(4);
    expect(new Set(views.map((v) => v.storage.parityText)).size).toBe(4);
  });

  it("shows the parity progress only while checking", () => {
    const checking = buildStatusView(card({ health: "checking", parityProgress: 42 }), NOW);
    expect(digitGroups(checking.badge.text)).toEqual(["42"]);
    expect(digitGroups(checking.storage.parityText)).toEqual(["42"]);
    const ok = buildStatusView(card({ health: "ok", parityProgress: null }), NOW);
    expect(digitGroups(ok.badge.text)).toEqual([]);
    expect(digitGroups(ok.storage.parityText)).toEqual([]);
  });

  it("copes with a check whose progress is unknown", () => {
    const view = buildStatusView(card({ health: "checking", parityProgress: null }), NOW);
    expect(view.badge.state).toBe("checking");
    expect(digitGroups(view.badge.text)).toEqual([]);
    expect(digitGroups(view.storage.parityText)).toEqual([]);
    expect(view.badge.text).not.toBe("");
    expect(view.storage.parityText).not.toBe("");
  });

  it("tells a stopped array from a started one in the footer", () => {
    const started = buildStatusView(card({ health: "ok" }), NOW).storage.arrayStateText;
    const stopped = buildStatusView(card({ health: "stopped" }), NOW).storage.arrayStateText;
    expect(started).not.toBe(stopped);
    expect(buildStatusView(card({ health: "attention" }), NOW).storage.arrayStateText).toBe(started);
    // The footer of a stopped array says what the header of the card says.
    const halted = buildStatusView(card({ health: "stopped" }), NOW).storage;
    expect(halted.arrayStateText).toBe(halted.parityText);
  });
});

describe("buildStatusView: levels", () => {
  it("derives the bar level of each bar from its own percent", () => {
    const view = buildStatusView(
      card({
        cpu: { percent: 75, threads: 4, tempC: 40 },
        ram: { percent: 90, usedBytes: 9 * GB, totalBytes: 10 * GB },
        array: { percent: 74, usedBytes: GB, totalBytes: 2 * GB, disks: 1, avgTempC: null, temps: [] },
        cache: { percent: 100, usedBytes: GB, totalBytes: GB, label: "cache" },
      }),
      NOW,
    );
    expect(view.cpu.level).toBe("warn");
    expect(view.ram.level).toBe("critical");
    expect(view.storage.array.level).toBe("normal");
    expect(view.storage.cache?.level).toBe("critical");
  });
});

describe("buildStatusView: further pools and disks", () => {
  it("gives every further pool a block and every disk its temperature, spun down ones a placeholder", () => {
    const { storage } = buildStatusView(
      card({
        array: { percent: 1, usedBytes: GB, totalBytes: 2 * GB, disks: 2, avgTempC: 31, temps: [31, null] },
        morePools: [
          { percent: 95, usedBytes: GB, totalBytes: GB, label: "nvme" },
          { percent: 10, usedBytes: GB, totalBytes: 10 * GB, label: "Cache" },
        ],
      }),
      NOW,
    );
    expect(storage.morePools.map((pool) => pool.level)).toEqual(["critical", "normal"]);
    expect(storage.morePools[0]?.labelText).toContain("nvme");
    expect(digitGroups(storage.diskTemps[0] ?? "")).toEqual(["31"]);
    expect(storage.diskTemps[1]).toBe(PLACEHOLDER);
  });

  it("has neither without them", () => {
    const { storage } = buildStatusView(card({ array: null }), NOW);
    expect(storage.morePools).toEqual([]);
    expect(storage.diskTemps).toEqual([]);
  });
});

describe("buildStatusView: missing sections", () => {
  const empty = buildStatusView(
    card({
      version: null,
      cpu: null,
      ram: null,
      array: null,
      cache: null,
      docker: null,
      vms: null,
      bootTimeMs: null,
    }),
    NOW,
  );

  it("shows placeholders and empty bars", () => {
    expect(empty.versionText).toBe("");
    for (const text of [
      empty.cpu.percentText,
      empty.cpu.tempText,
      empty.cpu.threadsText,
      empty.ram.percentText,
      empty.ram.totalText,
      empty.ram.usedText,
      empty.storage.array.sizeText,
      empty.storage.avgTempText,
      empty.storage.arrayStateText,
      empty.docker.valueText,
      empty.vms.valueText,
      empty.uptime.valueText,
    ]) {
      expect(text).toBe(PLACEHOLDER);
    }
    expect(empty.cpu.percent).toBe(0);
    expect(empty.ram.percent).toBe(0);
    expect(empty.storage.array.percent).toBe(0);
    expect(empty.storage.array.level).toBe("normal");
  });

  it("hides the cache block and keeps neutral sub texts", () => {
    expect(empty.storage.cache).toBeNull();
    expect(empty.docker.subText).not.toBe("");
    expect(empty.docker.subText).not.toBe(buildStatusView(card(), NOW).docker.subText);
    expect(empty.uptime.subText).toBe(empty.docker.subText);
    expect(digitGroups(empty.storage.array.labelText)).toEqual([]);
  });

  it("shows CPU details individually as unknown", () => {
    const view = buildStatusView(card({ cpu: { percent: 5, threads: null, tempC: null } }), NOW);
    expect(digitGroups(view.cpu.percentText)).toEqual(["5"]);
    expect(view.cpu.tempText).toBe(PLACEHOLDER);
    expect(view.cpu.threadsText).toBe(PLACEHOLDER);
  });
});

describe("buildStatusView: names and clamping", () => {
  it("falls back to a default name for an empty hostname", () => {
    const view = buildStatusView(card({ hostname: "  " }), NOW);
    expect(view.hostname).not.toBe("");
    expect(view.hostname.trim()).toBe(view.hostname);
  });

  it("trims the hostname and ignores a blank version", () => {
    expect(buildStatusView(card({ hostname: " nas " }), NOW).hostname).toBe("nas");
    expect(buildStatusView(card({ version: " " }), NOW).versionText).toBe("");
  });

  it("does not repeat the default pool name, and handles a blank one", () => {
    const named = buildStatusView(card(), NOW).storage.cache?.labelText ?? "";
    const withDefault = (label: string): string | undefined =>
      buildStatusView(card({ cache: { percent: 1, usedBytes: GB, totalBytes: 100 * GB, label } }), NOW)
        .storage.cache?.labelText;
    expect(withDefault("Cache")).toBe(withDefault(""));
    expect(withDefault("cache")).not.toBe(named);
    expect(withDefault("cache")).not.toContain("cache");
  });

  it("clamps bar widths", () => {
    const view = buildStatusView(card({ cpu: { percent: 140, threads: 1, tempC: null } }), NOW);
    expect(view.cpu.percent).toBe(100);
    expect(digitGroups(view.cpu.threadsText)).toEqual(["1"]);
  });

  it("carries the stale flag", () => {
    expect(buildStatusView(card({ stale: true }), NOW).stale).toBe(true);
  });
});

/**
 * The text that follows the first number of a display text (the unit word of a counted noun).
 * @param text the display text, for example "6 Disks"
 * @returns the text after the first digit run, trimmed
 */
function afterNumber(text: string): string {
  return (text.split(/\d+/)[1] ?? "").trim();
}

/**
 * The label text of the cache block for a pool name.
 * @param label the pool name on the card
 * @returns the label text the view shows
 */
function cacheLabelText(label: string): string {
  return (
    buildStatusView(card({ cache: { percent: 1, usedBytes: GB, totalBytes: 100 * GB, label } }), NOW).storage
      .cache?.labelText ?? ""
  );
}

/**
 * The version text for a version on the card.
 * @param version the version on the card
 * @returns the text the view shows
 */
function versionTextOf(version: string): string {
  return buildStatusView(card({ version }), NOW).versionText;
}

describe("buildStatusView: every state has a text of its own", () => {
  const states: UnraidHealth[] = ["ok", "checking", "attention", "stopped"];

  it("gives every health state a non-empty badge and parity text, with or without progress", () => {
    for (const health of states) {
      for (const parityProgress of [null, 42]) {
        const view = buildStatusView(card({ health, parityProgress }), NOW);
        expect(view.badge.text).not.toBe("");
        expect(view.storage.parityText).toEqual(expect.any(String));
        expect(view.storage.parityText).not.toBe("");
      }
    }
  });

  it("never prints the word for a missing progress", () => {
    const view = buildStatusView(card({ health: "checking", parityProgress: null }), NOW);
    for (const text of [view.badge.text, view.storage.parityText]) {
      expect(text).not.toMatch(/null|undefined|NaN/);
    }
  });

  it("names the array state in the footer for a started and a stopped array", () => {
    for (const health of states) {
      const text = buildStatusView(card({ health }), NOW).storage.arrayStateText;
      expect(text).not.toBe("");
      expect(text).not.toBe(PLACEHOLDER);
    }
  });
});

describe("buildStatusView: neutral words next to the numbers", () => {
  it("labels the Docker and VM tiles and the uptime tile", () => {
    const view = buildStatusView(card(), NOW);
    expect(view.docker.subText).not.toBe("");
    expect(view.vms.subText).not.toBe("");
    expect(view.uptime.subText).not.toBe("");
    const empty = buildStatusView(card({ docker: null, vms: null, bootTimeMs: null }), NOW);
    expect(empty.docker.subText).not.toBe("");
    expect(view.docker.subText).not.toBe(empty.docker.subText);
    expect(view.vms.subText).not.toBe(empty.vms.subText);
    expect(view.uptime.subText).not.toBe(empty.uptime.subText);
  });

  it("follows each counted number by a unit word, singular and plural", () => {
    for (const count of [1, 2, 16]) {
      const view = buildStatusView(
        card({
          cpu: { percent: 5, threads: count, tempC: null },
          array: { percent: 1, usedBytes: GB, totalBytes: 2 * GB, disks: count, avgTempC: null, temps: [] },
        }),
        NOW,
      );
      expect(digitGroups(view.cpu.threadsText)).toEqual([String(count)]);
      expect(afterNumber(view.cpu.threadsText)).not.toBe("");
      expect(digitGroups(view.storage.array.labelText)).toEqual([String(count)]);
      expect(afterNumber(view.storage.array.labelText)).not.toBe("");
    }
  });

  it("gives the array block a label without a disk count while the array is unknown", () => {
    const view = buildStatusView(card({ array: null }), NOW);
    expect(view.storage.array.labelText).not.toBe("");
    expect(digitGroups(view.storage.array.labelText)).toEqual([]);
  });

  it("gives the default and the named cache pool their own non-empty labels", () => {
    expect(cacheLabelText("cache")).not.toBe("");
    expect(cacheLabelText("")).not.toBe("");
    expect(cacheLabelText("fast")).not.toBe(cacheLabelText("cache"));
  });
});

describe("buildStatusView: texts from the card are trimmed", () => {
  it("treats a padded pool name like the bare one", () => {
    expect(cacheLabelText("  fast ")).toBe(cacheLabelText("fast"));
    expect(cacheLabelText("  cache ")).toBe(cacheLabelText("cache"));
    expect(cacheLabelText("   ")).toBe(cacheLabelText(""));
  });

  it("shows a padded version like the bare one", () => {
    expect(versionTextOf("  7.2.0 ")).toBe(versionTextOf("7.2.0"));
    expect(versionTextOf("7.2.0")).not.toBe("");
  });
});

describe("buildUnraidRoundView", () => {
  it("builds fixed-color rings and usage rows from the status view", () => {
    const view = buildUnraidRoundView(buildStatusView(card(), NOW));
    expect(view.rows.map(({ name, percent, note, top }) => ({ name, percent, note, top }))).toEqual([
      { name: "CPU", percent: 16, note: "48°C", top: 100 },
      { name: "RAM", percent: 58, note: "37.1 GB", top: 178 },
      { name: "Array", percent: 71, note: "34°C", top: 256 },
    ]);
    expect(view.rows.map((row) => row.color)).toEqual(["#ff8c2f", "#38bdf8", "#4ade80"]);
    expect(view.strokes).toHaveLength(6);
    expect(view.strokes[0]?.color).toBe("#ffffff24");
    expect(view.strokes[0]?.d).toContain("A227");
    expect(view.strokes[1]?.d).toContain("A227");
    // The ring is as long as the share: 3.6 degrees per percent.
    expect(view.strokes[1]?.d).toBe(arcPath(227, 0, 57.6));
    expect(view.statusState).toBe("ok");
    expect(digitGroups(view.statusText)).toEqual(["14", "16"]);
  });

  it("keeps empty tracks for zero and omits unavailable readings", () => {
    const view = buildUnraidRoundView(
      buildStatusView(
        card({
          cpu: { percent: 0, threads: null, tempC: null },
          ram: null,
          array: null,
        }),
        NOW,
      ),
    );
    expect(view.rows.map((row) => [row.name, row.percent, row.note])).toEqual([["CPU", 0, ""]]);
    expect(view.strokes).toHaveLength(1);
    expect(view.strokes[0]?.d).toContain("A227");
    expect(view.statusState).toBe("unavailable");
  });

  it("uses used capacity when an array temperature is unavailable", () => {
    const view = buildUnraidRoundView(
      buildStatusView(
        card({
          cpu: null,
          ram: { percent: 0, usedBytes: 0, totalBytes: GB },
          array: { percent: 0, usedBytes: 2 * TB, totalBytes: 3 * TB, disks: 1, avgTempC: null, temps: [] },
        }),
        NOW,
      ),
    );
    expect(view.rows.map(({ name, note }) => [name, note])).toEqual([
      ["RAM", "0 B"],
      ["Array", "2 TB"],
    ]);
    expect(view.strokes).toHaveLength(2);
    expect(view.statusState).toBe("ok");
  });

  it("keeps capacity notes intact when the pair uses two units or lacks a unit", () => {
    const base = buildStatusView(card({ cpu: null, ram: null }), NOW);
    const viewFor = (sizeText: string) =>
      buildUnraidRoundView({
        ...base,
        storage: {
          ...base.storage,
          array: { ...base.storage.array, sizeText },
          avgTempText: PLACEHOLDER,
        },
      });
    expect(viewFor("2 GB / 3 TB (67%)").rows[0]?.note).toBe("2 GB");
    expect(viewFor("2 / 3 TB (67%)").rows[0]?.note).toBe("2 TB");
    expect(viewFor("2 / 3 (67%)").rows[0]?.note).toBe("2");
  });

  it.each([
    ["checking", false, "checking"],
    ["checking", true, "stale"],
    ["attention", false, "attention"],
    ["stopped", false, "stopped"],
    ["ok", true, "stale"],
  ] as const)("uses an explicit state for %s (stale: %s)", (health, stale, expected) => {
    const view = buildUnraidRoundView(buildStatusView(card({ health, stale }), NOW));
    expect(view.statusState).toBe(expected);
    expect(view.statusText).not.toBe("");
  });

  it("shows no Docker ratio when the array is not known to be started or Docker is unavailable", () => {
    const unknownArray = buildUnraidRoundView(buildStatusView(card({ array: null, health: "ok" }), NOW));
    const unavailableDocker = buildUnraidRoundView(buildStatusView(card({ docker: null }), NOW));
    expect(unknownArray.statusState).toBe("unavailable");
    expect(unavailableDocker.statusState).toBe("docker-unavailable");
    expect(unknownArray.statusText).not.toBe("");
    expect(unavailableDocker.statusText).not.toBe("");
  });

  it("names the state of an outdated card only when it is not fine", () => {
    for (const [health, named] of [
      ["ok", false],
      ["attention", true],
    ] as const) {
      const view = buildStatusView(card({ health, stale: true }), NOW);
      expect(buildUnraidRoundView(view).statusText.includes(view.badge.text)).toBe(named);
    }
  });
});

describe("diskColumns", () => {
  it.each([
    // [disks, columns that fit, columns]
    [4, 6, 4], // all in one row
    [6, 6, 6],
    [9, 4, 3], // 3+3+3 instead of 4+4+1
    [7, 4, 4], // 4+3 instead of 3+3+1
    [2, 1, 1],
    [8, 4, 4], // two full rows stay
    [11, 4, 4], // a tie goes to the wider grid
  ])("puts %i disks with room for %i columns into %i", (count, most, columns) => {
    expect(diskColumns(count, most)).toBe(columns);
  });
});
