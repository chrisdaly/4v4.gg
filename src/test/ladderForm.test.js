import { describe, it, expect } from "vitest";
import { formTrend, smoothSeries } from "../lib/ladderForm";

const pts = (mmrs) => mmrs.map((mmr, i) => ({ t: i, mmr }));

describe("formTrend", () => {
  it("reads a steady climb as the full rise", () => {
    expect(formTrend(pts([1000, 1010, 1020, 1030, 1040]))).toBe(40);
  });

  it("is not swung by one last game the way last-minus-first is", () => {
    // flat, then a single -30 game: last-minus-first says -30, the fit about -15
    expect(formTrend(pts([1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1470]))).toBeGreaterThan(-20);
  });

  it("uses only the last n games", () => {
    const old = Array.from({ length: 40 }, (_, i) => 1000 + i * 20);
    const flat = Array(30).fill(1800);
    expect(formTrend(pts([...old, ...flat]))).toBe(0);
  });

  it("returns null under five games", () => {
    expect(formTrend(pts([1, 2, 3, 4]))).toBeNull();
  });
});

describe("smoothSeries", () => {
  it("keeps length and flattens a spike", () => {
    const s = smoothSeries([0, 0, 10, 0, 0]);
    expect(s).toHaveLength(5);
    expect(s[2]).toBe(2);
  });
});
