import { describe, expect, it } from "vitest";
import { BARRIER, barrierField, halftone, WORDMARK, wordmarkField } from "../lib/dots";

describe("halftone", () => {
  it("draws one dot per covered cell, sized by coverage", () => {
    // Left half full, right half empty: 2 of 4 columns get dots, all at the largest size.
    const dots = halftone((x) => (x < 2 ? 1 : 0), 4, 3, 10);
    expect(dots.count).toBe(6);
    expect(dots.layers).toHaveLength(1);
    expect(dots.layers[0]!.d).toBe(9.2);
    expect(dots.layers[0]!.path).toBe("M5 5h0M15 5h0M5 15h0M15 15h0M5 25h0M15 25h0");
  });

  it("skips empty cells and grades partial ones", () => {
    const dots = halftone((x) => (x < 0.5 ? 1 : 0), 2, 1, 10);
    expect(dots.count).toBe(1);
    expect(dots.layers[0]!.d).toBeLessThan(9.2);
  });

  it("keeps the pictures inside their view box and reasonably small", () => {
    for (const [field, size, pitch] of [[barrierField, BARRIER, 8], [wordmarkField, WORDMARK, 6]] as const) {
      const dots = halftone(field, size.cols, size.rows, pitch);
      expect(dots.count).toBeGreaterThan(200);
      const markup = dots.layers.map((l) => l.path).join("");
      expect(markup.length).toBeLessThan(40_000);
      for (const [, x, y] of markup.matchAll(/M([\d.]+) ([\d.]+)/g)) {
        expect(Number(x)).toBeLessThanOrEqual(dots.width);
        expect(Number(y)).toBeLessThanOrEqual(dots.height);
      }
    }
  });
});
