import { describe, it, expect } from "vitest";
import { buildAltClusters, freshFromTimeline, summarizeRows } from "../lib/ladderExtras";

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 11);

describe("buildAltClusters", () => {
  it("chains pairs into one cluster and keys it by every member", () => {
    const c = buildAltClusters([
      { tagMain: "FrogZ#11137", tagSmurf: "Ice#13318" },
      { tagMain: "Fish#14989", tagSmurf: "FrogZ#11137" },
      { tagMain: "Other#1", tagSmurf: "Alt#2" },
    ]);
    expect(c.get("ice#13318").sort()).toEqual(["Fish#14989", "FrogZ#11137", "Ice#13318"]);
    expect(c.get("alt#2")).toHaveLength(2);
  });
});

describe("freshFromTimeline", () => {
  it("flags an account whose first game this season is recent", () => {
    expect(freshFromTimeline([{ t: NOW - 5 * DAY }, { t: NOW - DAY }], NOW)).toEqual({ returning: false, since: NOW - 5 * DAY });
  });

  it("flags a return after a long gap", () => {
    const pts = [{ t: NOW - 150 * DAY }, { t: NOW - 4 * DAY }, { t: NOW - DAY }];
    expect(freshFromTimeline(pts, NOW)).toEqual({ returning: true, since: NOW - 4 * DAY });
  });

  it("leaves a regular alone", () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ t: NOW - (60 - i * 2) * DAY }));
    expect(freshFromTimeline(pts, NOW)).toBeNull();
  });
});

describe("summarizeRows", () => {
  it("counts, picks the best and splits races", () => {
    const rows = [
      { player: { mmr: 2000, name: "A" }, playersInfo: [{ battleTag: "A#1" }], r: 1 },
      { player: { mmr: 1000, name: "B" }, playersInfo: [{ battleTag: "B#1" }], r: 1 },
      { player: { mmr: 1500, name: "C" }, playersInfo: [{ battleTag: "C#1" }], r: 2 },
    ];
    const s = summarizeRows(rows, (r) => r.r);
    expect(s.count).toBe(3);
    expect(s.best.name).toBe("A");
    expect(s.avg).toBe(1500);
    expect(s.races[0]).toEqual([1, 2]);
  });
});
