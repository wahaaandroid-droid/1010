export interface Theme {
  name: string;
  label: string;
  colors: string[]; // index 1..7 used (0 unused)
  boardBg: string;
  cell: string;
  glow: string;
  text: string;
  themeColor: string;
}

export const THEMES: Theme[] = [
  {
    name: "neon", label: "ネオン",
    colors: ["", "#ff4d6d", "#ff9f1c", "#ffd60a", "#2ee59d", "#2dc7ff", "#7b83ff", "#c86cff"],
    boardBg: "rgba(255,255,255,0.05)", cell: "rgba(255,255,255,0.07)", glow: "#ffffff", text: "#fff", themeColor: "#0b1020",
  },
  {
    name: "paper", label: "ペーパー",
    colors: ["", "#ef476f", "#f78c6b", "#f2b705", "#06b88a", "#118ab2", "#5e60ce", "#b5179e"],
    boardBg: "rgba(60,40,10,0.08)", cell: "rgba(60,40,10,0.08)", glow: "#ffffff", text: "#2b2118", themeColor: "#f4efe6",
  },
  {
    name: "aurora", label: "オーロラ",
    colors: ["", "#ff7eb6", "#ffb86b", "#f9f871", "#5af78e", "#57c7ff", "#8aa2ff", "#d79bff"],
    boardBg: "rgba(180,255,240,0.06)", cell: "rgba(180,255,240,0.08)", glow: "#eaffff", text: "#eafffb", themeColor: "#04151f",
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
