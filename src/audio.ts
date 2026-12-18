// Tiny WebAudio synth: no asset files.
export class Sfx {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  /** Must be called from a user gesture (iOS). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  pick() { this.tone(660, 0, 0.06, "sine", 0.18); }
  drop() { this.tone(240, 0, 0.14, "triangle", 0.4, 110); this.tone(900, 0, 0.04, "square", 0.05); }
  invalid() { this.tone(160, 0, 0.12, "sawtooth", 0.1, 100); }
  undo() { this.tone(500, 0, 0.1, "sine", 0.2, 320); }
  clear(lines: number, combo: number) {
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const base = 392 * Math.pow(2, Math.min(combo - 1, 6) / 12 * 2);
    const n = Math.min(3 + lines * 2, 10);
    for (let i = 0; i < n; i++) {
      const f = base * Math.pow(2, scale[i] / 12);
      this.tone(f, i * 0.055, 0.22, "triangle", 0.22);
      this.tone(f * 2, i * 0.055, 0.12, "sine", 0.06);
    }
  }
  perfect() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this.tone(f, i * 0.08, 0.5, "triangle", 0.25)); }
  over() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, i * 0.18, 0.4, "sawtooth", 0.12, f * 0.9)); }
}
