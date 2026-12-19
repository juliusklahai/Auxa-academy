// A teaching step played out live: the keys go down in time with the sound, a hand plays them with the
// right fingers, and the staff shows which note is sounding. Built from the step's own notes, so every
// step that has something to play also shows how it is played.
//   • fingers: the fingering the step describes ("1 2 3, thumb under to F, 1 2 3 4 5"), or a planned one
//   • tags: a word over each key as it plays (scale numbers, Do Re Mi, note names)
//   • bridges: whole and half steps drawn between neighbouring notes, with the key a whole step skips over
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { LiveScript } from './liveScript';
import { Piano, type KeyMark } from './Piano';
import { HANDS_MIN_ASPECT, handsBelow } from './HandsLayer';
import { useSettings } from './settings';
export { stepScript, playLive, liveMs, type LiveScript } from './liveScript';

const Hands3D = lazy(() => import('./Hands3D'));

export function LiveDemo({ script, restart, onIndex }: { script: LiveScript; restart: number; onIndex?: (i: number) => void }) {
  const s = useSettings();
  const start = useRef(performance.now());
  const [failed, setFailed] = useState(false);
  useEffect(() => { start.current = performance.now(); }, [script.key, restart]);
  const clock = () => ((performance.now() - start.current) / 1000) % script.loop;
  const [idx, setIdx] = useState(-1);      // the note sounding now (or last sounded)
  const [down, setDown] = useState<number[]>([]);
  useEffect(() => {
    let raf = 0, last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const t = clock();
      const now = script.events.filter((e) => t >= e.beat && t < e.beat + e.beats).flatMap((e) => e.pitches);
      let i = -1;
      script.events.forEach((e, k) => { if (t >= e.beat) i = k; });
      if (t > script.loop - 1.2) i = script.events.length - 1;
      const sig = `${now.join(',')}|${i}`;
      if (sig !== last) { last = sig; setDown(now); setIdx(i); onIndex?.(i); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [script]); // eslint-disable-line

  // whole and half steps between the notes played so far; the key a whole step jumps over is marked
  const bridges = useMemo(() => {
    if (!script.bridges) return [];
    return script.events.slice(1).map((e, k) => {
      const a = script.events[k].pitches[0], b = e.pitches[0], d = Math.abs(b - a);
      return d === 1 || d === 2 ? { a, b, at: k + 1, kind: d === 2 ? 'W' : 'H', skip: d === 2 ? Math.min(a, b) + 1 : undefined } : null;
    }).filter(Boolean) as { a: number; b: number; at: number; kind: 'W' | 'H'; skip?: number }[];
  }, [script]);
  const marks = new Map<number, KeyMark>(down.map((m) => [m, 'demo']));
  const live = bridges.find((b) => b.at === idx);
  if (live?.skip !== undefined && !marks.has(live.skip)) marks.set(live.skip, 'skip');

  const webgl = !failed;
  // only the hands that play: a right-hand passage shows no idle left hand
  const hands = useMemo(() => {
    const all = script.events.flatMap((e) => e.pitches.map((m) => e.hand ?? (m < 60 ? 'LH' : 'RH')));
    return all.includes('LH') && all.includes('RH') ? 'both' as const : all.includes('LH') ? 'LH' as const : 'RH' as const;
  }, [script]);
  return (
    <div className="teach-demo live-demo">
      <Piano lo={script.lo} hi={script.hi} scrollTo={Math.round((script.lo + script.hi) / 2)} marks={marks} labels={s.labels} maxKeyWidth={64} minKeyWidth={22}
        below={webgl ? (w) => handsBelow(w) : 0} minAspect={webgl ? HANDS_MIN_ASPECT : 0}
        overlay={(g) => (
          <>
            {(bridges.length > 0 || script.tags) && (
              <svg className="live-marks" width={g.width} height={g.height} aria-hidden>
                {bridges.filter((b) => b.at <= idx).map((b) => {
                  const x1 = g.keyX(b.a), x2 = g.keyX(b.b), y = g.height * 0.1, mid = (x1 + x2) / 2, now = b.at === idx;
                  return (
                    <g key={b.at} className={`live-bridge ${b.kind === 'W' ? 'whole' : 'half'} ${now ? 'now' : ''}`}>
                      <path d={`M${x1} ${y + 16}Q${mid} ${y - 8} ${x2} ${y + 16}`} />
                      <rect x={mid - 13} y={y - 12} width={26} height={20} rx={10} />
                      <text x={mid} y={y + 2.5}>{b.kind}</text>
                    </g>
                  );
                })}
                {script.tags && script.events.map((e, k) => {
                  const t = script.tags![k];
                  if (!t || k > idx) return null;
                  // "5 Sol" stacks as 5 over Sol so it fits a narrow key
                  const x = g.keyX(e.pitches[0]), [a, ...rest] = t.split(' '), y = g.height * 0.68;
                  return (
                    <text key={k} x={x} y={y} className={`live-tag ${k === idx ? 'now' : ''}`}>
                      <tspan x={x} dy={0}>{a}</tspan>
                      {rest.length > 0 && <tspan x={x} dy="1.15em" className="live-tag-sub">{rest.join(' ')}</tspan>}
                    </text>
                  );
                })}
              </svg>
            )}
            {webgl && (
              <Suspense fallback={null}>
                <Hands3D g={g} below={handsBelow(g.whiteW)} events={script.events} fingering={script.fingering} timeOf={(b) => b} timeKey={script.key} clock={clock}
                  index={0} demo={false} correction={false} style={{ opacity: s.handOpacity, color: s.handColor, stroke: s.handStroke, outline: true, look: s.handLook }}
                  show={hands} showFingering onFail={() => setFailed(true)} lift={script.lift} />
              </Suspense>
            )}
          </>
        )} />
    </div>
  );
}
