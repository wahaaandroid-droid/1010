export interface Theme {
  name: string;
  label: string;
  colors: string[]; // index 1..7 used (0 unused)
  boardBg: string;
  boardEdge: string;
  cell: string;
  cellShine: string;
  trayBg: string;
  text: string;
  stroke: string;
  themeColor: string;
}

const PIECES = ["", "#ff5a7a", "#ff9a3c", "#ffcf33", "#2fd47a", "#33b5ff", "#7c6cff", "#d65cff"];

export const THEMES: Theme[] = [
  {
    name: "pop", label: "ポップ", colors: PIECES,
    boardBg: "#ffffff", boardEdge: "#ffffff", cell: "#eef1ff", cellShine: "rgba(255,255,255,0.9)",
    trayBg: "rgba(255,255,255,0.55)", text: "#3b2a6b", stroke: "#ffffff", themeColor: "#ffd6f0",
  },
  {
    name: "mint", label: "ミント", colors: ["", "#ff6b8b", "#ffa23d", "#ffd23f", "#17c58a", "#2aa7ff", "#6f7bff", "#c35cff"],
    boardBg: "#fbfffd", boardEdge: "#ffffff", cell: "#e1f6ef", cellShine: "rgba(255,255,255,0.9)",
    trayBg: "rgba(255,255,255,0.55)", text: "#0e4a52", stroke: "#ffffff", themeColor: "#c8fff0",
  },
  {
    name: "night", label: "ナイト", colors: ["", "#ff6f91", "#ffa94d", "#ffe156", "#4be38f", "#4cc3ff", "#8e86ff", "#e07bff"],
    boardBg: "#3a2a7a", boardEdge: "#5b46b8", cell: "#2f2166", cellShine: "rgba(255,255,255,0.08)",
    trayBg: "rgba(255,255,255,0.1)", text: "#ffffff", stroke: "#2a1a5c", themeColor: "#2b1055",
  },
];

const cache = new Map<string, string>();
/** Mix a hex colour toward white (amt>0) or black (amt<0). */
export function shade(hex: string, amt: number): string {
  const key = hex + amt;
  const hit = cache.get(key);
  if (hit) return hit;
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  const out = `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  cache.set(key, out);
  return out;
}
