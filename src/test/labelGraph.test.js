import { describe, it, expect } from "vitest";
import { buildLabelGraph } from "../../server/src/labelGraph.js";

const L = (tagA, tagB, label) => ({ tagA, tagB, label });

describe("buildLabelGraph", () => {
  it("chains 'same' labels: a = b and b = c implies a = c", () => {
    const g = buildLabelGraph([L("a", "b", "same"), L("b", "c", "same")]);
    expect(g.lookup("a", "c")).toEqual({ label: "same", inferred: true, via: ["a", "b", "c"], conflict: false });
    expect(g.lookup("c", "a").via).toEqual(["c", "b", "a"]);
    expect(g.lookup("a", "b")).toEqual({ label: "same", inferred: false, conflict: false });
  });

  it("carries 'different' across a group: a = b and b != c implies a != c", () => {
    const g = buildLabelGraph([L("a", "b", "same"), L("b", "c", "different")]);
    expect(g.lookup("a", "c")).toEqual({ label: "different", inferred: true, via: ["b", "c"], conflict: false });
  });

  it("leaves unrelated pairs and 'unsure' alone", () => {
    const g = buildLabelGraph([L("a", "b", "unsure"), L("c", "d", "same")]);
    expect(g.lookup("a", "b")).toBeNull();
    expect(g.lookup("a", "c")).toBeNull();
  });

  it("flags a 'different' inside a group as a contradiction", () => {
    const g = buildLabelGraph([L("a", "b", "same"), L("b", "c", "same"), L("a", "c", "different"), L("x", "y", "same")]);
    expect(g.conflicts).toEqual([{ tags: ["a", "b", "c"], different: [["a", "c"]] }]);
    expect(g.lookup("a", "b").conflict).toBe(true);
    expect(g.lookup("x", "y").conflict).toBe(false);
  });

  it("expands to every settled pair, skipping contradictions", () => {
    const g = buildLabelGraph([L("a", "b", "same"), L("b", "c", "same"), L("c", "d", "different")]);
    const out = g.expand().map(p => `${[p.tagA, p.tagB].sort().join("")}:${p.label}:${p.inferred}`).sort();
    expect(out).toEqual([
      "ab:same:false", "ac:same:true", "ad:different:true",
      "bc:same:false", "bd:different:true", "cd:different:false",
    ]);
    const bad = buildLabelGraph([L("a", "b", "same"), L("a", "b", "same"), L("p", "q", "same"), L("q", "r", "same"), L("p", "r", "different")]);
    expect(bad.expand().map(p => p.tagA + p.tagB)).toEqual(["ab"]);
  });
});
