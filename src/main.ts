import "./style.css";
import { N, SHAPE_BY_ID, State, Shape, applyMove, canPlace, fitsAnywhere, idx, newState, previewLines, MoveResult } from "./game";
import { Bgm, Sfx } from "./audio";
import { THEMES, shade } from "./themes";

/* ───────────── persistence ───────────── */
const KEY = "tenten.v2";
interface Save { state: State | null; best: number; theme: number; sound: boolean; audio: number; seen: boolean }
function load(): Save {
  try { return migrate({ state: null, best: 0, theme: 0, sound: true, audio: 0, seen: false, ...JSON.parse(localStorage.getItem(KEY) || "{}") }); }
  catch { return { state: null, best: 0, theme: 0, sound: true, audio: 0, seen: false }; }
}
/** audio: 0 = BGM + SE, 1 = SE only, 2 = mute. Old saves only had a sound boolean. */
function migrate(s: Save): Save { if (s.sound === false && s.audio === 0) s.audio = 2; return s; }
const save = load();
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...save, state: state.over ? null : state })); } catch { /* private mode */ } };

/* ───────────── dom ───────────── */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>("cv");
const ctx = cv.getContext("2d")!;
const stage = $("stage");
const scoreEl = $("score"), bestEl = $("best"), undoBtn = $<HTMLButtonElement>("undo"), undoN = $("undoN");
const modalEl = $("modal");
const sfx = new Sfx();
const bgm = new Bgm([`${import.meta.env.BASE_URL}bgm/block-party-01.m4a?v=2`, `${import.meta.env.BASE_URL}bgm/block-party-02.m4a?v=2`]);
const applyAudio = () => { sfx.enabled = save.audio < 2; bgm.set(save.audio === 0 && audioUnlocked); };
let audioUnlocked = false;
/** iOS only allows audio after a user gesture. */
function unlockAudio() { sfx.unlock(); audioUnlocked = true; applyAudio(); } // idempotent: also retries BGM if a first attempt was blocked
for (const ev of ["touchend", "click"]) document.addEventListener(ev, unlockAudio, { capture: true });

/* ───────────── state ───────────── */
let state: State = save.state && !save.state.over && save.state.hand.every((h) => h === null || SHAPE_BY_ID.has(h)) ? save.state : newState();
let prev: State | null = null;
let theme = THEMES[save.theme] ?? THEMES[0];
let shownScore = state.score;
let newRecord = false;
let fits: boolean[] = [];
let handAt = performance.now();
let overAt = 0;

/* ───────────── layout ───────────── */
let W = 0, H = 0, dpr = 1, cs = 30, bx = 0, by = 0, trayCy = 0, slotW = 0, trayH = 0;
function layout() {
  const r = stage.getBoundingClientRect();
  W = r.width; H = r.height; dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  cs = Math.floor(Math.min((W - 8) / N, (H - 8) / 14));
  trayH = cs * 3.4;
  const left = Math.max(0, H - cs * 13.9);
  by = Math.round(left * 0.22 + 4);
  const trayTop = by + N * cs + cs * 0.5 + left * 0.3;
  trayCy = trayTop + trayH / 2;
  bx = Math.round((W - N * cs) / 2);
  slotW = (N * cs) / 3;
}
const slotX = (i: number) => bx + slotW * (i + 0.5);
/** Tray size per piece: small pieces render larger, long ones still fit the slot. */
const trayCell = (sh: Shape) => Math.min(cs * 0.82, (slotW * 0.9) / sh.w, (trayH * 0.9) / sh.h);

/* ───────────── effects ───────────── */
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; rot: number; vr: number; delay: number }
interface ClearFx { r: number; c: number; color: number; t0: number }
interface Floater { x: number; y: number; text: string; t0: number; color: string; size: number }
interface Banner { text: string; sub: string; t0: number; color: string }
const particles: Particle[] = [];
let clearFx: ClearFx[] = [];
const floaters: Floater[] = [];
let banner: Banner | null = null;
const pops = new Map<number, number>();
let shake = 0;

function burst(x: number, y: number, color: string, n: number, delay = 0, power = 1) {
  for (let i = 0; i < n && particles.length < 500; i++) {
    const a = Math.random() * Math.PI * 2, v = (60 + Math.random() * 220) * power;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0, max: 0.5 + Math.random() * 0.6, size: cs * (0.1 + Math.random() * 0.16), color, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, delay });
  }
}

/* ───────────── drag ───────────── */
interface Drag { slot: number; shape: Shape; px: number; py: number; dx: number; dy: number; size: number; touch: boolean; id: number }
interface Fly { shape: Shape; slot: number; x: number; y: number; size: number; t0: number }
let drag: Drag | null = null;
let fly: Fly | null = null;
let target: { r: number; c: number } | null = null;

function dragCenter(d: Drag) {
  const lift = d.touch ? cs * 1.7 + (d.shape.h * cs) / 2 : cs * 0.3;
  return { x: d.px, y: Math.max((d.shape.h * cs) / 2, d.py - lift) };
}
function findTarget(d: Drag) {
  const c = dragCenter(d);
  const fc = (c.x - (d.shape.w * cs) / 2 - bx) / cs, fr = (c.y - (d.shape.h * cs) / 2 - by) / cs;
  let best: { r: number; c: number } | null = null, bd = 0.85;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const r = Math.round(fr) + dr, cc = Math.round(fc) + dc;
    const dist = Math.hypot(r - fr, cc - fc);
    if (dist < bd && canPlace(state.grid, d.shape, r, cc)) { bd = dist; best = { r, c: cc }; }
  }
  return best;
}

cv.addEventListener("pointerdown", (e) => {
  unlockAudio();
  if (drag || !modalEl.hidden) return;
  const rect = cv.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  for (let i = 0; i < 3; i++) {
    const id = state.hand[i];
    if (!id || (fly && fly.slot === i)) continue;
    if (Math.abs(x - slotX(i)) < slotW / 2 && Math.abs(y - trayCy) < trayH / 2 + cs * 0.9) {
      const shape = SHAPE_BY_ID.get(id)!;
      drag = { slot: i, shape, px: x, py: y, dx: slotX(i), dy: trayCy, size: trayCell(shape), touch: e.pointerType !== "mouse", id: e.pointerId };
      cv.setPointerCapture(e.pointerId);
      sfx.pick();
      return;
    }
  }
});
cv.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const rect = cv.getBoundingClientRect();
  drag.px = e.clientX - rect.left; drag.py = e.clientY - rect.top;
  target = findTarget(drag);
});
const endDrag = (e: PointerEvent, cancel: boolean) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  const t = cancel ? null : findTarget(d);
  drag = null; target = null;
  if (t) commit(d.slot, t.r, t.c);
  else { fly = { shape: d.shape, slot: d.slot, x: d.dx, y: d.dy, size: d.size, t0: performance.now() }; if (!cancel) sfx.invalid(); }
};
cv.addEventListener("pointerup", (e) => endDrag(e, false));
cv.addEventListener("pointercancel", (e) => endDrag(e, true));
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

/* ───────────── game actions ───────────── */
function updateFits() { fits = state.hand.map((h) => !!h && fitsAnywhere(state.grid, SHAPE_BY_ID.get(h)!)); }

function commit(slot: number, r: number, c: number) {
  prev = structuredClone(state);
  const now = performance.now();
  const res: MoveResult = applyMove(state, slot, r, c);
  const colorOf = (i: number) => theme.colors[i];

  res.placed.forEach(([pr, pc]) => pops.set(idx(pr, pc), now));
  const cy = res.placed.reduce((a, p) => a + p[0], 0) / res.placed.length + 0.5;
  const cx = res.placed.reduce((a, p) => a + p[1], 0) / res.placed.length + 0.5;
  const n = res.rows.length + res.cols.length;

  if (n > 0) {
    for (const k of res.cleared) {
      const dist = Math.hypot(k.r + 0.5 - cy, k.c + 0.5 - cx);
      const delay = dist * 28;
      clearFx.push({ r: k.r, c: k.c, color: k.color, t0: now + delay });
      burst(bx + (k.c + 0.5) * cs, by + (k.r + 0.5) * cs, colorOf(k.color), 3, delay / 1000);
    }
    shake = Math.min(14, 3 + n * 3);
    sfx.clear(n, res.combo);
    navigator.vibrate?.(n > 1 ? [20, 30, 40] : 15);
    const words = ["", "", "ナイス!", "グレート!", "すごい!!", "アメイジング!!", "レジェンド!!!"];
    const text = res.perfect ? "パーフェクト!!" : words[Math.min(n, 6)];
    const sub = res.combo >= 2 ? `コンボ ×${res.combo}` : "";
    if (text || sub) banner = { text: text || sub, sub: text ? sub : "", t0: now, color: res.perfect ? "#ff7a00" : colorOf(SHAPE_BY_ID.get(state.hand.find(Boolean) ?? "dot")?.color ?? 5) };
    if (res.perfect) {
      sfx.perfect();
      for (let i = 0; i < 6; i++) setTimeout(() => burst(W / 2, by + (N * cs) / 2, colorOf(1 + (i % 7)), 40, 0, 1.6), i * 90);
    }
  } else { sfx.drop(); navigator.vibrate?.(8); }

  floaters.push({ x: bx + cx * cs, y: by + cy * cs, text: `+${res.gained}`, t0: now, color: n > 0 ? "#ff7a00" : theme.text, size: n > 0 ? cs * 0.9 : cs * 0.6 });
  if (res.dealt) handAt = now + 120;

  if (state.score > save.best) { if (save.best > 0) newRecord = true; save.best = state.score; }
  updateFits(); hud(); persist();
  if (state.over) {
    overAt = now;
    setTimeout(() => { if (state.over) { sfx.over(); showOver(); } }, 1000);
  }
}

function undo() {
  if (!prev || state.undos <= 0) return;
  const left = state.undos - 1;
  state = prev; state.undos = left; prev = null;
  clearFx = []; banner = null; modalEl.hidden = true; overAt = 0;
  sfx.undo(); handAt = performance.now() - 400;
  updateFits(); hud(); persist();
}

function newGame() {
  state = newState(); prev = null; clearFx = []; banner = null; newRecord = false; overAt = 0;
  shownScore = 0; handAt = performance.now();
  modalEl.hidden = true;
  updateFits(); hud(); persist();
}

/* ───────────── hud & modals ───────────── */
function hud() {
  bestEl.textContent = String(save.best);
  undoN.textContent = String(state.undos);
  undoBtn.disabled = !prev || state.undos <= 0;
}

function showModal(html: string, buttons: { label: string; primary?: boolean; fn: () => void }[]) {
  const sheet = modalEl.firstElementChild as HTMLElement;
  sheet.innerHTML = html + `<div class="btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b.primary ? "primary" : ""}">${b.label}</button>`).join("")}</div>`;
  sheet.querySelectorAll("button").forEach((el) => el.addEventListener("click", () => { unlockAudio(); buttons[+(el as HTMLElement).dataset.i!].fn(); }));
  modalEl.hidden = false;
}
const closeModal = () => { modalEl.hidden = true; };

function showOver() {
  const rec = newRecord || (state.score > 0 && state.score >= save.best);
  showModal(
    `<h2>ゲームオーバー</h2><p>置けるブロックがなくなりました</p><div class="big">${state.score}</div>${rec ? '<div class="new">NEW RECORD!</div>' : `<p>ベスト ${save.best}</p>`}`,
    [
      ...(prev && state.undos > 0 ? [{ label: `ひとつ戻す (${state.undos})`, fn: undo }] : []),
      { label: "もう一度", primary: true, fn: newGame },
    ],
  );
}

function showHelp() {
  showModal(
    `<h2>1010!</h2><ul><li>ブロックをドラッグして 10×10 の盤面へ</li><li>縦か横の一列を埋めると消える</li><li>続けて消すと <b>コンボ</b> でスコア倍率アップ</li><li>置ける場所がなくなったら終了</li><li>ブロックは指の少し上に表示されます</li></ul>`,
    [{ label: "はじめる", primary: true, fn: () => { save.seen = true; persist(); closeModal(); } }],
  );
}

function applyTheme() {
  document.documentElement.dataset.theme = theme.name;
  document.querySelector('meta[name="theme-color"]')!.setAttribute("content", theme.themeColor);
}
undoBtn.onclick = undo;
$("theme").onclick = () => { unlockAudio(); const i = (THEMES.indexOf(theme) + 1) % THEMES.length; theme = THEMES[i]; save.theme = i; applyTheme(); persist(); };
const soundBtn = $("sound");
const AUDIO_LABELS = ["BGM + 効果音", "効果音のみ", "ミュート"];
const syncSound = () => { soundBtn.classList.toggle("off", save.audio === 2); soundBtn.classList.toggle("nomusic", save.audio === 1); };
const toast = $("toast"); let toastTimer = 0;
function showToast(msg: string) { toast.textContent = msg; toast.classList.add("show"); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => toast.classList.remove("show"), 1400); }
soundBtn.onclick = () => {
  unlockAudio();
  save.audio = (save.audio + 1) % 3; save.sound = save.audio < 2;
  applyAudio(); syncSound(); persist(); showToast(AUDIO_LABELS[save.audio]);
  if (save.audio < 2) sfx.pick();
};
$("restart").onclick = () => {
  if (state.moves === 0 || state.over) return newGame();
  showModal("<h2>新しいゲーム?</h2><p>いまのゲームは破棄されます</p>", [{ label: "キャンセル", fn: closeModal }, { label: "はじめる", primary: true, fn: newGame }]);
};
window.addEventListener("keydown", (e) => { if (e.key === "z" || e.key === "Z") undo(); });

/* ───────────── drawing ───────────── */
const FONT = '"Fredoka","Zen Maru Gothic",ui-rounded,system-ui,sans-serif';
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const backOut = (t: number) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function block(x: number, y: number, s: number, color: string, alpha = 1, white = 0) {
  const g = Math.max(1, s * 0.04), w = s - g * 2, r = w * 0.3, depth = w * 0.13, fh = w - depth;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = shade(color, -0.32); // chunky 3D base
  ctx.beginPath(); ctx.roundRect(x + g, y + g + depth, w, fh, r); ctx.fill();
  const grad = ctx.createLinearGradient(0, y, 0, y + fh);
  grad.addColorStop(0, shade(color, 0.35)); grad.addColorStop(0.55, color); grad.addColorStop(1, shade(color, -0.06));
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(x + g, y + g, w, fh, r); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)"; // glossy highlight
  ctx.beginPath(); ctx.roundRect(x + g + w * 0.14, y + g + fh * 0.12, w * 0.46, fh * 0.14, fh * 0.07); ctx.fill();
  ctx.beginPath(); ctx.arc(x + g + w * 0.74, y + g + fh * 0.19, fh * 0.07, 0, 7); ctx.fill();
  if (white > 0) { ctx.fillStyle = `rgba(255,255,255,${white})`; ctx.beginPath(); ctx.roundRect(x + g, y + g, w, fh, r); ctx.fill(); }
  ctx.globalAlpha = 1;
}

function piece(sh: Shape, cx: number, cy: number, s: number, alpha = 1) {
  const l = cx - (sh.w * s) / 2, t = cy - (sh.h * s) / 2;
  const col = theme.colors[sh.color];
  for (const [r, c] of sh.cells) block(l + c * s, t + r * s, s, col, alpha);
}

function render(now: number, dt: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (shake > 0.2) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.pow(0.001, dt); } else shake = 0;

  // board
  ctx.save();
  ctx.shadowColor = "rgba(60,30,120,0.25)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  ctx.fillStyle = theme.boardBg; ctx.strokeStyle = theme.boardEdge; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(bx - 8, by - 8, N * cs + 16, N * cs + 16, 24); ctx.fill(); ctx.restore();
  // tray panel
  ctx.fillStyle = theme.trayBg;
  ctx.beginPath(); ctx.roundRect(bx - 8, trayCy - trayH / 2 - cs * 0.15, N * cs + 16, trayH + cs * 0.3, 24); ctx.fill();
  const hiliteRows = new Set<number>(), hiliteCols = new Set<number>();
  if (drag && target) { const p = previewLines(state.grid, drag.shape, target.r, target.c); p.rows.forEach((r) => hiliteRows.add(r)); p.cols.forEach((c) => hiliteCols.add(c)); }

  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x = bx + c * cs, y = by + r * cs, v = state.grid[idx(r, c)];
    const hl = hiliteRows.has(r) || hiliteCols.has(c);
    if (!v) {
      ctx.fillStyle = theme.cell; ctx.beginPath(); ctx.roundRect(x + 2, y + 2, cs - 4, cs - 4, cs * 0.28); ctx.fill();
      ctx.fillStyle = theme.cellShine; ctx.beginPath(); ctx.roundRect(x + 5, y + cs - 6, cs - 10, 2, 1); ctx.fill();
      if (hl && drag) { ctx.globalAlpha = 0.25 + 0.15 * Math.sin(now / 90); ctx.fillStyle = theme.colors[drag.shape.color]; ctx.beginPath(); ctx.roundRect(x + 2, y + 2, cs - 4, cs - 4, cs * 0.28); ctx.fill(); ctx.globalAlpha = 1; }
    } else {
      const pt = pops.get(idx(r, c));
      let sc = 1;
      if (pt !== undefined) { const k = (now - pt) / 280; if (k >= 1) pops.delete(idx(r, c)); else sc = 1 + 0.22 * Math.sin(k * Math.PI); }
      ctx.save(); ctx.translate(x + cs / 2, y + cs / 2); ctx.scale(sc, sc);
      block(-cs / 2, -cs / 2, cs, theme.colors[v], 1, hl && drag ? 0.18 + 0.12 * Math.sin(now / 90) : 0);
      ctx.restore();
    }
  }

  // ghost
  if (drag && target) {
    for (const [dr, dc] of drag.shape.cells) block(bx + (target.c + dc) * cs, by + (target.r + dr) * cs, cs, theme.colors[drag.shape.color], 0.42);
  }

  // clearing cells
  clearFx = clearFx.filter((f) => now - f.t0 < 480);
  for (const f of clearFx) {
    const p = (now - f.t0) / 480;
    if (p < 0) { block(bx + f.c * cs, by + f.r * cs, cs, theme.colors[f.color]); continue; }
    const s = cs * (1 + 0.15 * Math.sin(p * Math.PI) - ease(p) * 0.95);
    ctx.save(); ctx.translate(bx + (f.c + 0.5) * cs, by + (f.r + 0.5) * cs); ctx.rotate(p * 0.8);
    block(-s / 2, -s / 2, Math.max(1, s), theme.colors[f.color], 1 - p * 0.5, clamp01(1 - p * 2.2));
    ctx.restore();
  }

  // game over dim
  if (state.over && overAt) { ctx.fillStyle = `rgba(0,0,0,${clamp01((now - overAt) / 800) * 0.45})`; ctx.beginPath(); ctx.roundRect(bx - 8, by - 8, N * cs + 16, N * cs + 16, 24); ctx.fill(); }

  // tray
  for (let i = 0; i < 3; i++) {
    const id = state.hand[i];
    if (!id || (drag && drag.slot === i) || (fly && fly.slot === i)) continue;
    const sh = SHAPE_BY_ID.get(id)!;
    const p = clamp01((now - handAt - i * 90) / 380);
    if (p <= 0) continue;
    piece(sh, slotX(i), trayCy + (1 - ease(p)) * cs * 1.2, trayCell(sh) * (0.6 + 0.4 * backOut(p)), (fits[i] ? 1 : 0.28) * p);
  }

  // returning piece
  if (fly) {
    const p = clamp01((now - fly.t0) / 200), e = ease(p);
    piece(fly.shape, fly.x + (slotX(fly.slot) - fly.x) * e, fly.y + (trayCy - fly.y) * e, fly.size + (trayCell(fly.shape) - fly.size) * e);
    if (p >= 1) fly = null;
  }

  // dragged piece
  if (drag) {
    const c = dragCenter(drag), k = Math.min(1, dt * 32);
    drag.dx += (c.x - drag.dx) * k; drag.dy += (c.y - drag.dy) * k; drag.size += (cs - drag.size) * Math.min(1, dt * 22);
    ctx.save(); ctx.shadowColor = "rgba(40,20,90,0.4)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    piece(drag.shape, drag.dx, drag.dy, drag.size);
    ctx.restore();
  }

  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (p.delay > 0) { p.delay -= dt; continue; }
    p.life += dt; if (p.life > p.max) { particles.splice(i, 1); continue; }
    p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    ctx.save(); ctx.globalAlpha = 1 - p.life / p.max; ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); ctx.restore();
  }

  // floaters
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i], p = (now - f.t0) / 900;
    if (p >= 1) { floaters.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - p * p; ctx.font = `900 ${f.size}px ${FONT}`;
    ctx.lineWidth = 5; ctx.lineJoin = "round"; ctx.strokeStyle = theme.stroke; ctx.strokeText(f.text, f.x, f.y - ease(p) * cs * 1.5);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - ease(p) * cs * 1.5); ctx.globalAlpha = 1;
  }

  // banner
  if (banner) {
    const p = (now - banner.t0) / 1300;
    if (p >= 1) banner = null;
    else {
      const s = backOut(clamp01(p * 5)) * (p > 0.75 ? 1 - (p - 0.75) * 2 : 1);
      ctx.save(); ctx.translate(W / 2, by + N * cs * 0.4); ctx.scale(Math.max(0.01, s), Math.max(0.01, s)); ctx.globalAlpha = p > 0.75 ? 1 - (p - 0.75) * 4 : 1;
      ctx.font = `900 ${cs * 1.45}px ${FONT}`; ctx.lineJoin = "round"; ctx.lineWidth = cs * 0.34; ctx.strokeStyle = theme.stroke;
      ctx.strokeText(banner.text, 0, 0); ctx.fillStyle = banner.color; ctx.fillText(banner.text, 0, 0);
      if (banner.sub) { ctx.font = `800 ${cs * 0.8}px ${FONT}`; ctx.lineWidth = cs * 0.2; ctx.strokeText(banner.sub, 0, cs * 1.15); ctx.fillStyle = theme.text; ctx.fillText(banner.sub, 0, cs * 1.15); }
      ctx.restore();
    }
  }
}

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (Math.abs(shownScore - state.score) > 0.5) { shownScore += (state.score - shownScore) * Math.min(1, dt * 9); if (Math.abs(shownScore - state.score) < 1) shownScore = state.score; scoreEl.textContent = String(Math.round(shownScore)); }
  else if (scoreEl.textContent !== String(state.score)) scoreEl.textContent = String(state.score);
  render(now, dt);
  requestAnimationFrame(frame);
}

/* ───────────── boot ───────────── */
(function makeBg() {
  const bg = $("bg");
  for (let i = 0; i < 16; i++) {
    const d = document.createElement("i");
    const s = 28 + Math.random() * 90;
    d.style.cssText = `width:${s}px;height:${s}px;left:${Math.random() * 100}%;top:${Math.random() * 100}%;--c:var(--s${1 + (i % 4)});border-radius:${i % 3 === 0 ? "50%" : "28%"};animation-duration:${14 + Math.random() * 16}s;animation-delay:${-Math.random() * 20}s`;
    bg.appendChild(d);
  }
})();
applyTheme(); applyAudio(); syncSound(); updateFits(); hud();
new ResizeObserver(layout).observe(stage);
window.addEventListener("orientationchange", () => setTimeout(layout, 200));
layout();
requestAnimationFrame(frame);
if (!save.seen) showHelp();
