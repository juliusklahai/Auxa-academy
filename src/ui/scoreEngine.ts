// The music engraver (OpenSheetMusicDisplay) is large, so it loads on its own. Starting that download
// early, while someone browses, means a score draws as soon as it is opened instead of after the
// engine arrives (about 1.3 s on a mid-range phone, longer on a slow connection).
let engine: Promise<typeof import('opensheetmusicdisplay')> | null = null;

export const scoreEngine = () => (engine ??= import('opensheetmusicdisplay'));

/** Load the engraver when the browser is idle. Safe to call often. */
export function preloadScoreEngine(delayMs = 0) {
  if (engine) return;
  const go = () => { void scoreEngine().catch(() => { engine = null; }); };
  const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  window.setTimeout(() => (idle ? idle(go, { timeout: 4000 }) : go()), delayMs);
}
