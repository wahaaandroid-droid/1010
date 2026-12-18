// Pure game logic: no DOM, fully testable.
export const N = 10;
export type Cell = readonly [number, number];

export interface Shape {
  id: string;
  cells: Cell[];
  w: number;
  h: number;
  color: number; // 1..7
  weight: number;
  size: number;
}

function parse(id: string, rows: string[], color: number, weight: number): Shape {
  const cells: Cell[] = [];
  rows.forEach((row, r) => [...row].forEach((ch, c) => ch === "#" && cells.push([r, c])));
  return { id, cells, h: rows.length, w: rows[0].length, color, weight, size: cells.length };
}

export const SHAPES: Shape[] = (() => {
  const s: Shape[] = [];
  s.push(parse("dot", ["#"], 3, 0.55));
  for (let n = 2; n <= 5; n++) {
    s.push(parse(`h${n}`, ["#".repeat(n)], n + 1, n === 5 ? 0.8 : 1));
    s.push(parse(`v${n}`, Array(n).fill("#"), n + 1, n === 5 ? 0.8 : 1));
  }
  s.push(parse("sq2", ["##", "##"], 1, 1));
  s.push(parse("sq3", ["###", "###", "###"], 2, 0.6));
  const small = [["##", "#."], ["##", ".#"], ["#.", "##"], [".#", "##"]];
  small.forEach((p, i) => s.push(parse(`l${i}`, p, 7, 1)));
  const big = [
    ["###", "#..", "#.."],
    ["###", "..#", "..#"],
    ["#..", "#..", "###"],
    ["..#", "..#", "###"],
  ];
  big.forEach((p, i) => s.push(parse(`L${i}`, p, 6, 0.8)));
  return s;
})();

export const SHAPE_BY_ID = new Map(SHAPES.map((s) => [s.id, s]));

export interface State {
  grid: number[]; // N*N, 0 = empty, else color id
  hand: (string | null)[]; // shape ids
  score: number;
  combo: number;
  miss: number; // non-clearing moves since last clear
  moves: number;
  undos: number;
  over: boolean;
}

export const idx = (r: number, c: number) => r * N + c;

export function newState(rng: () => number = Math.random): State {
  const s: State = { grid: Array(N * N).fill(0), hand: [], score: 0, combo: 0, miss: 0, moves: 0, undos: 3, over: false };
  s.hand = dealHand(s.grid, 0, rng);
  return s;
}

export function canPlace(grid: ArrayLike<number>, sh: Shape, r: number, c: number): boolean {
  if (r < 0 || c < 0 || r + sh.h > N || c + sh.w > N) return false;
  for (const [dr, dc] of sh.cells) if (grid[idx(r + dr, c + dc)]) return false;
  return true;
}

export function fitsAnywhere(grid: ArrayLike<number>, sh: Shape): boolean {
  for (let r = 0; r <= N - sh.h; r++) for (let c = 0; c <= N - sh.w; c++) if (canPlace(grid, sh, r, c)) return true;
  return false;
}

/** Full rows/cols of a grid. */
export function fullLines(grid: ArrayLike<number>): { rows: number[]; cols: number[] } {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < N; r++) {
    let f = true;
    for (let c = 0; c < N && f; c++) if (!grid[idx(r, c)]) f = false;
    if (f) rows.push(r);
  }
  for (let c = 0; c < N; c++) {
    let f = true;
    for (let r = 0; r < N && f; r++) if (!grid[idx(r, c)]) f = false;
    if (f) cols.push(c);
  }
  return { rows, cols };
}

/** Preview: which lines would complete if `sh` were placed at (r,c). */
export function previewLines(grid: number[], sh: Shape, r: number, c: number) {
  const g = grid.slice();
  for (const [dr, dc] of sh.cells) g[idx(r + dr, c + dc)] = sh.color;
  return fullLines(g);
}

export interface MoveResult {
  gained: number;
  lineScore: number;
  rows: number[];
  cols: number[];
  cleared: { r: number; c: number; color: number }[];
  perfect: boolean;
  dealt: boolean;
  combo: number;
  placed: Cell[];
}

export function applyMove(s: State, slot: number, r: number, c: number, rng: () => number = Math.random): MoveResult {
  const sh = SHAPE_BY_ID.get(s.hand[slot]!)!;
  const placed: Cell[] = sh.cells.map(([dr, dc]) => [r + dr, c + dc] as const);
  for (const [pr, pc] of placed) s.grid[idx(pr, pc)] = sh.color;
  s.hand[slot] = null;

  const { rows, cols } = fullLines(s.grid);
  const mark = new Set<number>();
  rows.forEach((rr) => { for (let cc = 0; cc < N; cc++) mark.add(idx(rr, cc)); });
  cols.forEach((cc) => { for (let rr = 0; rr < N; rr++) mark.add(idx(rr, cc)); });
  const cleared = [...mark].map((i) => ({ r: Math.floor(i / N), c: i % N, color: s.grid[i] }));
  mark.forEach((i) => (s.grid[i] = 0));

  const n = rows.length + cols.length;
  if (n > 0) { s.combo++; s.miss = 0; }
  else if (++s.miss >= 3) s.combo = 0;

  const lineScore = n > 0 ? Math.round(10 * n * (n + 1) / 2 * (1 + 0.5 * (s.combo - 1))) : 0;
  const perfect = n > 0 && s.grid.every((v) => v === 0);
  const gained = sh.size + lineScore + (perfect ? 300 : 0);
  s.score += gained;
  s.moves++;

  let dealt = false;
  if (s.hand.every((h) => h === null)) {
    s.hand = dealHand(s.grid, s.score, rng);
    dealt = true;
  }
  s.over = !s.hand.some((h) => h && fitsAnywhere(s.grid, SHAPE_BY_ID.get(h)!));
  return { gained, lineScore, rows, cols, cleared, perfect, dealt, combo: s.combo, placed };
}

/** Can all pieces be placed in some order? Budgeted; unknown => true. */
export function solvable(grid: number[], pieces: Shape[], budget = { n: 30000 }): boolean {
  if (pieces.length === 0) return true;
  for (let i = 0; i < pieces.length; i++) {
    const sh = pieces[i];
    const rest = pieces.filter((_, j) => j !== i);
    for (let r = 0; r <= N - sh.h; r++) {
      for (let c = 0; c <= N - sh.w; c++) {
        if (!canPlace(grid, sh, r, c)) continue;
        if (--budget.n < 0) return true;
        const g = grid.slice();
        for (const [dr, dc] of sh.cells) g[idx(r + dr, c + dc)] = sh.color;
        const { rows, cols } = fullLines(g);
        rows.forEach((rr) => { for (let cc = 0; cc < N; cc++) g[idx(rr, cc)] = 0; });
        cols.forEach((cc) => { for (let rr = 0; rr < N; rr++) g[idx(rr, cc)] = 0; });
        if (solvable(g, rest, budget)) return true;
      }
    }
  }
  return false;
}

function pick(rng: () => number, score: number): Shape {
  // Harder pieces get more likely as score climbs; tiny pieces fade out.
  const ramp = Math.min(1, score / 4000);
  let total = 0;
  const ws = SHAPES.map((s) => {
    let w = s.weight;
    if (s.size <= 2) w *= 1 - 0.5 * ramp;
    if (s.size >= 5) w *= 1 + 0.6 * ramp;
    total += w;
    return w;
  });
  let x = rng() * total;
  for (let i = 0; i < SHAPES.length; i++) if ((x -= ws[i]) <= 0) return SHAPES[i];
  return SHAPES[0];
}

export function dealHand(grid: number[], score: number, rng: () => number = Math.random): string[] {
  // Always guarantee a fair hand most of the time; relax slowly as the score grows.
  const wantSolvable = rng() < Math.max(0.3, 0.92 - score / 5000);
  let best: Shape[] = [];
  for (let t = 0; t < 60; t++) {
    const hand = [pick(rng, score), pick(rng, score), pick(rng, score)];
    if (!hand.some((h) => fitsAnywhere(grid, h))) continue;
    best = hand;
    if (!wantSolvable || solvable(grid, hand)) break;
  }
  if (best.length === 0) best = [pick(rng, score), pick(rng, score), pick(rng, score)];
  return best.map((s) => s.id);
}
