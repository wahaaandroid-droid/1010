import { describe, expect, it } from "vitest";
import { N, SHAPES, SHAPE_BY_ID, applyMove, canPlace, fitsAnywhere, newState, solvable, idx } from "./game";

describe("shapes", () => {
  it("has the 19 classic pieces", () => expect(SHAPES.length).toBe(19));
});

describe("moves", () => {
  it("clears a completed row and scores it", () => {
    const s = newState(() => 0.5);
    for (let c = 0; c < N - 1; c++) s.grid[idx(0, c)] = 1;
    s.hand = ["dot", "dot", "dot"];
    const m = applyMove(s, 0, 0, N - 1);
    expect(m.rows).toEqual([0]);
    expect(s.grid.every((v) => v === 0)).toBe(true);
    expect(m.perfect).toBe(true);
    expect(s.score).toBe(1 + 10 + 300);
    expect(s.hand[0]).toBeNull();
  });
  it("clears row and column together", () => {
    const s = newState(() => 0.5);
    for (let i = 1; i < N; i++) { s.grid[idx(0, i)] = 1; s.grid[idx(i, 0)] = 1; }
    s.hand = ["dot", "sq2", "sq2"];
    const m = applyMove(s, 0, 0, 0);
    expect(m.rows).toEqual([0]);
    expect(m.cols).toEqual([0]);
    expect(m.cleared.length).toBe(19);
    expect(m.lineScore).toBe(30);
  });
  it("deals a new hand when emptied", () => {
    const s = newState(() => 0.3);
    s.hand = ["dot", null, null];
    const m = applyMove(s, 0, 5, 5, () => 0.3);
    expect(m.dealt).toBe(true);
    expect(s.hand.every((h) => h !== null)).toBe(true);
  });
  it("detects game over", () => {
    const s = newState(() => 0.5);
    for (let i = 0; i < 100; i++) s.grid[i] = (Math.floor(i / 10) + i) % 2 ? 0 : 1; // checkerboard: only isolated holes
    s.hand = ["dot", "h2", "h2"];
    applyMove(s, 0, 0, 0);
    expect(s.over).toBe(true);
  });
});

describe("generator", () => {
  it("always deals at least one placeable piece", () => {
    for (let i = 0; i < 50; i++) {
      const s = newState();
      for (let k = 0; k < 20 && !s.over; k++) {
        const slot = s.hand.findIndex((h) => h);
        const sh = SHAPE_BY_ID.get(s.hand[slot]!)!;
        let done = false;
        for (let r = 0; r < N && !done; r++) for (let c = 0; c < N && !done; c++)
          if (canPlace(s.grid, sh, r, c)) { applyMove(s, slot, r, c); done = true; }
      }
      if (!s.over) expect(s.hand.some((h) => h && fitsAnywhere(s.grid, SHAPE_BY_ID.get(h)!))).toBe(true);
    }
  });
  it("solvable on empty board", () => expect(solvable(Array(100).fill(0), [SHAPE_BY_ID.get("sq3")!, SHAPE_BY_ID.get("h5")!, SHAPE_BY_ID.get("L0")!])).toBe(true));
});
