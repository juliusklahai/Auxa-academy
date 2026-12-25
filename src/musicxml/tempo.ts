// Tempo timeline: converts score positions (quarter notes) to milliseconds and back,
// following every tempo change, scaled by the practice tempo percentage.

export interface TempoPoint { q: number; bpm: number }

/** A fermata holds its note for this many times its written length (a common "about double"). */
export const HOLD_FACTOR = 2;

export class Timeline {
  private pts: { q: number; ms: number; mspq: number }[] = [];
  /** ms per quarter of the written tempo at q, ignoring fermatas (for count-ins and the beat you feel) */
  readonly pulseMspq: (q: number) => number;
  constructor(map: TempoPoint[], public q0 = 0, pct = 100, follow = true, holds: { q: number; durQ: number }[] = []) {
    const m = follow && map.length ? map : [{ q: 0, bpm: map[0]?.bpm ?? 90 }];
    const k = 100 / Math.max(20, Math.min(150, pct));
    const baseAt = (q: number) => { let b = m[0].bpm; for (const p of m) if (p.q <= q + 1e-9) b = p.bpm; return b; };
    const held = (q: number) => holds.some((h) => q >= h.q - 1e-9 && q < h.q + h.durQ - 1e-9);
    const bpmAt = (q: number) => baseAt(q) / (held(q) ? HOLD_FACTOR : 1);
    this.pulseMspq = (q: number) => (60000 / baseAt(q)) * k;
    // every point where the pace changes: tempo marks, and the start and end of each fermata
    const qs = [...new Set([...m.map((p) => p.q), ...holds.flatMap((h) => [h.q, h.q + h.durQ])].map((q) => +q.toFixed(6)))].sort((a, b) => a - b);
    this.pts.push({ q: q0, ms: 0, mspq: (60000 / bpmAt(q0)) * k });
    for (const q of qs) {
      if (q <= q0 + 1e-9) continue;
      const last = this.pts[this.pts.length - 1];
      const mspq = (60000 / bpmAt(q)) * k;
      if (Math.abs(mspq - last.mspq) < 1e-9) continue;
      this.pts.push({ q, ms: last.ms + (q - last.q) * last.mspq, mspq });
    }
  }
  /** ms after the start (q0) at which score position q sounds */
  msAt(q: number): number {
    let i = this.pts.length - 1;
    while (i > 0 && this.pts[i].q > q) i--;
    const p = this.pts[i];
    return p.ms + (q - p.q) * p.mspq;
  }
  /** score position sounding at ms after the start */
  qAt(ms: number): number {
    let i = this.pts.length - 1;
    while (i > 0 && this.pts[i].ms > ms) i--;
    const p = this.pts[i];
    return p.q + (ms - p.ms) / p.mspq;
  }
  /** ms per quarter at q */
  mspqAt(q: number): number {
    let i = this.pts.length - 1;
    while (i > 0 && this.pts[i].q > q) i--;
    return this.pts[i].mspq;
  }
  bpmAt(q: number): number { return 60000 / this.mspqAt(q); }
}
