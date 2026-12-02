// The 3D virtual pianist over the keyboard (loaded on demand: it pulls in Three.js).
// One transparent WebGL canvas covers the keys and the palm space below them; the hands are driven by
// the same clock as the audio (seconds on the exercise timeline), so pausing, seeking, looping,
// restarting and tempo changes are followed automatically. Without a running clock (wait mode, before
// start) the hands prepare over the current notes and, when asked, demonstrate the press in a loop.

import { useEffect, useMemo, useRef } from 'react';
import type { Hand, ScoreEvent } from '../core/types';
import { AnimationBridge, HOVER, KEY_DIP, WHITE_MM } from '../hands3d/bridge';
import { HandPoser } from '../hands3d/pose';
import { HandScene, type HandStyle } from '../hands3d/render';
import type { PianoGeom } from './Piano';

export interface Hands3DProps {
  g: PianoGeom;
  below: number;
  events: ScoreEvent[];
  fingering: number[][];
  /** seconds from the exercise start for a beat position */
  timeOf: (beat: number) => number;
  /** changes whenever timeOf changes (tempo, tempo map) */
  timeKey: string | number;
  /** current time on the exercise clock (seconds), or null when nothing is playing */
  clock: () => number | null;
  index: number;
  /** demonstrate the current notes (step mode) */
  demo: boolean;
  /** after a mistake: highlight the correct finger(s) and show the press */
  correction: boolean;
  style: HandStyle;
  show: 'both' | Hand;
  showFingering: boolean;
  onFail: () => void;
  /** demonstrations: lift the whole hand above the keys (mm) at time t */
  lift?: (h: Hand, t: number) => number;
  /** a correct note: n counts up, ev is the event that was played (its fingertips glow) */
  right?: { n: number; ev: number };
  /** counts up on each pass: a short celebration */
  win?: number;
  /** streak glow, 0..1 */
  care?: number;
  /** the signature moment: fade into light and let the learner play alone */
  alone?: boolean;
}

const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export default function Hands3D(p: Hands3DProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HandScene | null>(null);
  const props = useRef(p);
  props.current = p;
  const k = p.g.whiteW / WHITE_MM;
  const H = p.g.height;
  const dirty = useRef(true);

  const bridge = useMemo(
    () => new AnimationBridge(p.events, p.fingering, p.timeOf, { x: (m) => p.g.keyX(m) / k, whiteLen: H / k, blackLen: (H * 0.62) / k, lo: p.g.whites[0], hi: p.g.whites[p.g.whites.length - 1] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.events, p.fingering, p.timeKey, p.g.width, H, p.g.whites[0]],
  );
  const posers = useRef({ RH: new HandPoser(), LH: new HandPoser() });
  const state = useRef({
    tv: -1, phase: 0, last: performance.now(), settled: 0, t0: 0, life: 0, idle: 0,
    // feelings: when the current note arrived, when a correction began, the last right note and win seen
    lastIdx: -1, idxAt: 0, fixAt: -1, rightN: p.right?.n ?? 0, winN: p.win ?? 0, winAt: -1,
    glow: { RH: [0, 0, 0, 0, 0], LH: [0, 0, 0, 0, 0] } as Record<Hand, number[]>, alone: 0,
  });
  const calm = useMemo(reducedMotion, []);
  // when a looping demonstration wraps around, the hands glide back instead of jumping
  const carry = useRef<Record<Hand, { x: number; y: number; lx: number; ly: number; seen: boolean }>>({
    RH: { x: 0, y: 0, lx: 0, ly: 0, seen: false }, LH: { x: 0, y: 0, lx: 0, ly: 0, seen: false },
  });

  // create the WebGL scene once
  useEffect(() => {
    try {
      sceneRef.current = new HandScene(canvas.current!);
    } catch {
      props.current.onFail();
      return;
    }
    const sc = sceneRef.current;
    sc.onReady = () => { dirty.current = true; state.current.settled = 0; };
    const onLost = (e: Event) => { e.preventDefault(); props.current.onFail(); };
    canvas.current!.addEventListener('webglcontextlost', onLost);
    return () => { canvas.current?.removeEventListener('webglcontextlost', onLost); sc.dispose(); sceneRef.current = null; };
  }, []);

  useEffect(() => {
    sceneRef.current?.resize(p.g.width, H + p.below, H, k);
    sceneRef.current?.setStyle(p.style);
    dirty.current = true;
  }, [p.g.width, H, p.below, k, p.style.opacity, p.style.color, p.style.stroke, p.style.outline, p.style.look]); // eslint-disable-line

  useEffect(() => { dirty.current = true; posers.current.RH.reset(); posers.current.LH.reset(); state.current.tv = -1; }, [bridge]);
  useEffect(() => { dirty.current = true; }, [p.index, p.demo, p.correction, p.show, p.showFingering, p.right?.n, p.win]);
  useEffect(() => { sceneRef.current?.setCare(p.care ?? 0); dirty.current = true; }, [p.care]);

  // animation loop: 60 fps while something moves, idle otherwise
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const sc = sceneRef.current;
      if (!sc) return;
      const P = props.current;
      const st = state.current;
      const now = performance.now();
      const dt = Math.min(0.1, (now - st.last) / 1000);
      st.last = now;
      let t = P.clock();
      let pulse = 0;
      const running = t !== null;
      st.life += dt;
      const wrapped = running && t! < st.t0 - 0.5;
      if (running) st.t0 = t!;
      const evIdx = Math.max(0, Math.min(P.index, P.events.length - 1));
      const evT = bridge.timeOfEvent(evIdx) ?? 0;
      // feelings
      if (evIdx !== st.lastIdx) { st.lastIdx = evIdx; st.idxAt = st.life; }
      if (!P.correction) st.fixAt = -1; else if (st.fixAt < 0) st.fixAt = st.life;
      if (P.right && P.right.n !== st.rightN) {
        st.rightN = P.right.n;
        (['RH', 'LH'] as Hand[]).forEach((h) => bridge.notes[h].forEach((n) => { if (n.ev === P.right!.ev && n.finger >= 1) st.glow[h][n.finger - 1] = 1; }));
      }
      if (P.win && P.win !== st.winN) { st.winN = P.win; st.winAt = st.life; }
      const decay = Math.exp(-dt * 2.4);
      let glowing = false;
      (['RH', 'LH'] as Hand[]).forEach((h) => st.glow[h].forEach((g, i) => { st.glow[h][i] = g > 0.01 ? g * decay : 0; if (g > 0.01) glowing = true; }));
      const winT = st.winAt >= 0 ? st.life - st.winAt : -1;
      if (winT > 2.4) st.winAt = -1;
      const winning = st.winAt >= 0;
      // Win: the hands rise a little while light runs across the fingertips, then all of them glow and settle
      const winLift = winning && !calm ? 9 * Math.sin(Math.PI * Math.min(1, winT / 1.8)) : 0;
      const winGlow = [0, 1, 2, 3, 4].map((i) => !winning ? 0 : Math.max(Math.exp(-(((winT - 0.15 - 0.11 * i) / 0.12) ** 2)), winT > 0.8 ? 0.7 * Math.max(0, 1 - (winT - 0.8) / 1.6) : 0));
      let fixLift = 0;
      // Alone: the hands rise into light and fade out; a mistake (or the end of the moment) brings them back quickly
      const aloneGoal = P.alone && !P.correction ? 1 : 0;
      const wasAlone = st.alone;
      st.alone = aloneGoal ? Math.min(1, st.alone + dt / (calm ? 0.6 : 1.5)) : Math.max(0, st.alone - dt / 0.35);
      const aloneK = smooth(st.alone);
      if (box.current && st.alone !== wasAlone) box.current.style.opacity = String(1 - aloneK);
      if (st.alone >= 1 && wasAlone >= 1) return; // fully gone: nothing to draw
      const aloneGlow = aloneGoal ? Math.sin(Math.PI * Math.min(1, st.alone * 1.15)) : 0;
      const aloneLift = calm ? 0 : 12 * aloneK;
      if (st.alone > 0 || wasAlone > 0) { sc.setCare(Math.max(P.care ?? 0, aloneGlow)); st.settled = 0; }
      if (t === null) {
        // step mode: glide to "prepared over the current notes"
        const prepared = evT - 0.08;
        if (st.tv < -0.5 || Math.abs(prepared - st.tv) > 2.5) st.tv = prepared - 0.25;
        st.tv += (prepared - st.tv) * Math.min(1, dt * 6);
        t = st.tv;
        const near = Math.abs(prepared - st.tv) < 0.01;
        if (P.correction) {
          // Wrong: lift away first, then show the right key again, slower
          const ft = st.life - st.fixAt;
          if (!calm && ft < 0.8) fixLift = 11 * Math.sin((Math.PI * ft) / 0.8);
          else if (near) { const ph = (ft - 0.8) % 2.2; pulse = ph < 1 ? smooth(Math.sin(Math.PI * ph) * 1.15) : 0; }
        } else if (P.demo && near) {
          // Waiting: rest the finger softly on its key; after a few seconds, a gentle tap
          const wt = st.life - st.idxAt;
          pulse = 0.22;
          if (wt > 3 && !calm) { const ph = (wt - 3) % 2.6; if (ph < 0.6) pulse = Math.max(pulse, 0.85 * smooth(Math.sin((Math.PI * ph) / 0.6) * 1.1)); }
        }
        if (near && !P.demo && !P.correction && !glowing && !winning) st.settled++; else st.settled = 0;
        if (st.settled > 30 && !dirty.current) {
          // Ready: nothing to play yet, so the hands only breathe (a few frames a second, or not at all)
          if (calm || now - st.idle < 66) return;
          st.idle = now;
        }
      }
      dirty.current = false;
      const showHand = (h: Hand) => bridge.present[h] && (P.show === 'both' || P.show === h);
      const lab = labels.current;
      (['RH', 'LH'] as Hand[]).forEach((h) => {
        if (!showHand(h)) { sc.update(h, null); if (lab) for (let f = 0; f < 5; f++) (lab.children[(h === 'RH' ? 0 : 5) + f] as HTMLElement).style.opacity = '0'; return; }
        const a = bridge.at(h, t!);
        // a living hand is never perfectly still: a slow, tiny drift of the wrist (well under a millimetre or two)
        const ph = h === 'RH' ? 0 : 1.7, L = st.life;
        a.x += Math.sin(L * 0.83 + ph) * 0.5 + Math.sin(L * 0.31 + ph * 2) * 0.4;
        a.y += Math.sin(L * 0.57 + ph) * 0.45;
        const lift = (P.lift ? Math.max(0, P.lift(h, t!)) : 0) + fixLift + winLift + aloneLift;
        const breathe = !running && !calm ? Math.sin(L * 1.25 + ph * 0.3) * 0.9 : 0;
        a.z = lift + Math.sin(L * 1.1 + ph) * 0.35 + breathe;
        const c = carry.current[h];
        if (wrapped && c.seen) { c.x += c.lx - a.x; c.y += c.ly - a.y; }
        const fade = Math.exp(-dt * 4.5);
        c.x *= fade; c.y *= fade;
        c.lx = a.x; c.ly = a.y; c.seen = true;
        a.x += c.x; a.y += c.y;
        const cur = new Set(bridge.notes[h].filter((n) => n.ev === evIdx).map((n) => n.finger));
        if (pulse > 0) a.fingers.forEach((f, i) => {
          if (!cur.has(i + 1) || f.w < 0.5) return;
          f.press = Math.max(f.press, pulse);
          f.target = [f.target[0], f.target[1], f.target[2] - (HOVER + KEY_DIP) * pulse];
        });
        // follow rate in "per second" terms, so the hands move the same on a 30 Hz phone and a 120 Hz screen
        const follow = 1 - Math.exp(-dt * (running ? 26 : 21));
        const pose = posers.current[h].pose(a, follow);
        sc.update(h, pose, a.yaw, lift);
        const fix = [0, 1, 2, 3, 4].map((i) => (P.correction && cur.has(i + 1) ? 0.75 + 0.25 * pulse : 0));
        sc.setHighlight(h, pose.press.map((x, i) => (fix[i] ? 0 : Math.max(x, st.glow[h][i], winGlow[i], aloneGlow * 0.9))), fix);
        if (lab) a.fingers.forEach((f, i) => {
          const el = lab.children[(h === 'RH' ? 0 : 5) + i] as HTMLElement;
          const vis = P.showFingering ? Math.max(f.press, (P.demo || P.correction) && cur.has(i + 1) ? 1 : 0, f.w > 0.6 ? 0.85 : 0) : 0;
          el.style.opacity = vis ? String(Math.min(1, vis)) : '0';
          if (!vis) return;
          const [x, y] = sc.toPx(h, pose.tips[i]);
          el.style.transform = `translate(${x.toFixed(1)}px, ${(y + 14).toFixed(1)}px)`;
          el.classList.toggle('fix', !!fix[i]);
          el.classList.toggle('on', f.press > 0.5);
        });
      });
      sc.render();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [bridge]);

  const h = H + p.below;
  return (
    <div ref={box} className="hands3d" style={{ width: p.g.width, height: h }} aria-hidden>
      <canvas ref={canvas} style={{ width: p.g.width, height: h, WebkitMaskImage: `linear-gradient(#000 ${H + p.below * 0.55}px, transparent ${h}px)`, maskImage: `linear-gradient(#000 ${H + p.below * 0.55}px, transparent ${h}px)` }} />
      <div ref={labels} className="fing-labels">
        {(['RH', 'LH'] as Hand[]).flatMap((hand) => [1, 2, 3, 4, 5].map((f) => <span key={hand + f} className={`fing ${hand}`}>{f}</span>))}
      </div>
    </div>
  );
}
