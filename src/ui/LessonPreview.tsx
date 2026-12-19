// A small paper picture of what a lesson is about, drawn from the lesson itself:
// reading lessons show their first notes on a staff, key and chord lessons a keyboard with those keys lit,
// singing lessons the shape of the melody. Pure SVG, so a whole shelf of them costs nothing to draw.
import { useMemo } from 'react';
import type { Exercise, Lesson } from '../core/types';

type Preview =
  | { kind: 'keys'; lit: number[] }
  | { kind: 'staff'; clef: 'treble' | 'bass'; notes: { p: number[]; beats: number }[] }
  | { kind: 'voice'; notes: number[] };

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (m: number) => BLACK.has(((m % 12) + 12) % 12);
// diatonic step of a MIDI note (C4 = 28), so staff positions are simple arithmetic
const STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const step = (m: number) => Math.floor(m / 12) * 7 + STEP[((m % 12) + 12) % 12];

function playable(l: Lesson): Exercise | undefined {
  const ex = l.exercises.filter((e) => !e.drill && e.events.some((v) => v.pitches.length));
  return ex.find((e) => e.byLights) ?? ex[0];
}

export function previewOf(l: Lesson): Preview {
  const ex = playable(l);
  const ev = (ex?.events ?? []).filter((e) => e.pitches.length);
  if (l.track === 'voice' || ex?.voice) return { kind: 'voice', notes: ev.slice(0, 10).map((e) => e.pitches[0]) };
  const chords = ev.filter((e) => e.pitches.length > 1).length;
  const shown = l.teach.flatMap((t) => t.show ?? []);
  if (!ex || ex.byLights || chords >= 2 || ex.grand) {
    const first = ev.find((e) => e.pitches.length > 1)?.pitches;
    const lit = first && chords >= 2 ? first : [...new Set(ev.slice(0, 8).flatMap((e) => e.pitches))];
    return { kind: 'keys', lit: lit.length ? lit : shown.length ? shown : [60] };
  }
  return { kind: 'staff', clef: ex.clef === 'bass' ? 'bass' : 'treble', notes: ev.slice(0, 5).map((e) => ({ p: e.pitches, beats: e.beats })) };
}

const W = 200, H = 120;
const SW = 140; // the staff drawing is narrower, so its notes read at card size

const KW = 30; // white key width in the drawing; keys are H tall, so they keep a real key's proportions

function keyRange(lit: number[]) {
  const lo0 = Math.min(...lit), hi0 = Math.max(...lit);
  const whites = (a: number, b: number) => { const w: number[] = []; for (let m = a; m <= b; m++) if (!isBlack(m)) w.push(m); return w; };
  let lo = lo0, hi = hi0;
  while (whites(lo, hi).length < 8) { if (whites(lo, hi).length % 2) hi++; else lo--; }
  while (isBlack(lo)) lo--;
  while (isBlack(hi)) hi++;
  return { lo, hi, whites: whites(lo, hi) };
}

function Keys({ lit }: { lit: number[] }) {
  const { lo, hi, whites } = keyRange(lit);
  const on = new Set(lit);
  const x = (m: number) => whites.indexOf(m) * KW;
  const kh = whites.length * KW; // a square drawing, like the space it fills
  return (
    <g>
      {whites.map((m) => <rect key={m} x={x(m) + .5} y={-4} width={KW - 1} height={kh + 4} rx={3} className={on.has(m) ? 'lp-key lit' : 'lp-key'} />)}
      {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter(isBlack).map((m) => (
        <rect key={m} x={x(m - 1) + KW * .66} y={-4} width={KW * .68} height={kh * .6} rx={2.5} className={on.has(m) ? 'lp-bkey lit' : 'lp-bkey'} />
      ))}
    </g>
  );
}

function Staff({ clef, notes }: Extract<Preview, { kind: 'staff' }>) {
  const gap = 12, top = (H - 4 * gap) / 2 + 6;
  const bottom = clef === 'treble' ? step(64) : step(43); // E4 or G2 sits on the bottom line
  const y = (m: number) => top + 4 * gap - (step(m) - bottom) * (gap / 2);
  const x0 = 34, dx = (SW - x0 - 10) / Math.max(1, notes.length);
  return (
    <g className="lp-ink">
      {[0, 1, 2, 3, 4].map((i) => <line key={i} x1={8} x2={SW - 4} y1={top + i * gap} y2={top + i * gap} className="lp-line" />)}
      {notes.map((n, i) => {
        const cx = x0 + dx * (i + .5);
        return n.p.map((m, j) => {
          const cy = y(m), up = cy > top + 2 * gap, hollow = n.beats >= 2;
          const ledgers: number[] = [];
          for (let ly = top + 5 * gap; ly <= cy + .1; ly += gap) ledgers.push(ly);
          for (let ly = top - gap; ly >= cy - .1; ly -= gap) ledgers.push(ly);
          return (
            <g key={`${i}-${j}`}>
              {ledgers.map((ly) => <line key={ly} x1={cx - 8} x2={cx + 8} y1={ly} y2={ly} className="lp-line" />)}
              {isBlack(m) && <path d={`M${cx - 15} ${cy - 6}v13M${cx - 11} ${cy - 7}v13M${cx - 18} ${cy - 1}l10 -3M${cx - 18} ${cy + 4}l10 -3`} className="lp-stem" />}
              <ellipse cx={cx} cy={cy} rx={5.6} ry={4.2} transform={`rotate(-20 ${cx} ${cy})`} className={hollow ? 'lp-head hollow' : 'lp-head'} />
              {n.beats < 4 && j === 0 && <line x1={up ? cx + 5 : cx - 5} x2={up ? cx + 5 : cx - 5} y1={cy} y2={up ? cy - 30 : cy + 30} className="lp-stem" />}
            </g>
          );
        });
      })}
      <line x1={SW - 4} x2={SW - 4} y1={top} y2={top + 4 * gap} className="lp-line bar" />
    </g>
  );
}

function Voice({ notes }: { notes: number[] }) {
  if (!notes.length) return null;
  const lo = Math.min(...notes) - 2, hi = Math.max(...notes) + 2;
  const px = (i: number) => 22 + i * ((W - 44) / Math.max(1, notes.length - 1));
  const py = (m: number) => H - 20 - ((m - lo) / Math.max(1, hi - lo)) * (H - 40);
  const d = notes.map((m, i) => `${i ? 'L' : 'M'}${px(i)} ${py(m)}`).join(' ');
  return (
    <g>
      {[0, 1, 2, 3, 4].map((i) => <line key={i} x1={8} x2={W - 8} y1={24 + i * 18} y2={24 + i * 18} className="lp-line faint" />)}
      <path d={d} className="lp-contour" />
      {notes.map((m, i) => <circle key={i} cx={px(i)} cy={py(m)} r={5} className="lp-dot" />)}
    </g>
  );
}

export function LessonPreview({ lesson }: { lesson: Lesson }) {
  const p = useMemo(() => previewOf(lesson), [lesson]);
  const w = p.kind === 'keys' ? keyRange(p.lit).whites.length * KW : p.kind === 'staff' ? SW : W;
  return (
    <svg className={`lesson-preview ${p.kind}`} viewBox={`0 0 ${w} ${p.kind === 'keys' ? w : H}`} preserveAspectRatio={p.kind === 'keys' ? 'xMidYMid slice' : 'xMidYMid meet'} aria-hidden>
      {p.kind === 'keys' ? <Keys lit={p.lit} /> : p.kind === 'staff' ? <Staff {...p} /> : <Voice notes={p.notes} />}
    </svg>
  );
}
