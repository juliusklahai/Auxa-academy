// Voice coach: reads instructions aloud when a lesson step opens, then the example plays (like a teacher
// sitting next to you). Uses the phone's text-to-speech in the Android app, the browser's elsewhere.
import { native, isNativeApp } from '../native/bridge';
import { getSettings } from './settings';
import { lineKey, speakable } from './speechText';
export { lineKey, speakable };

import { useEffect, useState } from 'react';

let seq = 0;
/** true once the device has shown it cannot speak (no English voice, or speech never starts) */
let silent = false;
const subs = new Set<() => void>();
const setSilent = (v: boolean) => { if (silent !== v) { silent = v; subs.forEach((f) => f()); } };
export function useCoachSilent() {
  const [v, setV] = useState(silent);
  useEffect(() => { const f = () => setV(silent); subs.add(f); return () => { subs.delete(f); }; }, []);
  return v;
}
// Phones only allow speech after the person has touched the page once: prime it on the first tap.
if (typeof document !== 'undefined' && typeof speechSynthesis !== 'undefined') {
  const prime = () => { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* fine */ } };
  document.addEventListener('pointerdown', prime, { once: true, capture: true });
}
const waiting = new Map<string, () => void>();
if (typeof window !== 'undefined') {
  (window.__maestroNative ??= {}).onSpeechDone = (id: string) => { const f = waiting.get(id); waiting.delete(id); f?.(); };
}

function bestVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const vs = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (!vs.length) return null;
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|enhanced|premium/i.test(v.name) ? 6 : 0) + (/google/i.test(v.name) ? 4 : 0) + (/samantha|aria|jenny|guy|daniel|serena/i.test(v.name) ? 3 : 0) +
    (v.lang === 'en-US' ? 2 : v.lang === 'en-GB' ? 1.5 : 0) + (v.localService ? 0.5 : 0);
  return [...vs].sort((a, b) => score(b) - score(a))[0];
}
/** Phones load their voices a moment after the page; wait for them (up to ~1.5 s). */
let voicesP: Promise<void> | null = null;
function voicesReady(): Promise<void> {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve();
  if (speechSynthesis.getVoices().length) return Promise.resolve();
  return (voicesP ??= new Promise((res) => {
    const done = () => res();
    speechSynthesis.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  }));
}

/** Is the coach voice on? */
export const coachOn = () => getSettings().coachVoice !== false;


// ---------- recorded voice ----------
/** The coach's voices. Grace ships inside the app (works offline); the others stream the first time a line
 *  is heard, and fall back to Grace when there is no connection. 'device' is the phone's own speech. */
export const COACH_VOICES = [
  { id: 'af_heart', name: 'Grace', about: 'Warm and friendly, American' },
  { id: 'am_michael', name: 'Michael', about: 'Calm and clear, American' },
  { id: 'bf_emma', name: 'Emma', about: 'Gentle, British' },
  { id: 'device', name: 'Device voice', about: 'The speech built into this phone or computer' },
] as const;
const DEFAULT_VOICE = 'af_heart';
const BASE = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/');
/** the public website (one setting: VITE_SITE_URL) */
const LIVE_SITE = (import.meta.env.VITE_SITE_URL || 'https://juliusklahai.github.io/Auxa-academy/');
const voiceId = () => { const v = getSettings().coachVoiceId; return COACH_VOICES.some((x) => x.id === v) ? v : DEFAULT_VOICE; };
/** where a voice's recordings live: Grace in the app itself, the others on the website (kept out of the app download) */
const voiceDir = (id: string) => (id === DEFAULT_VOICE ? `${BASE}voice/` : `${isNativeApp ? LIVE_SITE : BASE}voices/${id}/`);
const recorded = new Map<string, Promise<Set<string>>>();
/** Which lines a voice has recorded (its index.json lists them). */
function recordings(id = voiceId()): Promise<Set<string>> {
  if (id === 'device') return Promise.resolve(new Set());
  let p = recorded.get(id);
  if (!p) {
    // the list grows with each release, so always check it is current (recordings are named by their content and can stay cached)
    p = fetch(`${voiceDir(id)}index.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : { lines: [] })).then((j: { lines: string[] }) => new Set(j.lines)).catch(() => new Set<string>());
    recorded.set(id, p);
    // offline or missing: forget it, so it is tried again later
    void p.then((s) => { if (!s.size) recorded.delete(id); });
  }
  return p;
}
if (typeof window !== 'undefined') setTimeout(() => void recordings(), 1500); // warm up
let player: HTMLAudioElement | null = null;
let gen = 0;
let playing: ((ok: boolean) => void) | null = null;
function playRecording(key: string, id = voiceId()): Promise<boolean> {
  return new Promise((res) => {
    const a = player ?? (player = new Audio());
    playing = res;
    a.onended = () => { playing = null; res(true); };
    a.onerror = () => { playing = null; res(false); };
    a.src = `${voiceDir(id)}${key}.mp3`;
    a.play().then(() => setSilent(false)).catch(() => res(false));
  });
}
/** Load the next likely lines in the background so they start at once. */
export function prefetchLines(lines: string[]) {
  const id = voiceId();
  void recordings(id).then((have) => { for (const l of lines) { const k = lineKey(speakable(l)); if (have.has(k)) { const x = new Audio(); x.preload = 'auto'; x.src = `${voiceDir(id)}${k}.mp3`; } } });
}
/** Recorded line in the chosen voice; Grace if that voice cannot be reached; false if neither has it. */
async function playBest(key: string, g: number): Promise<boolean> {
  const id = voiceId();
  if (id === 'device') return false;
  const have = await recordings(id);
  if (g !== gen) return true;
  if (have.has(key) && await playRecording(key, id)) return true;
  if (g !== gen || id === DEFAULT_VOICE) return g !== gen;
  const home = await recordings(DEFAULT_VOICE);
  if (g !== gen) return true;
  return home.has(key) ? playRecording(key, DEFAULT_VOICE) : false;
}

/** Hear a voice before choosing it (call inside a tap). */
export function previewVoice(id: string): Promise<boolean> {
  stopSpeaking();
  if (id === 'device') return testVoice();
  const g = gen;
  return recordings(id).then((have) => (g !== gen ? false : playRecording(lineKey(speakable('Hello! I am your Auxa coach.')), have.size ? id : DEFAULT_VOICE)));
}

/** Say something. Resolves when it has been spoken (or straight away if the voice is off/unavailable). */
export function say(text: string, opts: { force?: boolean } = {}): Promise<void> {
  if (!opts.force && !coachOn()) return Promise.resolve();
  const line = speakable(text);
  if (!line) return Promise.resolve();
  stopSpeaking();
  const g = ++gen; // anything that stops the voice bumps gen, so a line still loading never starts late
  // a natural recorded voice when this line has been recorded, the device's speech otherwise
  const key = lineKey(line);
  return playBest(key, g).then((ok) => (ok || g !== gen ? undefined : speakLive(line, g)));
}

function speakLive(line: string, g: number): Promise<void> {
  const n = native;
  if (n?.speak) {
    const id = `s${++seq}`;
    return new Promise((res) => { waiting.set(id, res); n.speak!(line, id, 1); setTimeout(() => { if (waiting.delete(id)) res(); }, 40 + line.length * 120); });
  }
  if (typeof speechSynthesis === 'undefined') return Promise.resolve();
  return voicesReady().then(() => new Promise<void>((res) => {
    if (g !== gen) { res(); return; }
    const v = bestVoice();
    // no English voice on this device: stay quiet rather than read English with another language's voice
    if (!v) { setSilent(true); res(); return; }
    const u = new SpeechSynthesisUtterance(line);
    u.voice = v; u.lang = v.lang || 'en-US';
    u.rate = 0.98; u.pitch = 1.03;
    let done = false, started = false;
    const end = () => { if (!done) { done = true; res(); } };
    u.onstart = () => { started = true; setSilent(false); };
    u.onend = end; u.onerror = end;
    setTimeout(() => { if (!started && !done) { setSilent(true); end(); } }, 3000); // speech never began
    setTimeout(end, 40 + line.length * 120); // never wait forever
    speechSynthesis.speak(u);
  }));
}

/**
 * Try the voice right now, inside a tap (phones need that). Resolves true if speech started.
 */
export function testVoice(): Promise<boolean> {
  const n = native;
  if (n?.speak) { n.speak('Hello! I am your Auxa coach.', 'test', 1); return Promise.resolve(true); }
  if (typeof speechSynthesis === 'undefined') { setSilent(true); return Promise.resolve(false); }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance('Hello! I am your Auxa coach.');
  const v = bestVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
  return new Promise((res) => {
    let ok = false;
    u.onstart = () => { ok = true; setSilent(false); res(true); };
    setTimeout(() => { if (!ok) { setSilent(true); res(false); } }, 2500);
    speechSynthesis.speak(u);
  });
}

/** Can this device speak English? (false: show the switch as unavailable) */
export async function canSpeak(): Promise<boolean> {
  if (native?.speak) return true;
  await voicesReady();
  return !!bestVoice();
}

export function stopSpeaking() {
  gen++;
  if (player) { player.onended = null; player.onerror = null; player.pause(); }
  if (playing) { const f = playing; playing = null; f(true); } // stopped on purpose: do not fall back to speech
  waiting.forEach((f) => f()); waiting.clear();
  native?.stopSpeaking?.();
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/* Stop on its own when the learner moves on: leaving the page or app, switching tabs or lessons
   (App calls stopSpeaking), or pressing any control (Start, Demo, Listen, Next, a piano key...).
   Buttons that should not cut the voice carry data-keep-voice. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopSpeaking(); });
  window.addEventListener('pagehide', () => stopSpeaking());
  window.addEventListener('popstate', () => stopSpeaking());
  document.addEventListener('pointerdown', (e) => {
    const b = (e.target as Element | null)?.closest?.('button, a, [role="button"], [role="tab"], .key, .wk, .bk');
    if (b && !b.closest('[data-keep-voice]')) stopSpeaking();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') stopSpeaking(); }, true);
}
