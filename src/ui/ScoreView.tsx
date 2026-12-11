// Faithful notation for imported MusicXML (OpenSheetMusicDisplay, bundled for offline use),
// with a cursor that follows playback/practice, automatic scrolling to the next system,
// and per-note coloring (green / amber / red) of the learner's results.

import { scoreEngine } from './scoreEngine';
import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import type { OpenSheetMusicDisplay as OSMDType } from 'opensheetmusicdisplay';

export interface ScoreViewHandle {
  /** Move the cursor to a written-score position (quarters). */
  moveTo: (srcQ: number) => void;
  hideCursor: () => void;
  /** Color notes: key = `${srcQ.toFixed(3)}|${midi}` */
  color: (colors: Map<string, string>) => void;
}

interface Props { /** tapping a note gives its written-score position (quarters) */ onNoteTap?: (srcQ: number) => void; xml: string; zoom?: number; transpose?: number; /** one continuous line that scrolls sideways (practice view) */ horizontal?: boolean; onError?: (msg: string) => void; onReady?: () => void }

export const noteKey = (srcQ: number, midi: number) => `${srcQ.toFixed(3)}|${midi}`;

export const ScoreView = forwardRef<ScoreViewHandle, Props>(function ScoreView({ onNoteTap, xml, zoom = 1, transpose = 0, horizontal = false, onError, onReady }, ref) {
  const horiz = useRef(horizontal);
  horiz.current = horizontal;
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const osmd = useRef<OSMDType | null>(null);
  const stamps = useRef<number[]>([]);
  const curIdx = useRef(0);
  const noteEls = useRef(new Map<string, SVGElement[]>());
  const elQ = useRef(new Map<Element, number>()); // note element -> written position, for tap-to-play
  const tapRef = useRef(onNoteTap);
  tapRef.current = onNoteTap;
  const colored = useRef(new Set<string>());
  const [loading, setLoading] = useState(true);

  const indexNotes = () => {
    noteEls.current.clear();
    elQ.current.clear();
    try {
      const sheet = (osmd.current as unknown as { GraphicSheet: { MeasureList: unknown[][] } }).GraphicSheet;
      for (const row of sheet.MeasureList) for (const gm of row as { staffEntries: { graphicalVoiceEntries: { notes: unknown[] }[] }[] }[]) {
        if (!gm) continue;
        for (const se of gm.staffEntries) for (const gve of se.graphicalVoiceEntries) for (const gn of gve.notes as { sourceNote: { Pitch?: { getHalfTone: () => number }; getAbsoluteTimestamp: () => { RealValue: number }; isRest: () => boolean }; getSVGGElement?: () => SVGElement }[]) {
          const src = gn.sourceNote;
          if (!src || src.isRest() || !src.Pitch) continue;
          const midi = src.Pitch.getHalfTone() + 12;
          const q = src.getAbsoluteTimestamp().RealValue * 4;
          const el = gn.getSVGGElement?.();
          if (!el) continue;
          elQ.current.set(el, q);
          for (const m of new Set([midi, midi - trRef.current])) { const k = noteKey(q, m); (noteEls.current.get(k) ?? noteEls.current.set(k, []).get(k)!).push(el); }
        }
      }
    } catch { /* coloring is best-effort */ }
  };

  const collectStamps = () => {
    const c = osmd.current!.cursor;
    c.reset();
    const out: number[] = [];
    let guard = 0;
    while (!c.Iterator.EndReached && guard++ < 100000) { out.push(c.Iterator.currentTimeStamp.RealValue * 4); c.next(); }
    c.reset();
    stamps.current = out;
    curIdx.current = 0;
  };

  const trRef = useRef(0);
  const render = () => {
    if (!osmd.current) return;
    try {
      osmd.current.setOptions({ renderSingleHorizontalStaffline: horiz.current });
      // one-line view: start the music at the top (no page margin above it)
      const rules = (osmd.current as unknown as { EngravingRules: { PageTopMargin: number } }).EngravingRules;
      rules.PageTopMargin = horiz.current ? 0.5 : 5;
    } catch { /* older engine */ }
    osmd.current.Zoom = zoom;
    try {
      const sheet = osmd.current.Sheet as unknown as { Transpose: number };
      if (sheet.Transpose !== transpose) { sheet.Transpose = transpose; osmd.current.updateGraphic(); }
      trRef.current = transpose;
    } catch { /* transposition unavailable: notation stays in the written key */ }
    osmd.current.render();
    // one-line view: every staff (lead, treble, bass...) must fit the height of the canvas, so shrink the
    // music until the whole system is visible (never larger than the chosen zoom)
    if (horiz.current && scroller.current && host.current) {
      const avail = scroller.current.clientHeight - 8;
      const svg = host.current.querySelector('svg');
      const h = svg ? svg.getBoundingClientRect().height : 0;
      if (avail > 60 && h > avail) {
        osmd.current.Zoom = Math.max(0.3, zoom * (avail / h) * 0.97);
        osmd.current.render();
      }
    }
    collectStamps();
    indexNotes();
    colored.current.clear();
  };

  useEffect(() => {
    let dead = false;
    setLoading(true);
    (async () => {
      try {
        // usually already loaded in the background (scoreEngine.ts)
        const mod = await scoreEngine();
        const { OpenSheetMusicDisplay } = mod;
        if (dead || !host.current) return;
        host.current.innerHTML = '';
        const o = new OpenSheetMusicDisplay(host.current, { autoResize: false, backend: 'svg', drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false, drawCredits: false, drawPartNames: true, followCursor: false, cursorsOptions: [{ type: 0, color: '#14b8a6', alpha: 0.55, follow: false }] });
        try { (o as unknown as { TransposeCalculator: unknown }).TransposeCalculator = new (mod as unknown as { TransposeCalculator: new () => unknown }).TransposeCalculator(); } catch { /* optional */ }
        await o.load(xml);
        if (dead) return;
        osmd.current = o;
        render();
        o.cursor.hide();
        setLoading(false);
        onReady?.();
      } catch (e) {
        setLoading(false);
        onError?.("This score didn't draw. It may use notation Auxa can't show yet. Try another part or another file.");
      }
    })();
    return () => { dead = true; };
  }, [xml]); // eslint-disable-line

  useEffect(() => {
    if (!osmd.current) return;
    const at = curIdx.current;
    render();
    // keep the cursor where it was after switching between page and one-line view
    if (at > 0) { const c = osmd.current.cursor; c.show(); for (let i = 0; i < at; i++) c.next(); curIdx.current = at; follow(); }
  }, [zoom, transpose, horizontal]); // eslint-disable-line

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let w = el.clientWidth, t = 0;
    let hh = el.clientHeight;
    const ro = new ResizeObserver(() => {
      // re-fit when the canvas gets a new size (sideways, or taller/shorter in the one-line view)
      if (Math.abs(el.clientWidth - w) < 40 && !(horiz.current && Math.abs(el.clientHeight - hh) > 30)) return;
      w = el.clientWidth; hh = el.clientHeight;
      clearTimeout(t);
      t = window.setTimeout(() => render(), 250);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []); // eslint-disable-line

  useImperativeHandle(ref, () => ({
    moveTo(srcQ: number) {
      const o = osmd.current;
      if (!o || !stamps.current.length) return;
      let i = 0;
      while (i + 1 < stamps.current.length && stamps.current[i + 1] <= srcQ + 1e-6) i++;
      const c = o.cursor;
      if (c.hidden) c.show();
      if (i < curIdx.current) { c.reset(); curIdx.current = 0; }
      while (curIdx.current < i) { c.next(); curIdx.current++; }
      follow();
    },
    hideCursor() { osmd.current?.cursor.hide(); if (scroller.current) scroller.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' }); },
    color(colors) {
      for (const k of colored.current) if (!colors.has(k)) paint(noteEls.current.get(k), null);
      colored.current = new Set(colors.keys());
      colors.forEach((c, k) => paint(noteEls.current.get(k), c));
    },
  }));

  /** keep the cursor in view: sideways in one-line view (cursor a third from the left), else page turns */
  // smooth following: each cursor step sets a target and the view glides there every frame,
  // so the music flows past instead of jumping (and stops pulling once it arrives, so you can scroll freely)
  const glide = useRef<{ left: number | null; top: number | null; raf: number }>({ left: null, top: null, raf: 0 });
  useEffect(() => () => cancelAnimationFrame(glide.current.raf), []);
  function glideTo(left: number | null, top: number | null) {
    const g = glide.current;
    if (left !== null) g.left = left;
    if (top !== null) g.top = top;
    if (g.raf) return;
    let last = performance.now();
    const step = (now: number) => {
      const sc = scroller.current;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const k = 1 - Math.exp(-dt * 7);
      let moving = false;
      // steps of at least a whole pixel: phones round scroll positions to device pixels, and a
      // sub-pixel step would be rounded away (the view would never arrive). If a step does not
      // take (the browser refused it), jump straight to the target.
      const ease = (cur: number, target: number) => { const d = target - cur; return Math.abs(d) <= 1.5 ? target : cur + Math.sign(d) * Math.max(1.5, Math.abs(d) * k); };
      if (sc && g.left !== null) {
        const cur = sc.scrollLeft;
        if (Math.abs(g.left - cur) < 1) g.left = null;
        else { sc.scrollLeft = ease(cur, g.left); if (Math.abs(sc.scrollLeft - cur) < 0.5) { sc.scrollLeft = g.left; if (Math.abs(sc.scrollLeft - cur) < 0.5) g.left = null; } moving = g.left !== null || moving; }
      }
      if (sc && g.top !== null) {
        const cur = sc.scrollTop;
        if (Math.abs(g.top - cur) < 1) g.top = null;
        else { sc.scrollTop = ease(cur, g.top); if (Math.abs(sc.scrollTop - cur) < 0.5) { sc.scrollTop = g.top; if (Math.abs(sc.scrollTop - cur) < 0.5) g.top = null; } moving = g.top !== null || moving; }
      }
      g.raf = moving ? requestAnimationFrame(step) : 0;
    };
    g.raf = requestAnimationFrame(step);
  }
  function follow() {
    const ce = osmd.current?.cursor.cursorElement as HTMLElement | undefined;
    const sc = scroller.current;
    if (!ce || !sc) return;
    if (horiz.current) {
      const x = ce.offsetLeft;
      const y = ce.offsetTop;
      const top = y < sc.scrollTop || y > sc.scrollTop + sc.clientHeight * 0.5 ? Math.max(0, y - 8) : null;
      // keep the cursor about a third of the way in, always (steady flow rather than page jumps)
      glideTo(Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, x - sc.clientWidth * 0.3)), top);
      return;
    }
    const top = ce.offsetTop, h = ce.offsetHeight;
    // vertical (page) layout: bring the next system up as the cursor reaches the lower part of the view
    if (top + h > sc.scrollTop + sc.clientHeight * 0.7 || top < sc.scrollTop) glideTo(null, Math.max(0, top - 24));
  }

  /** a tap on (or right next to) a note reports where it is in the score */
  const onTap = (e: React.MouseEvent) => {
    const f = tapRef.current;
    if (!f || !elQ.current.size) return;
    for (let n: Element | null = e.target as Element; n && n !== host.current; n = n.parentElement) {
      const q = elQ.current.get(n);
      if (q !== undefined) { f(q); return; }
    }
    let best = Infinity, bq: number | null = null;
    elQ.current.forEach((q, el) => {
      const r = el.getBoundingClientRect();
      const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
      const d = Math.hypot(dx, dy * 1.5);
      if (d < best) { best = d; bq = q; }
    });
    if (bq !== null && best < 28) f(bq);
  };
  return (
    <div className={`score-scroll ${horizontal ? 'horizontal' : ''} ${onNoteTap ? 'tappable' : ''}`} ref={scroller}>
      {loading && <div className="score-loading">Drawing the score…</div>}
      <div ref={host} className="osmd-host" onClick={onTap} />
    </div>
  );
});

function paint(els: SVGElement[] | undefined, color: string | null) {
  els?.forEach((g) => g.querySelectorAll('path, ellipse, rect').forEach((p) => {
    const el = p as SVGElement;
    if (color) { el.style.fill = color; el.style.stroke = color; } else { el.style.fill = ''; el.style.stroke = ''; }
  }));
}
