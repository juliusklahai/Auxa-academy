// My Music: open your own MusicXML, listen, and PRACTISE it like a lesson.
// Choose the part(s) you play or sing; the cursor waits for you (or follows the beat in timed mode),
// listens through MIDI / microphone / touch, colors every note, and the other parts accompany you.

import { preloadScoreEngine } from './scoreEngine';
import { humanError } from './copy';
import { PageHead } from './PageHead';
import { useEffect, useMemo, useRef, useState } from 'react';
import { aloneFrom } from '../hands3d/alone';
import { noteTrouble } from '../outside';
import { Select } from './Select';
import { AssessmentSession, type Feedback } from '../assessment/session';
import { audio, INSTRUMENTS, type Instrument, type Drum } from '../audio/engine';
import { SONGS, SONG_LEVELS, songXml, songByTitle, type Groove, type SongLevel } from '../songs';
import type { PartInfo } from '../musicxml/parse';
import type { AssessmentReport, NoteStatus } from '../core/types';
import { onLearnerNote } from '../input/bus';
import { setExpected } from '../input/expect';
import { mic, micHelp } from '../input/mic';
import { midiIn } from '../input/midi';
import { demoChoraleXml } from '../musicxml/demo';
import { deleteScore, listScores, retitleXml, saveScore, scoreId, type LibItem } from '../musicxml/library';
import { musicXmlText, parseMusicXml, type Score, type ScoreNote } from '../musicxml/parse';
import { buildPractice, handTracksFor, rangeQ, toSrcQ, fromSrcQ, type PracticeBuild } from '../musicxml/practice';
import { Timeline } from '../musicxml/tempo';
import { displayXml } from '../musicxml/display';
import { makeBand, BAND_KEYS, type BandParts } from '../musicxml/band';
import { transposedKey } from './keyname';
import { KeyboardArea } from './KeyboardArea';
import { allowFeature, allowSong } from '../account/gate';
import { getAccount, openUpgrade, useAccount } from '../account/store';
import { confirmReturn, fullXml, previewXml, refreshOwned, usd, type MarketItem } from '../market/store';
import { Market } from './Market';
import { Icon } from './Icon';
import { icon, ReportCard } from './LessonView';
import type { KeyMark } from './Piano';
import { PitchRoll } from './PitchRoll';
import { SheetScan } from './SheetScan';
import { encodeMp3, finishMix } from '../audio/mp3';
import { saveBlob, NeedsUpdate, type Saved } from '../native/files';
import { ScoreView, noteKey, type ScoreViewHandle } from './ScoreView';
import { isPhone, useFocusMode } from './focus';
import { FocusBar, FloatHead, RotateHint } from './FocusBar';
import { progress, bumpProgress, setSettings, useSettings } from './settings';

interface Mix { mute: boolean; solo: boolean; vol: number; inst: Instrument }

/** Default play-along instrument from the part's MIDI program (General MIDI) or its name. */
export function guessInstrument(p: PartInfo | undefined): Instrument {
  if (!p) return 'piano';
  const g = p.program ?? 0, n = p.name.toLowerCase();
  if (g === 41 || /violin/.test(n)) return 'violin';
  if (g === 42 || /viola/.test(n)) return 'viola';
  if (g === 43 || /cello/.test(n)) return 'cello';
  if ((g >= 49 && g <= 52) || /string/.test(n)) return 'strings';
  if ((g >= 74 && g <= 80) || /flute|recorder|piccolo/.test(n)) return 'flute';
  if ((g >= 33 && g <= 40) || g === 44 || /bass guitar|double bass|contrabass/.test(n)) return 'bass';
  if ((g >= 53 && g <= 55) || /aah|ooh/.test(n)) return 'choir';
  return 'piano';
}

/** Drum pattern for one bar in a groove style. */
export function grooveBar(style: Groove, beats: number, beatType: number): { at: number; kind: Drum; vel: number }[] {
  if (style === 'none') return [];
  const out: { at: number; kind: Drum; vel: number }[] = [];
  const beatQ = 4 / beatType;
  if (beatType === 8) { // 6/8, 3/8, 9/8, 12/8: felt in dotted quarters
    for (let i = 0; i < beats; i++) {
      out.push({ at: i * beatQ, kind: 'hat', vel: i % 3 === 0 ? 0.6 : 0.35 });
      if (i % 3 === 0) out.push({ at: i * beatQ, kind: i === 0 ? 'kick' : 'snare', vel: i === 0 ? 0.8 : 0.45 });
    }
    return out;
  }
  if (beats === 3 || style === 'waltz') {
    for (let i = 0; i < beats; i++) out.push(i === 0 ? { at: 0, kind: 'kick', vel: 0.75 } : { at: i * beatQ, kind: 'hat', vel: 0.45 });
    return out;
  }
  for (let i = 0; i < beats; i++) {
    out.push({ at: i * beatQ, kind: 'hat', vel: 0.4 }, { at: i * beatQ + beatQ / 2, kind: 'hat', vel: 0.22 });
    if (i % 2 === 0) out.push({ at: i * beatQ, kind: 'kick', vel: i === 0 ? 0.8 : 0.6 });
    else out.push({ at: i * beatQ, kind: 'snare', vel: 0.4 });
  }
  return out;
}
const ROLE_COLOR: Record<string, string> = { S: '#e2557a', A: '#e59a1c', T: '#14a596', B: '#5b5fe0' };
const STATUS_COLOR: Partial<Record<NoteStatus, string>> = { correct: '#1e8a4c', partial: '#b7791f', wrong: '#c53030', missed: '#c53030' };
const KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'];
const keyName = (f: number) => (f >= 0 ? KEYS[f] : KEYS[7 - f]) + ' major';

export function parseXmlString(xml: string): Score {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return parseMusicXml(doc, xml);
}

export function MyMusic({ singPart, onSingHandled, songId, onSongHandled, xml, onXmlHandled }: { singPart?: 'S' | 'A' | 'T' | 'B' | null; onSingHandled?: () => void; songId?: string | null; onSongHandled?: () => void; xml?: string | null; onXmlHandled?: () => void }) {
  const settings = useSettings();
  const fm = useFocusMode();
  const [score, setScore] = useState<Score | null>(null);
  const [err, setErr] = useState('');
  const [lib, setLib] = useState<LibItem[]>([]);
  const [mix, setMix] = useState<Record<string, Mix>>({});
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [sing, setSing] = useState(false);
  const [mode, setMode] = useState<'wait' | 'timed'>('wait');
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [tempoPct, setTempoPct] = useState(100);
  const [metro, setMetro] = useState(false);
  const [loop, setLoop] = useState(false);
  const [accomp, setAccomp] = useState(true);
  const [groove, setGroove] = useState<Groove>('none');
  const [band, setBand] = useState<BandParts>({ pad: false, bass: false, melody: false });
  const [grooveVol, setGrooveVol] = useState(0.5);
  const [zoom, setZoom] = useState(0.85);
  const [run, setRun] = useState<'idle' | 'listen' | 'paused' | 'practice'>('idle');
  const pausedAt = useRef<number | null>(null);
  const [feed, setFeed] = useState<{ kind: Feedback['kind']; text: string; id: number }[]>([]);
  const [report, setReport] = useState<AssessmentReport | null>(null);
  // the marketplace: the store page, and the piece from it that is open (a free preview or one you bought)
  const [market, setMarket] = useState(false);
  const [marketBuy, setMarketBuy] = useState<string | undefined>();
  const [marketNote, setMarketNote] = useState('');
  const [mctx, setMctx] = useState<{ item: MarketItem; preview: boolean } | null>(null);
  const acctNow = useAccount();
  useEffect(() => {
    if (!acctNow.ready) return;
    if (new URLSearchParams(location.search).get('market')) {
      setMarket(true);
      setMarketNote('Checking your payment…');
      void confirmReturn().then((r) => setMarketNote(!r ? '' : r.ok ? "It's yours. Open it below, or download the PDF." : r.item ? "Your payment hasn't come through yet. If you paid, it will show up under Yours in a minute." : ''));
    } else void refreshOwned();
  }, [acctNow.ready, acctNow.user?.id]); // eslint-disable-line
  const openMarket = async (it: MarketItem, preview: boolean) => {
    try {
      const x = preview ? await previewXml(it) : await fullXml(it);
      if (load(x, false)) { setMctx({ item: it, preview }); setMarket(false); setMarketBuy(undefined); }
    } catch (e) { setMarketNote(humanError(e, preview ? 'The preview' : 'Opening the piece')); }
  };
  const marketPdf = async (it: MarketItem) => {
    setMarketNote('Making the PDF…');
    try {
      const { scorePdf } = await import('../market/pdf');
      const p = getAccount().profile;
      const blob = await scorePdf(await fullXml(it), { title: it.title, composer: it.composer, licensedTo: p?.display_name || p?.email || 'you' });
      const saved = await saveBlob(blob, `${it.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'score'}.pdf`);
      setMarketNote(`The PDF is in ${saved.where}.`);
    } catch (e) {
      if ((e as Error).name === 'AbortError') { setMarketNote(''); return; }
      setMarketNote(e instanceof NeedsUpdate ? (e as Error).message : humanError(e, 'Making the PDF'));
    }
  };
  const closeScore = () => { stop(); setScore(null); setNaming(null); if (mctx) { setMctx(null); setMarket(true); } };
  // the guide hands' feelings: a correct note makes its fingertips glow, a pass makes them celebrate
  const [right, setRight] = useState({ n: 0, ev: 0 });
  const [win, setWin] = useState(0);
  // the signature moment: once you have passed a section, the next time you play its last bars alone
  const [masteryTry, setMasteryTry] = useState(false);
  const aloneSaid = useRef(false);
  const [aloneDone, setAloneDone] = useState(false);
  const [held, setHeld] = useState<Map<number, KeyMark>>(new Map());
  const [, force] = useState(0);
  const view = useRef<ScoreViewHandle>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const timers = useRef<number[]>([]);
  const clock = useRef<{ t0: number; tl: Timeline; q0: number; q1: number } | null>(null);
  const [tr, setTr] = useState(0);
  const [followTempo, setFollowTempo] = useState(true);
  const micWasOn = useRef(false);
  const session = useRef<AssessmentSession | null>(null);
  const build = useRef<PracticeBuild | null>(null);
  const fid = useRef(0);
  const [cursorIdx, setCursorIdx] = useState(0);
  const latest = useRef<{ onFeedback: (fb: Feedback | null) => void }>(null!);

  const busy = run === 'listen' || run === 'practice';
  const canSounds = allowFeature(useAccount().ent, 'sounds');
  /** extra keyboard and guitar voices are Pro and Plus; they start loading as soon as they are chosen */
  const pickInst = (inst: Instrument, apply: (i: Instrument) => void) => {
    if (INSTRUMENTS.find((i) => i.id === inst)?.plus && !canSounds) { openUpgrade('Choose from all the instrument sounds with Pro or Plus'); return; }
    audio.preload([inst]);
    apply(inst);
  };
  // load the recorded sounds of every part as soon as a score is open
  useEffect(() => { audio.ensure(); audio.preload([...new Set(Object.values(mix).map((m) => m.inst))]); }, [Object.values(mix).map((m) => m.inst).join()]); // eslint-disable-line
  const bpm = (score?.tempo ?? 90) * tempoPct / 100;
  const tlFor = (q0: number) => new Timeline(score?.tempoMap ?? [{ q: 0, bpm: 90 }], q0, tempoPct, followTempo, score?.holds ?? []);
  const speakers = settings.outputMode === 'speakers';
  const accVol = (k: string) => (mix[k]?.vol ?? 0.8) * (speakers && (mic.active || sing) ? 0.55 : 0.85);
  const tempos = score?.tempoMap.map((t) => t.bpm) ?? [];
  const handBuild = useMemo(() => {
    if (!score || sing) return null;
    const plan = handTracksFor(score, targets);
    if (!plan.keys.length) return null;
    try {
      const r = buildPractice(score, { tracks: plan.keys, fromMeasure: from, toMeasure: to, mode: 'timed', transpose: tr, handOf: plan.handOf }, bpm);
      return r.exercise.events.length ? r : null;
    } catch { return null; }
  }, [score, targets, from, to, tr, bpm, sing]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownXml = useMemo(() => (score ? displayXml(score.xml) : ''), [score]);
  // Listen and Practice wait for the notes to be drawn, so sound and score always start together
  const [drawn, setDrawn] = useState(false);
  // the count-in, big over the music: 4, 3, 2, 1, Play!
  const [count, setCount] = useState<string | null>(null);
  useEffect(() => { setDrawn(false); }, [shownXml]);
  useEffect(() => { preloadScoreEngine(); }, []);
  const [fix, setFix] = useState(false);
  const [more, setMore] = useState(false);
  const [scan, setScan] = useState(false);
  const curItem = useRef<LibItem | null>(null); // the library entry of the open score, if it has one
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
  const rename = async (it: LibItem, title: string) => {
    const t = title.trim();
    setNaming(null);
    if (!t || t === it.title) return;
    const next = { ...it, title: t, xml: retitleXml(it.xml, t) };
    await saveScore(next);
    setLib(await listScores());
    if (curItem.current?.id === it.id) { curItem.current = next; setScore((s) => (s ? { ...s, title: t } : s)); }
  };
  const fixTimer = useRef(0);
  const bandNotes = useMemo(() => (score && (band.pad || band.bass || band.melody) ? makeBand(score, band) : []), [score, band]);
  const allNotes = useMemo(() => (score ? [...score.notes, ...bandNotes].sort((a, b) => a.startQ - b.startQ) : []), [score, bandNotes]);
  // what Listen and timed practice stream: every part, the whole band included. Parts that are off or
  // muted play silently, so switching them on mid-play is heard straight away.
  const playNotes = useMemo(() => (score ? [...score.notes, ...makeBand(score, { pad: true, bass: true, melody: true })].sort((a, b) => a.startQ - b.startQ) : []), [score]);

  useEffect(() => { listScores().then(setLib); }, []);

  const load = (xml: string, save = true) => {
    try {
      stop();
      const s = parseXmlString(xml);
      setScore(s);
      if (isPhone()) fm.enter(); // phones: practice full screen and sideways
      setErr('');
      const song = songByTitle(s.title);
      setMix(Object.fromEntries(s.tracks.map((t) => [t.key, { mute: false, solo: false, vol: 0.8, inst: song?.colors[t.partId] ?? guessInstrument(s.parts.find((p) => p.id === t.partId)) }])));
      setGroove(song?.groove ?? 'none');
      // imported scores get a play-along band made from their own harmony (built-in songs have real parts)
      // the play-along band starts switched off; switch on chords, bass or melody in the mixer
      setBand({ pad: false, bass: false, melody: false });
      setMix((x) => ({ ...x, [BAND_KEYS.pad]: { mute: false, solo: false, vol: 0.55, inst: 'strings' }, [BAND_KEYS.bass]: { mute: false, solo: false, vol: 0.7, inst: 'bass' }, [BAND_KEYS.melody]: { mute: false, solo: false, vol: 0.6, inst: 'violin' } }));
      // default part to practice: the piano right hand if there is a piano, otherwise the top line
      const pianoPart = s.parts.find((p) => p.staves === 2);
      const first = pianoPart ? s.tracks.filter((t) => t.partId === pianoPart.id && t.staff === 1) : s.tracks.filter((t) => t.staff === 1 && t.partId === s.tracks[0].partId);
      setTargets(new Set((first.length ? first : s.tracks.slice(0, 1)).map((t) => t.key)));
      setFrom(0); setTo(s.measures.length - 1); setTr(0);
      setReport(null); setFeed([]);
      if (save) {
        const it: LibItem = { id: scoreId(s.title, xml), title: s.title, composer: s.composer, xml, addedAt: Date.now() };
        // a newer version of the same piece replaces the old one instead of piling up copies
        listScores().then((all) => Promise.all(all.filter((o) => o.title === it.title && o.id !== it.id).map((o) => deleteScore(o.id))))
          .then(() => saveScore(it)).then(() => listScores().then(setLib));
        curItem.current = it;
      } else curItem.current = null;
      return s;
    } catch (e) { setErr((e as Error).message); return null; }
  };

  const openSong = (id: string) => {
    const sg = SONGS.find((x) => x.id === id);
    if (sg && !allowSong(getAccount().ent, sg)) { openUpgrade(`"${sg.title}" is in the Pro library`); return; }
    load(songXml(id), false);
  };
  const pickFile = () => {
    if (!allowFeature(getAccount().ent, 'import')) { openUpgrade('Open your own MusicXML and choir scores with Pro'); return; }
    fileIn.current?.click();
  };

  useEffect(() => {
    if (!songId) return;
    openSong(songId);
    onSongHandled?.();
  }, [songId]); // eslint-disable-line
  // a score made elsewhere (Sing to score) opens here for practice and is saved to the library
  useEffect(() => { if (!xml) return; load(xml, true); onXmlHandled?.(); }, [xml]); // eslint-disable-line

  useEffect(() => {
    if (!singPart) return;
    const s = load(demoChoraleXml(), false);
    if (s) { const t = s.tracks.find((x) => x.role === singPart); if (t) setTargets(new Set([t.key])); setSing(true); setAccomp(true); }
    onSingHandled?.();
  }, [singPart]); // eslint-disable-line

  const onFile = async (f: File) => {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const xml = musicXmlText(bytes, f.name);
      load(xml);
    } catch (e) { setErr((e as Error).message); }
  };

  // ---------- mixer ----------
  const anySolo = Object.entries(mix).some(([k, m]) => m.solo && (!k.startsWith('band|') || band[k.slice(5) as keyof BandParts]));
  const audible = (k: string) => { const m = mix[k]; return !!m && !m.mute && (!anySolo || m.solo); };
  // every part plays through its own level, so mute, solo and volume are heard at once, while Listen or
  // practice is running: muted parts are still scheduled, just silent, and come back the moment you unmute
  const NOTE_VEL = 0.7;
  const mixRef = useRef(mix); mixRef.current = mix;
  const micOn = mic.active;
  useEffect(() => {
    const keys = new Set([...(score?.tracks.map((t) => t.key) ?? []), ...Object.values(BAND_KEYS), ...Object.keys(mix)]);
    const on = (k: string) => audible(k) && (!k.startsWith('band|') || band[k.slice(5) as keyof BandParts]);
    keys.forEach((k) => audio.setTrackLevel(k, on(k) ? accVol(k) / NOTE_VEL : 0));
  }, [mix, band, score, speakers, micOn, sing]); // eslint-disable-line
  useEffect(() => { audio.drumsVolume = grooveVol; }, [grooveVol]);

  // ---------- scheduling ----------
  const clearTimers = () => { timers.current.forEach((t) => { clearTimeout(t); clearInterval(t); }); timers.current = []; setCount(null); };
  const stop = (keepCursor = false) => {
    finishTake();
    clearTimers();
    audio.stopAll();
    clock.current = null;
    setExpected(null);
    if (keepCursor !== true) { view.current?.hideCursor(); pausedAt.current = null; }
    setRun('idle');
    if (session.current && session.current.state !== 'COMPLETED') session.current = null;
    if (sing) mic.settings.mode = settings.micMode;
    if (micWasOn.current) { micWasOn.current = false; mic.start().catch(() => {}); }
  };  // leaving full screen (Exit / X / Esc) stops playback and practice: nothing keeps playing underneath
  const wasFocus = useRef(fm.focus);
  useEffect(() => { if (wasFocus.current && !fm.focus && run) stop(); wasFocus.current = fm.focus; }, [fm.focus]); // eslint-disable-line

  useEffect(() => () => stop(), []); // eslint-disable-line

  /** Stream notes ahead of time from a sorted list (keeps thousands of notes cheap). */
  const streamNotes = (notes: ScoreNote[], tl: Timeline, t0: number, suppressMic = true) => {
    let i = 0;
    const ctx = audio.ensure();
    const tick = () => {
      const now = performance.now();
      const horizonQ = tl.qAt(now + 450 - t0);
      while (i < notes.length && notes[i].startQ < horizonQ) {
        const n = notes[i++];
        const on = tl.msAt(n.startQ), off = tl.msAt(n.startQ + n.durQ);
        audio.scheduleNote(n.midi + tr, ctx.currentTime + (t0 + on - now) / 1000, ((off - on) / 1000) * 0.97, NOTE_VEL, suppressMic, mixRef.current[n.track]?.inst ?? 'piano', 'band', n.track);
      }
    };
    tick();
    timers.current.push(window.setInterval(tick, 80) as unknown as number);
  };
  /** Drum hits of the chosen groove between two points, in quarter notes. */
  const grooveEvents = (q0: number, q1: number) => {
    const evs: { q: number; kind: Drum; vel: number }[] = [];
    if (!score || groove === 'none') return evs;
    for (const M of score.measures) {
      if (M.startQ + M.lengthQ <= q0 || M.startQ >= q1) continue;
      const full = (M.beats * 4) / M.beatType;
      const offset = M.lengthQ < full - 1e-9 && M === score.measures[0] ? full - M.lengthQ : 0; // pickup bar
      for (const e of grooveBar(groove, M.beats, M.beatType)) {
        const q = M.startQ + e.at - offset;
        if (q >= M.startQ - 1e-9 && q >= q0 - 1e-9 && q < q1) evs.push({ q, kind: e.kind, vel: e.vel });
      }
    }
    return evs;
  };
  /** Metronome beats between two points (first beat of each bar accented). */
  const beatsBetween = (q0: number, q1: number) => {
    const out: { q: number; accent: boolean }[] = [];
    if (!score) return out;
    for (const M of score.measures) {
      if (M.startQ + M.lengthQ <= q0 || M.startQ >= q1) continue;
      const step = 4 / M.beatType;
      for (let b = 0; b < M.lengthQ - 1e-9; b += step) { const q = M.startQ + b; if (q >= q0 - 1e-9 && q < q1) out.push({ q, accent: b === 0 }); }
    }
    return out;
  };
  const streamGroove = (q0: number, q1: number, t0: number, tl: Timeline) => {
    if (!score || groove === 'none') return;
    audio.drumsVolume = grooveVol;
    const evs = grooveEvents(q0, q1);
    evs.sort((a, b) => a.q - b.q);
    let i = 0;
    const ctx = audio.ensure();
    const tick = () => {
      const now = performance.now();
      const horizonQ = tl.qAt(now + 450 - t0);
      while (i < evs.length && evs[i].q < horizonQ) { const e = evs[i++]; audio.scheduleDrum(e.kind, ctx.currentTime + (t0 + tl.msAt(e.q) - now) / 1000, e.vel); }
    };
    tick();
    timers.current.push(window.setInterval(tick, 80) as unknown as number);
  };
  const scheduleClicks = (q0: number, q1: number, t0: number, tl: Timeline) => {
    for (const { q, accent } of beatsBetween(q0, q1)) {
      const ms = t0 + tl.msAt(q) - performance.now();
      if (ms < 8000) audio.click(accent, false, ms);
      else timers.current.push(window.setTimeout(() => audio.click(accent, false, 0), ms));
    }
  };
  const followCursor = () => {
    // 25 updates per second is plenty for a cursor and keeps the page light while audio plays
    timers.current.push(window.setInterval(() => {
      const c = clock.current;
      if (!c || !score) return;
      const q = c.tl.qAt(performance.now() - c.t0);
      if (q >= c.q0) view.current?.moveTo(toSrcQ(score, Math.min(q, c.q1 - 1e-6)));
    }, 40) as unknown as number);
  };

  /** Listen from the start of the chosen bars, or from a point (a tapped note, or where you paused). */
  const listen = (startQ?: number) => {
    if (!score) return;
    if (isPhone() && !fm.focus) fm.enter(); // phones: playback full screen and sideways too
    stop();
    // The microphone is not needed to listen. Pausing it also keeps Bluetooth earphones in their
    // high-quality mode (many switch to a crackly "headset" mode while a microphone is open).
    if (mic.active) { micWasOn.current = true; mic.stop(); }
    const [r0, r1] = rangeQ(score, from, to);
    const end = score.measures[score.measures.length - 1];
    const q0 = startQ ?? r0;
    // a start outside the chosen bars plays on to the end of the piece
    const q1 = startQ !== undefined && (startQ < r0 - 1e-9 || startQ >= r1 - 1e-9) ? end.startQ + end.lengthQ : r1;
    const tl = tlFor(q0);
    // notes already sounding at the start point (resuming mid-chord) are picked up from there
    const notes = playNotes.filter((n) => n.startQ < q1 && n.startQ + n.durQ > q0 + 0.05)
      .map((n) => (n.startQ < q0 - 1e-9 ? { ...n, startQ: q0, durQ: n.startQ + n.durQ - q0 } : n));
    const t0 = performance.now() + 300;
    clock.current = { t0, tl, q0, q1 };
    streamNotes(notes, tl, t0);
    streamGroove(q0, q1, t0, tl);
    if (metro) scheduleClicks(q0, q1, t0, tl);
    view.current?.moveTo(toSrcQ(score, q0));
    followCursor();
    setRun('listen');
    timers.current.push(window.setTimeout(() => { if (loop) listen(); else stop(); }, 300 + tl.msAt(q1) + 300));
  };
  /** Pause keeps the place (and the cursor); Listen again carries on from there. */
  const pause = () => {
    const c = clock.current;
    if (!c || !score) { stop(); return; }
    const q = Math.min(c.q1, Math.max(c.q0, c.tl.qAt(performance.now() - c.t0)));
    stop(true);
    pausedAt.current = q;
    view.current?.moveTo(toSrcQ(score, q));
    setRun('paused');
  };
  const resume = () => listen(pausedAt.current ?? undefined);
  const tapNote = (srcQ: number) => { if (!score || run === 'practice') return; listen(fromSrcQ(score, srcQ)); };

  // ---------- download what Listen plays, as an MP3 ----------
  const [exporting, setExporting] = useState('');
  const [exported, setExported] = useState<Saved | null>(null);
  const downloadMp3 = async () => {
    if (!score || exporting) return;
    stop();
    setExported(null); setErr('');
    try {
      setExporting('Getting the sounds ready…');
      const [q0, q1] = rangeQ(score, from, to);
      const tl = tlFor(q0);
      // exactly what Listen would play: the chosen bars, the parts you can hear, their sounds and levels
      const notes = allNotes.filter((n) => n.startQ < q1 && n.startQ + n.durQ > q0 + 0.05 && audible(n.track))
        .map((n) => (n.startQ < q0 - 1e-9 ? { ...n, startQ: q0, durQ: n.startQ + n.durQ - q0 } : n));
      if (!notes.length && groove === 'none') { setErr('Every part is muted, so there is nothing to record. Turn one on first.'); return; }
      await audio.prepareSounds([...new Set(notes.map((n) => mix[n.track]?.inst ?? 'piano'))]);
      const lead = 0.25;
      setExporting('Recording the parts…');
      const buf = await audio.renderOffline(lead + tl.msAt(q1) / 1000 + 4, () => {
        for (const n of notes) {
          const on = tl.msAt(n.startQ), off = tl.msAt(n.startQ + n.durQ);
          audio.scheduleNote(n.midi + tr, lead + on / 1000, ((off - on) / 1000) * 0.97, (mix[n.track]?.vol ?? 0.8) * 0.85, false, mix[n.track]?.inst ?? 'piano');
        }
        audio.drumsVolume = grooveVol;
        for (const e of grooveEvents(q0, q1)) audio.scheduleDrum(e.kind, lead + tl.msAt(e.q) / 1000, e.vel);
        if (metro) for (const b of beatsBetween(q0, q1)) audio.click(b.accent, false, lead * 1000 + tl.msAt(b.q));
      });
      const mixDown = finishMix(buf);
      const blob = await encodeMp3(mixDown, (f) => setExporting(`Making the MP3… ${Math.round(f * 100)}%`));
      const bars = from === 0 && to === score.measures.length - 1 ? '' : ` (bars ${from + 1}-${to + 1})`;
      const name = `${score.title.replace(/[^\w\- ()']+/g, ' ').replace(/\s+/g, ' ').trim() || 'score'}${bars}.mp3`;
      setExported(await saveBlob(blob, name));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setErr(e instanceof NeedsUpdate ? e.message : humanError(e, 'Making the MP3'));
    } finally { setExporting(''); }
  };

  // ---------- your take: what you played in practice, kept on this device until you close the score ----------
  interface TakeNote { midi: number; on: number; off: number; vel: number }
  const takeRec = useRef<{ notes: TakeNote[]; open: Map<number, TakeNote>; rec?: MediaRecorder; chunks: Blob[] } | null>(null);
  const [take, setTake] = useState<{ notes: TakeNote[]; durMs: number; url?: string } | null>(null);
  const [takePlaying, setTakePlaying] = useState<'' | 'notes' | 'audio'>('');
  const takeAudio = useRef<HTMLAudioElement | null>(null);
  const takeTimer = useRef(0);
  const startTake = () => {
    const t: NonNullable<typeof takeRec.current> = { notes: [], open: new Map(), chunks: [] };
    // with the microphone on (acoustic piano or singing), also keep the real sound of the take
    const st = mic.mediaStream;
    if (st && typeof MediaRecorder !== 'undefined') {
      try { const r = new MediaRecorder(st); r.ondataavailable = (e) => { if (e.data.size) t.chunks.push(e.data); }; r.start(500); t.rec = r; } catch { /* recording not supported */ }
    }
    takeRec.current = t;
  };
  const finishTake = () => {
    const t = takeRec.current;
    if (!t) return;
    takeRec.current = null;
    const now = performance.now();
    t.open.forEach((n) => (n.off = now));
    const notes = t.notes.filter((n) => n.off > n.on);
    const first = notes.length ? Math.min(...notes.map((n) => n.on)) : 0;
    const shifted = notes.map((n) => ({ ...n, on: n.on - first, off: n.off - first }));
    const durMs = shifted.length ? Math.max(...shifted.map((n) => n.off)) : 0;
    const keep = (url?: string) => { if (!shifted.length && !url) return; setTake((old) => { if (old?.url) URL.revokeObjectURL(old.url); return { notes: shifted, durMs, url }; }); };
    if (t.rec && t.rec.state !== 'inactive') {
      const r = t.rec;
      r.onstop = () => keep(t.chunks.length && shifted.length ? URL.createObjectURL(new Blob(t.chunks, { type: r.mimeType || 'audio/webm' })) : undefined);
      try { r.stop(); } catch { keep(); }
    } else keep();
  };
  const stopTakePlayback = () => { window.clearTimeout(takeTimer.current); takeAudio.current?.pause(); takeAudio.current = null; if (takePlaying === 'notes') audio.stopAll(); setTakePlaying(''); };
  const playTake = (how: 'notes' | 'audio') => {
    if (!take) return;
    stop(); stopTakePlayback();
    if (how === 'audio' && take.url) {
      const a = new Audio(take.url);
      takeAudio.current = a;
      a.onended = () => setTakePlaying('');
      void a.play();
    } else {
      audio.playNotes(take.notes.map((n) => ({ midi: n.midi, startMs: 150 + n.on, durMs: Math.max(80, n.off - n.on) })), 0.75);
      takeTimer.current = window.setTimeout(() => setTakePlaying(''), take.durMs + 1200);
    }
    setTakePlaying(how);
  };
  useEffect(() => () => { setTake((old) => { if (old?.url) URL.revokeObjectURL(old.url); return null; }); }, [score?.title]); // a new score starts with no take
  const fmtDur = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const takeBox = take && run !== 'practice' ? (
    <div className="take-box">
      <div className="card-head"><b>Your take</b><span className="muted small">{fmtDur(take.durMs)} · {take.notes.length} notes</span></div>
      <div className="row wrap">
        {takePlaying
          ? <button className="btn dark" onClick={stopTakePlayback}><Icon name="stop" size={14} /> Stop</button>
          : <>
              {take.url && <button className="btn dark" onClick={() => playTake('audio')}><Icon name="play" size={14} /> Hear your recording</button>}
              <button className={`btn ${take.url ? '' : 'dark'}`} onClick={() => playTake('notes')}><Icon name="play" size={14} /> {take.url ? 'Hear the notes' : 'Hear what you played'}</button>
            </>}
        <button className="btn" onClick={() => { stopTakePlayback(); setTake((old) => { if (old?.url) URL.revokeObjectURL(old.url); return null; }); }}>Delete</button>
      </div>
      <p className="muted small">Only on this device, until you close this score. Nothing is uploaded.</p>
    </div>
  ) : null;

  // ---------- practice ----------
  const pushFeed = (kind: Feedback['kind'], text: string) => { if (text) setFeed((f) => [{ kind, text, id: fid.current++ }, ...f].slice(0, 5)); };

  const practice = async () => {
    if (!score || !targets.size) return;
    if (isPhone() && !fm.focus) fm.enter();
    stop();
    if (sing) {
      try { await mic.start(); mic.settings.mode = 'voice'; } catch (e) { setErr(micHelp(e)); return; }
    }
    const b = buildPractice(score, { tracks: [...targets], fromMeasure: from, toMeasure: to, mode, voice: sing, octaveFree: sing, transpose: tr }, bpm);
    const tl = tlFor(b.startQ);
    if (!b.exercise.events.length) { setErr('Your part has no notes in these bars. Pick other bars or another part.'); return; }
    build.current = b;
    const s = new AssessmentSession(b.exercise, 60000 / tl.pulseMspq(b.startQ), (beat) => tl.msAt(b.startQ + beat));
    session.current = s;
    setMasteryTry(!sing && passedBefore(b.exercise.id)); aloneSaid.current = false;
    setReport(null); setFeed([]); setCursorIdx(0);
    s.begin();
    const others = playNotes.filter((n) => n.startQ >= b.startQ - 1e-9 && n.startQ < b.endQ && !targets.has(n.track));
    if (mode === 'wait') {
      view.current?.moveTo(b.srcQ[0]);
      setExpected(b.exercise.events[0].pitches);
      pushFeed('progress', `Play ${sing ? 'or sing ' : ''}the first ${b.exercise.events[0].pitches.length > 1 ? 'chord' : 'note'}. The score waits for you.`);
      setRun('practice');
      startTake();
      clock.current = null;
      force((x) => x + 1);
      return;
    }
    // timed: count-in, accompaniment, moving cursor
    const beatsBar = score.measures[from].beats;
    const mspq = tl.pulseMspq(b.startQ) * (4 / score.measures[from].beatType);
    const t0 = performance.now() + 200 + beatsBar * mspq;
    clock.current = { t0, tl, q0: b.startQ, q1: b.endQ };
    for (let i = 0; i < beatsBar; i++) {
      audio.click(i === 0, false, 200 + i * mspq);
      timers.current.push(window.setTimeout(() => setCount(String(beatsBar - i)), 200 + i * mspq));
    }
    timers.current.push(window.setTimeout(() => setCount(sing ? 'Sing!' : 'Play!'), 200 + beatsBar * mspq));
    timers.current.push(window.setTimeout(() => setCount(null), 200 + beatsBar * mspq + Math.max(600, mspq)));
    if (metro) scheduleClicks(b.startQ, b.endQ, t0, tl);
    if (accomp) { streamNotes(others, tl, t0, false); streamGroove(b.startQ, b.endQ, t0, tl); }
    followCursor();
    timers.current.push(window.setTimeout(() => s.listen(), 200 + beatsBar * mspq - Math.min(250, mspq / 2)));
    timers.current.push(window.setInterval(() => {
      if (s.state !== 'LISTENING') return;
      const nowMs = performance.now() - t0;
      const due = b.exercise.events.filter((e) => s.isOpen(tl.msAt(b.startQ + e.beat), nowMs)).flatMap((e) => e.pitches);
      setExpected(due.length ? due : null);
      latest.current.onFeedback(s.tick(nowMs));
    }, 40) as unknown as number);
    pushFeed('progress', `You'll hear ${beatsBar} clicks. Start ${sing ? 'singing' : 'playing'} right after the last one, with the moving cursor.`);
    setRun('practice');
    startTake();
  };

  const onFeedback = (fb: Feedback | null) => {
    const s = session.current, b = build.current;
    if (!fb || !s || !b || fb.kind === 'ignored' || (fb.kind === 'progress' && !fb.message)) { force((x) => x + 1); return; }
    pushFeed(fb.kind, fb.message);
    if (fb.kind === 'wrong') { setFix(true); window.clearTimeout(fixTimer.current); fixTimer.current = window.setTimeout(() => setFix(false), 2600); }
    if ((fb.kind === 'correct' || fb.kind === 'partial') && fb.eventIndex !== undefined) setRight((x) => ({ n: x.n + 1, ev: fb.eventIndex! }));
    if (mode === 'wait' && (fb.kind === 'correct' || fb.kind === 'partial') && fb.eventIndex !== undefined) {
      // play the other voices for this moment, then move the cursor on
      if (accomp && score) {
        const evQ = b.startQ + b.exercise.events[fb.eventIndex].beat;
        const nextQ = fb.eventIndex + 1 < b.exercise.events.length ? b.startQ + b.exercise.events[fb.eventIndex + 1].beat : b.endQ;
        const ctx = audio.ensure();
        const tl = tlFor(evQ);
        allNotes.filter((n) => n.startQ >= evQ - 1e-9 && n.startQ < nextQ - 1e-9 && !targets.has(n.track) && audible(n.track))
          .forEach((n) => audio.scheduleNote(n.midi + tr, ctx.currentTime + tl.msAt(n.startQ) / 1000, (tl.msAt(Math.min(n.startQ + n.durQ, nextQ + 0.5)) - tl.msAt(n.startQ)) / 1000, accVol(n.track), false, mix[n.track]?.inst ?? 'piano'));
      }
      const ni = s.currentIndex();
      if (ni >= 0) { view.current?.moveTo(b.srcQ[ni]); setExpected(b.exercise.events[ni].pitches); setCursorIdx(ni); }
    }
    if (fb.kind === 'restart') {
      timers.current.push(window.setTimeout(() => { s.restart(); s.begin(); if (mode === 'wait') { view.current?.moveTo(b.srcQ[0]); setCursorIdx(0); setExpected(b.exercise.events[0].pitches); } else practice(); force((x) => x + 1); }, 2200));
    }
    if (s.state === 'COMPLETED' && s.report) {
      const r = s.report;
      setReport(r);
      { const m = r.troubleMeasures?.[0]; const printed = m ? Number(score?.measures[from + m - 1]?.number) || from + m : undefined; noteTrouble(score?.title || 'your score', printed, r.passed); }
      if (r.passed) { setWin((w) => w + 1); markPassed(b.exercise.id); }
      setAloneDone(aloneSaid.current);
      finishTake();
      progress.logPractice(Math.round((performance.now() - (clock.current?.t0 ?? performance.now())) / 1000) || 30);
      bumpProgress();
      clearTimers();
      clock.current = null;
      setExpected(null);
      setRun('idle');
      if (loop && r.passed === false) pushFeed('progress', 'Loop is on: press Practice to go again.');
    }
    force((x) => x + 1);
  };
  latest.current = { onFeedback };

  useEffect(() => onLearnerNote((n) => {
    const tk = takeRec.current;
    if (tk) {
      if (n.on) {
        const note = { midi: n.midi, on: n.at, off: n.source === 'mic' ? n.at + 450 : 0, vel: n.velocity };
        tk.notes.push(note);
        if (n.source !== 'mic') { const prev = tk.open.get(n.midi); if (prev) prev.off = n.at; tk.open.set(n.midi, note); }
      } else { const o = tk.open.get(n.midi); if (o) { o.off = n.at; tk.open.delete(n.midi); } }
    }
    setHeld((h) => { const m = new Map(h); if (n.on) m.set(n.midi, 'played'); else m.delete(n.midi); return m; });
    if (n.source === 'mic') setTimeout(() => setHeld((h) => { const m = new Map(h); m.delete(n.midi); return m; }), 450);
    const s = session.current;
    if (!s || s.state !== 'LISTENING') return;
    const t0 = clock.current?.t0 ?? 0;
    const time = mode === 'wait' ? n.at : n.at - t0;
    if (!n.on) { s.noteOff(n.midi, time); return; }
    const fb = s.input({ midi: n.midi, time, source: n.source, confidence: n.confidence, velocity: n.velocity, cents: n.cents });
    if (fb.kind === 'correct' || fb.kind === 'partial' || fb.kind === 'progress') setHeld((h) => new Map(h).set(n.midi, fb.kind === 'partial' ? 'partial' : 'correct'));
    if (fb.kind === 'wrong' || fb.kind === 'restart') setHeld((h) => new Map(h).set(n.midi, 'wrong'));
    latest.current.onFeedback(fb);
  }), [mode]); // eslint-disable-line

  // color notes on the score
  const s = session.current, b = build.current;
  const results = s?.results();
  useEffect(() => {
    if (!view.current) return;
    const colors = new Map<string, string>();
    if (s && b && results) results.forEach((r, i) => { const c = STATUS_COLOR[r.status]; if (c) b.eventNotes[i].forEach((n) => colors.set(noteKey(n.srcStartQ, n.midi), c)); });
    view.current.color(colors);
  });

  // keyboard + hands for the practiced part
  const curIdx = s ? (mode === 'wait' ? Math.max(0, s.currentIndex()) : cursorIdx) : 0;
  // The guide hands play every staff of the piano part (so the other hand plays its accompaniment
  // while you practice one hand), and they also play during Listen.
  const hb = handBuild;
  const handIdx = (() => {
    if (!hb || !b || !s || mode !== 'wait') return 0;
    const ev = b.exercise.events[curIdx];
    if (!ev) return 0;
    const q = b.startQ + ev.beat - hb.startQ;
    let k = 0;
    hb.exercise.events.forEach((e, i) => { if (e.beat <= q + 1e-6) k = i; });
    return k;
  })();
  const aloneAt = b ? aloneFrom(b.exercise.events, b.exercise.timeSig) : -1;
  const alone = masteryTry && settings.hands && aloneAt >= 0 && run === 'practice' && !!s && s.state === 'LISTENING' && curIdx >= aloneAt;
  useEffect(() => { if (alone && !aloneSaid.current) { aloneSaid.current = true; pushFeed('progress', 'The last bars are yours. Play them alone.'); } }, [alone]); // eslint-disable-line
  const targetPitches = score ? [...score.notes.filter((n) => targets.has(n.track)).map((n) => n.midi + tr), ...(hb ? hb.exercise.events.flatMap((e) => e.pitches) : [])] : [];
  const lo = targetPitches.length ? Math.max(21, Math.floor((Math.min(...targetPitches) - 3) / 12) * 12) : 48;
  const hi = targetPitches.length ? Math.min(108, Math.ceil((Math.max(...targetPitches) + 3) / 12) * 12) : 84;
  const marks = new Map<number, KeyMark>();
  const curEv = s && b && s.state === 'LISTENING' && mode === 'wait' ? b.exercise.events[s.currentIndex()] : undefined;
  curEv?.pitches.forEach((p) => marks.set(p, 'target'));
  held.forEach((v, k) => marks.set(k, v));

  const pianoLike = !!score?.parts.some((p) => p.staves > 1);
  const roles = score?.tracks.filter((t) => t.role) ?? [];
  const pick = (keys: string[]) => setTargets(new Set(keys));
  const same = (keys: string[]) => keys.length === targets.size && keys.every((k) => targets.has(k));
  const staffKeys = (n: number) => score?.tracks.filter((t) => t.staff === n).map((t) => t.key) ?? [];
  const measOpts = score?.measures.map((m, i) => <option key={i} value={i}>{i + 1}{m.number !== String(i + 1) ? ` (bar ${m.number})` : ''}</option>);
  const input = sing ? 'Voice' : midiIn.devices.length ? 'MIDI' : mic.active ? 'Microphone' : 'Touch / keys';

  if (!score && market) {
    return <Market notice={marketNote} buyFirst={marketBuy} onClose={() => { setMarket(false); setMarketNote(''); setMarketBuy(undefined); }}
      onPreview={(it) => void openMarket(it, true)} onOpen={(it) => void openMarket(it, false)} onPdf={(it) => void marketPdf(it)} />;
  }
  if (!score) {
    return (
      <div className="page">
        <PageHead title="My Music" sub="Open a score, play it or sing it, and every note is checked." />
        {lib.length > 0 && (
          <div className="card lib-card">
            <div className="card-head"><b>Your library</b><span className="muted small">{lib.length} saved on this device</span></div>
            <div className="lib">{lib.map((it) => (
              <div key={it.id} className="lib-row">
                {naming?.id === it.id
                  ? <form className="rename-row" onSubmit={(e) => { e.preventDefault(); void rename(it, naming.text); }}>
                      <input autoFocus value={naming.text} onChange={(e) => setNaming({ id: it.id, text: e.target.value })} aria-label="New name" maxLength={120} />
                      <button className="btn dark" type="submit">Save</button>
                      <button className="btn" type="button" onClick={() => setNaming(null)}>Cancel</button>
                    </form>
                  : <>
                      <button className="link-row" onClick={() => { load(it.xml, false); curItem.current = it; }}><Icon name="note" size={15} /> <b>{it.title}</b> <span className="muted">{it.composer}</span></button>
                      <button className="btn icon" onClick={() => setNaming({ id: it.id, text: it.title })} aria-label={`Rename ${it.title}`} title="Rename"><Icon name="edit" size={15} /></button>
                      <button className="btn" onClick={() => deleteScore(it.id).then(() => listScores().then(setLib))} aria-label={`Remove ${it.title}`}>Remove</button>
                    </>}
              </div>))}
            </div>
          </div>
        )}
        {scan && <SheetScan onClose={() => setScan(false)} onDone={(x) => { setScan(false); load(x); }} />}
        {!scan && <div className="drop card" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
          <Icon name="doc" size={40} stroke={1.4} />
          <h2>Open your sheet music, or get one from the Marketplace</h2>
          <p className="muted">MusicXML from MuseScore, Sibelius, Finale, Dorico, Noteflight and others: <b>.musicxml</b>, <b>.xml</b> or compressed <b>.mxl</b>. Drop a file here or choose one, or scan a printed page or PDF.</p>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <button className="btn lime" onClick={() => { setMarketNote(''); setMarket(true); }}><Icon name="bag" size={15} /> Marketplace</button>
            <button className="btn dark" onClick={() => pickFile()}><Icon name="plus" size={15} /> Open MusicXML</button>
            <button className="btn dark" onClick={() => { if (!allowFeature(getAccount().ent, 'scan')) { openUpgrade('Scan printed sheet music with Pro'); return; } setScan(true); }}><Icon name="camera" size={15} /> Scan sheet music</button>
            <button className="btn" onClick={() => load(demoChoraleXml(), false)}>Try the SATB demo chorale</button>
          </div>
          {err && <p className="small tip">{err}</p>}
          <input ref={fileIn} type="file" accept=".musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        </div>}
        <SongShelf onOpen={openSong} />
      </div>
    );
  }

  const dock = (
      <div className={`dock has-more ${more ? 'more-open' : ''}`}>
        <button className={`dock-btn lime ${run === 'practice' ? 'live' : ''}`} onClick={run === 'practice' ? () => stop() : () => { if (settings.autoFocus && !fm.focus) fm.enter(); void practice(); }} disabled={!targets.size || !drawn} aria-label={run === 'practice' ? 'Stop practicing' : 'Practice'}><Icon name={run === 'practice' ? 'pause' : 'play'} size={18} /></button>
        <span className="dock-label">{run === 'practice' ? 'Stop' : 'Practice'}</span>
        <button className={`dock-btn dock-demo ${run === 'listen' || run === 'paused' ? 'on' : ''}`} onClick={run === 'listen' ? pause : run === 'paused' ? resume : () => { if (settings.autoFocus && settings.hands && settings.handsListen && !fm.focus) fm.enter(); listen(); }} disabled={!drawn && run !== 'listen' && run !== 'paused'} aria-label={run === 'listen' ? 'Pause' : run === 'paused' ? 'Resume' : 'Listen'}><Icon name={run === 'listen' ? 'pause' : run === 'paused' ? 'play' : 'wave'} size={17} /></button>
        <span className="dock-label">{!drawn ? 'Drawing…' : run === 'listen' ? 'Pause' : run === 'paused' ? 'Resume' : 'Listen'}</span>
        {(run === 'listen' || run === 'paused') && <button className="dock-btn sm dock-stop" onClick={() => stop()} aria-label="Stop"><Icon name="stop" size={14} /></button>}
        <span className="dock-sep" />
        <button className={`dock-btn ${more ? 'on' : ''}`} onClick={() => setMore(!more)} aria-expanded={more} aria-label="Tempo, bars, key, loop and click"><Icon name="sliders" size={16} /></button>
        <span className="dock-summary">{Math.round(bpm)} bpm · bars {from + 1}–{to + 1}{tr ? ` · ${tr > 0 ? '+' : ''}${tr}` : ''}{loop ? ' · loop' : ''}</span>
        <div className={`dock-more ${more ? 'open' : ''}`}>
        <div className="row"><div className="dock-group">
          {[50, 75, 100].map((p) => <button key={p} className={`dock-chip ${tempoPct === p ? 'on' : ''}`} disabled={busy} onClick={() => setTempoPct(p)}>{p}%</button>)}
          <input className="dock-range" type="range" min={20} max={150} step={5} value={tempoPct} disabled={busy} onChange={(e) => setTempoPct(+e.target.value)} aria-label="Tempo percent" />
          <span className="dock-label">{Math.round(bpm)} bpm</span>
        </div>
        </div><div className="row">
        <span className="dock-label">Bars</span>
        <Select className="dock-select" value={from} disabled={busy} onChange={(e) => { const v = +e.target.value; setFrom(v); if (to < v) setTo(v); }} aria-label="From measure">{measOpts}</Select>
        <span className="dock-label">to</span>
        <Select className="dock-select" value={to} disabled={busy} onChange={(e) => { const v = +e.target.value; setTo(v); if (from > v) setFrom(v); }} aria-label="To measure">{measOpts}</Select>
        </div><div className="row">
        <span className="dock-label">Key</span>
        <button className="dock-btn sm" disabled={busy || tr <= -12} onClick={() => setTr(tr - 1)} aria-label="Transpose down a semitone">−</button>
        <span className="dock-label keylabel" title="Transpose for playback, practice and the notation">{tr === 0 ? 'Written' : `${tr > 0 ? '+' : ''}${tr} · ${transposedKey(score.keyFifths, tr).replace(' major', '')}`}</span>
        <button className="dock-btn sm" disabled={busy || tr >= 12} onClick={() => setTr(tr + 1)} aria-label="Transpose up a semitone">+</button>
        </div><div className="row">
        <button className={`dock-btn ${loop ? 'on' : ''}`} onClick={() => setLoop(!loop)} aria-label="Loop"><Icon name="restart" size={16} /></button>
        <span className="dock-label">Loop</span>
        <button className={`dock-btn ${metro ? 'on' : ''}`} onClick={() => setMetro(!metro)} aria-label="Metronome"><Icon name="metro" size={16} /></button>
        <span className="dock-label">Click</span>
          </div>
        </div>
        <span className="dock-fill" />
        <span className="dock-status"><Icon name={sing || input === 'Microphone' ? 'mic' : input === 'MIDI' ? 'midi' : 'keys'} size={15} /> Input: {input}</span>
        {/* in full screen the bar above already has Exit, so no second close here */}
        {!fm.focus && <button className="dock-btn dock-fs" onClick={fm.toggle} aria-label="Full screen practice" title="Full screen practice"><Icon name="expand" size={16} /></button>}
      </div>
  );

  return (
    <div className={`page practice-root my-music ${fm.focus ? 'focus' : ''} ${fm.panel ? 'show-' + fm.panel : ''} ${fm.dockOpen ? 'dock-open' : ''}`}>
      {count && <div className={`count-in ${count.endsWith('!') ? 'go' : ''}`} role="status" aria-live="assertive">{count}</div>}
      {fm.focus && <FocusBar title={score.title} panel={fm.panel} onPanel={fm.togglePanel} onExit={fm.exit} infoLabel="Teacher" settingsLabel="Parts & mixer" settingsIcon="people" tools={<>
        <button className={`fbtn tool lime ${run === 'practice' ? 'live' : ''}`} onClick={run === 'practice' ? () => stop() : () => void practice()} disabled={!targets.size || !drawn} aria-label={run === 'practice' ? 'Stop practicing' : 'Practice'}><Icon name={run === 'practice' ? 'pause' : 'play'} size={16} /><span className="fl">{run === 'practice' ? 'Stop' : 'Practice'}</span></button>
        <button className={`fbtn tool ${run === 'listen' || run === 'paused' ? 'on' : ''}`} onClick={run === 'listen' ? pause : run === 'paused' ? resume : () => listen()} disabled={!drawn && run !== 'listen' && run !== 'paused'} aria-label={run === 'listen' ? 'Pause' : run === 'paused' ? 'Resume' : 'Listen'}><Icon name={run === 'listen' ? 'pause' : run === 'paused' ? 'play' : 'wave'} size={16} /><span className="fl">{run === 'listen' ? 'Pause' : run === 'paused' ? 'Resume' : 'Listen'}</span></button>
        {(run === 'listen' || run === 'paused') && <button className="fbtn tool" onClick={() => stop()} aria-label="Stop"><Icon name="stop" size={16} /><span className="fl">Stop</span></button>}
        <button className={`fbtn tool ${fm.dockOpen ? 'on' : ''}`} onClick={fm.toggleDock} aria-expanded={fm.dockOpen} aria-label="Options"><Icon name="sliders" size={16} /><span className="fl">Options</span></button>
      </>} />}
      {fm.focus && fm.rotateHint && <RotateHint onDismiss={fm.dismissRotate} />}
      <PageHead kicker={score.composer || 'Imported score'} title={score.title} stats={[
        ['Tempo', `${tempos.length > 1 ? `${Math.round(Math.min(...tempos) * tempoPct / 100)}–${Math.round(Math.max(...tempos) * tempoPct / 100)}` : Math.round(bpm)} bpm`],
        ['Time', `${score.timeSig[0]}/${score.timeSig[1]}`],
        ['Key', tr ? transposedKey(score.keyFifths, tr) : keyName(score.keyFifths)],
        ['Bars', score.measures.length],
        ['Parts', score.parts.length],
      ]}>
        {curItem.current && naming?.id !== curItem.current.id && <button className="icon-btn head-rename" onClick={() => setNaming({ id: curItem.current!.id, text: score.title })} aria-label="Rename this score" title="Rename"><Icon name="edit" size={15} /></button>}
        <button className="icon-btn head-close" onClick={closeScore} aria-label="Close this score" title="Close this score"><Icon name="close" size={16} /></button>
      </PageHead>
      {mctx && (
        <div className="market-strip">
          {mctx.preview
            ? <><span>Free preview: the first {mctx.item.preview_bars} bars of <b>{mctx.item.title}</b>.</span>
                <button className="btn lime" onClick={() => { setMarketBuy(mctx.item.id); closeScore(); }}>Buy it · {usd(mctx.item.price_usd_cents)}</button></>
            : <><span><b>{mctx.item.title}</b> is yours, from the marketplace.</span>
                <button className="btn" onClick={() => void marketPdf(mctx.item)}><Icon name="download" size={14} /> PDF</button></>}
          {marketNote && <small className="muted">{marketNote}</small>}
        </div>
      )}
      {curItem.current && naming?.id === curItem.current.id && (
        <form className="rename-row head" onSubmit={(e) => { e.preventDefault(); void rename(curItem.current!, naming.text); }}>
          <input autoFocus value={naming.text} onChange={(e) => setNaming({ id: naming.id, text: e.target.value })} aria-label="New name" maxLength={120} />
          <button className="btn dark" type="submit">Save</button>
          <button className="btn" type="button" onClick={() => setNaming(null)}>Cancel</button>
        </form>
      )}
      <div className="chip-row">
        <button className="chip" onClick={() => pickFile()}><Icon name="plus" size={13} /> Open another</button>
        <button className="chip" onClick={() => load(demoChoraleXml(), false)}>Demo chorale</button>
        <Select className="chip chip-select" value="" onChange={(e) => { if (e.target.value) openSong(e.target.value); }} aria-label="Open a song" placeholder="Songs…">
          {SONG_LEVELS.map((l) => <optgroup key={l} label={l}>{SONGS.filter((sg) => sg.level === l).map((sg) => <option key={sg.id} value={sg.id}>{sg.title}</option>)}</optgroup>)}
        </Select>
        {lib.slice(0, 4).map((it) => (
          <span key={it.id} className={`chip chip-x ${it.title === score.title ? 'on' : ''}`}>
            <button onClick={() => load(it.xml, false)}><Icon name="note" size={12} /> {it.title}</button>
            <button className="chip-del" onClick={() => deleteScore(it.id).then(() => listScores().then(setLib))} aria-label={`Remove ${it.title} from your library`} title="Remove from library"><Icon name="close" size={11} /></button>
          </span>
        ))}
        <button className="chip" onClick={() => void downloadMp3()} disabled={!!exporting} title="Download what Listen plays, with the sounds, parts and band you have on now"><Icon name="download" size={13} /> {exporting || 'Download MP3'}</button>
        <button className="chip" onClick={() => { stop(); setScore(null); }}>Library</button>
        <input ref={fileIn} type="file" accept=".musicxml,.xml,.mxl" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      </div>
      {!fm.focus && <div className="ex-toolbar mm-toolbar">{dock}</div>}
      {exported && <p className="small tip ok-tip"><Icon name="check" size={13} /> MP3 saved to {exported.where}.{exported.open && <> <button className="link-btn" onClick={exported.open}>Open</button></>} <button className="link-btn" onClick={() => setExported(null)}>Dismiss</button></p>}
      {(err || score.warnings.length > 0) && <p className="small tip">{err || score.warnings.join(' ')}</p>}
      <section className="play-grid">
        <div className="stage">
          <div className="card score-card">
            <div className="card-head">
              <b>Score</b>
              <span className="legend"><i className="lg correct" />correct <i className="lg partial" />timing/tuning <i className="lg wrong" />wrong</span>
              <div className="zoom"><button onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))} aria-label="Zoom out">−</button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} aria-label="Zoom in">+</button></div>
            </div>
            <ScoreView ref={view} onNoteTap={tapNote} xml={shownXml} zoom={zoom} transpose={tr} horizontal={fm.focus} onError={(m) => { setErr(m); setDrawn(true); }} onReady={() => setDrawn(true)} />
            {feed[0] && !report && <div key={feed[0].id} className={`latest fb ${feed[0].kind}`}><span className="ic">{icon(feed[0].kind)}</span>{feed[0].text}</div>}
          </div>
        </div>
        <aside className="side">
          <FloatHead title={fm.panel === 'settings' ? 'Parts & mixer' : 'Teacher'} onClose={fm.closePanel} />
          <div className="card panel-settings">
            <div className="card-head"><b>Your part</b><span className="muted small">Scored</span></div>
            <div className="row wrap">
              {pianoLike && <>
                <button className={`chip ${same(staffKeys(1)) ? 'on' : ''}`} onClick={() => pick(score.tracks.filter((t) => t.staff === 1).map((t) => t.key))}>Right hand</button>
                <button className={`chip ${same(staffKeys(2)) ? 'on' : ''}`} onClick={() => pick(score.tracks.filter((t) => t.staff === 2).map((t) => t.key))}>Left hand</button>
                <button className={`chip ${targets.size === score.tracks.length ? 'on' : ''}`} onClick={() => pick(score.tracks.map((t) => t.key))}>Both hands</button>
              </>}
              {roles.map((t) => <button key={t.key} className={`chip ${targets.size === 1 && targets.has(t.key) ? 'on' : ''}`} onClick={() => pick([t.key])}><i className="role-dot" style={{ background: ROLE_COLOR[t.role!] }} />{t.name}</button>)}
            </div>
            <div className="seg" style={{ marginTop: 10 }}>
              <button className={!sing ? 'on' : ''} onClick={() => setSing(false)}><Icon name="piano" size={13} /> Play</button>
              <button className={sing ? 'on' : ''} onClick={() => setSing(true)}><Icon name="mic" size={13} /> Sing<span className="beta-tag">Beta</span></button>
            </div>
            <div className="seg" style={{ marginTop: 8 }}>
              <button className={mode === 'wait' ? 'on' : ''} onClick={() => setMode('wait')}>Waits for me</button>
              <button className={mode === 'timed' ? 'on' : ''} onClick={() => setMode('timed')}>Keeps time</button>
            </div>
            <label className="check"><input type="checkbox" checked={accomp} onChange={(e) => setAccomp(e.target.checked)} /> Other parts play along</label>
            <div className="seg small-seg">
              <button className={!speakers ? 'on' : ''} onClick={() => setSettings({ outputMode: 'headphones' })}>Headphones</button>
              <button className={speakers ? 'on' : ''} onClick={() => setSettings({ outputMode: 'speakers' })}>Speakers</button>
            </div>
            <p className="muted small" style={{ margin: '6px 0 0' }}>{speakers ? 'Speakers: the microphone ignores the notes the app plays, and the play-along is a little quieter so your own playing stands out.' : 'Headphones: the play-along goes to your ears only.'}</p>
            <label className="check"><input type="checkbox" checked={followTempo} onChange={(e) => setFollowTempo(e.target.checked)} disabled={busy} /> Follow tempo changes in the score{tempos.length > 1 ? ` (${tempos.length} marks)` : ''}</label>
          </div>
          <div className="card mixer panel-settings">
            <div className="card-head"><b>Mixer</b><span className="muted small">mute · solo · volume</span></div>
            {score.tracks.map((t) => {
              const m: Mix = mix[t.key] ?? { mute: false, solo: false, vol: 0.8, inst: 'piano' };
              const set = (p: Partial<Mix>) => setMix((x) => ({ ...x, [t.key]: { ...m, ...p } }));
              return (
                <div key={t.key} className={`mix-row ${targets.has(t.key) ? 'mine' : ''}`}>
                  <i className="role-dot" style={{ background: t.role ? ROLE_COLOR[t.role] : '#8a8984' }} />
                  <span className="mix-name" title={`${t.partName}, staff ${t.staff}, voice ${t.voice}`}>{t.name}{targets.has(t.key) && <small> · you</small>}
                    <Select className="inst" value={m.inst} onChange={(e) => pickInst(e.target.value as Instrument, (inst) => set({ inst }))} aria-label={`Sound for ${t.name}`}>{INSTRUMENTS.map((i) => <option key={i.id} value={i.id}>{i.label}{i.plus && !canSounds ? ' (Pro)' : ''}</option>)}</Select>
                  </span>
                  <button className={`mini ${m.mute ? 'on' : ''}`} onClick={() => set({ mute: !m.mute })} aria-label={`Mute ${t.name}`}>M</button>
                  <button className={`mini ${m.solo ? 'on' : ''}`} onClick={() => set({ solo: !m.solo })} aria-label={`Solo ${t.name}`}>S</button>
                  <input type="range" min={0} max={1} step={0.05} value={m.vol} onChange={(e) => set({ vol: +e.target.value })} aria-label={`${t.name} volume`} />
                </div>
              );
            })}
            <div className="band-head"><b>Play-along band</b><span className="muted small">made from this score's harmony</span></div>
            {([['pad', 'Chords (pad)'], ['bass', 'Bass line'], ['melody', 'Melody guide']] as const).map(([k, label]) => {
              const key = BAND_KEYS[k];
              const m: Mix = mix[key] ?? { mute: false, solo: false, vol: 0.6, inst: 'strings' };
              const set = (p: Partial<Mix>) => setMix((x) => ({ ...x, [key]: { ...m, ...p } }));
              return (
                <div key={k} className={`mix-row band ${band[k] ? '' : 'off'}`}>
                  <input type="checkbox" checked={band[k]} onChange={(e) => setBand((b) => ({ ...b, [k]: e.target.checked }))} aria-label={`${label} on or off`} />
                  <span className="mix-name">{label}
                    <Select className="inst" value={m.inst} onChange={(e) => pickInst(e.target.value as Instrument, (inst) => set({ inst }))} aria-label={`Sound for ${label}`}>{INSTRUMENTS.map((i) => <option key={i.id} value={i.id}>{i.label}{i.plus && !canSounds ? ' (Pro)' : ''}</option>)}</Select>
                  </span>
                  <button className={`mini ${m.mute ? 'on' : ''}`} onClick={() => set({ mute: !m.mute })} aria-label={`Mute ${label}`}>M</button>
                  <button className={`mini ${m.solo ? 'on' : ''}`} onClick={() => set({ solo: !m.solo })} aria-label={`Solo ${label}`}>S</button>
                  <input type="range" min={0} max={1} step={0.05} value={m.vol} onChange={(e) => set({ vol: +e.target.value })} aria-label={`${label} volume`} />
                </div>
              );
            })}
            <div className="mix-row groove-row">
              <i className="role-dot" style={{ background: '#1f1f1d' }} />
              <span className="mix-name">Groove (drums)
                <Select className="inst" value={groove} onChange={(e) => setGroove(e.target.value as Groove)} aria-label="Groove style">
                  <option value="none">Off</option><option value="soft">Soft beat</option><option value="waltz">Waltz</option><option value="gentle6">Lilt (6/8)</option>
                </Select>
              </span>
              <span />
              <span />
              <input type="range" min={0} max={1} step={0.05} value={grooveVol} onChange={(e) => setGrooveVol(+e.target.value)} aria-label="Groove volume" />
            </div>
            <p className="muted small" style={{ margin: '4px 0 0' }}>Choose a sound for each part: the other instruments play along with you in Listen and in "Keeps time" practice. The groove plays in time modes only.</p>
          </div>
          {report
            ? <div className="panel-info"><ReportCard r={report} onRetry={practice} mastered={false} required={1} passes={report.passed ? 1 : 0} alone={aloneDone} />{takeBox}</div>
            : <div className="card feed panel-info" aria-live="polite">
                <div className="card-head"><b>Teacher</b><span className={`state-pill ${(s?.state ?? 'ready').toLowerCase()}`}>{run === 'listen' ? 'PLAYING' : (s?.state ?? 'READY').replace('_', '-')}</span></div>
                {feed.length === 0 && <p className="muted small">Choose your part, then press <b>Practice</b>. In "Waits for me" the score stops on each note until you play it on your keyboard (MIDI, microphone or touch), then moves on and the other parts answer. "Listen" plays the whole score.</p>}
                {feed.slice(1).map((f) => <div key={f.id} className={`fb ${f.kind}`}><span className="ic">{icon(f.kind)}</span>{f.text}</div>)}
                {takeBox}
              </div>}
        </aside>
      </section>
      <div className="kb-full">
        {sing ? (
          <div className="card roll-card">
            <div className="card-head"><b>Your voice</b><span className="muted small">Line = you, bars = your part</span></div>
            <PitchRoll octaveFree
              hold={() => (session.current && mode === 'wait' && session.current.state === 'LISTENING' ? build.current?.exercise.events[session.current.currentIndex()]?.pitches[0] ?? null : null)}
              targets={() => { const c = clock.current, bb = build.current; return c && bb && mode === 'timed' ? bb.exercise.events.map((e) => ({ midi: e.pitches[0], startMs: c.t0 + c.tl.msAt(bb.startQ + e.beat), endMs: c.t0 + c.tl.msAt(bb.startQ + e.beat + e.beats) - 40 })) : []; }} />
          </div>
        ) : (
          <KeyboardArea lo={lo} hi={hi} marks={marks} labels={settings.labels} baseHeight={170} scrollTo={curEv?.pitches[0] ?? targetPitches[0]}
            handsVisible={run !== 'listen' || settings.handsListen}
            extra={<button className={`kb-btn ${settings.handsListen ? 'on' : ''}`} onClick={() => setSettings({ handsListen: !settings.handsListen })} title="Show the hands playing while you listen"><Icon name="wave" size={13} /><span>Hands in Listen {settings.handsListen ? 'on' : 'off'}</span></button>}
            hands={hb ? {
              events: hb.exercise.events, exerciseId: hb.exercise.id,
              timeOf: (beat) => { const tl = clock.current?.tl ?? tlFor(hb.startQ); return (tl.msAt(hb.startQ + beat) - tl.msAt(hb.startQ)) / 1000; },
              timeKey: `${tempoPct}|${followTempo}|${hb.startQ}|${run}`,
              clock: () => { const c = clock.current; if (!c || !(run === 'listen' || (run === 'practice' && mode === 'timed'))) return null; return (performance.now() - c.t0 - (c.tl.msAt(hb.startQ) - c.tl.msAt(c.q0))) / 1000; },
              index: handIdx, active: busy, demo: !!s && run === 'practice' && s.state === 'LISTENING' && mode === 'wait', correction: fix && mode === 'wait' && run === 'practice', right, win, alone,
            } : undefined} />
        )}
      </div>
      {fm.focus && dock}
    </div>
  );
}

const INST_ICON: Partial<Record<Instrument, string>> = { violin: 'Violin', viola: 'Viola', cello: 'Cello', flute: 'Flute', strings: 'Strings', bass: 'Bass', choir: 'Choir' };
export function SongShelf({ onOpen }: { onOpen: (id: string) => void }) {
  const [lvl, setLvl] = useState<SongLevel | 'All'>('All');
  const [kind, setKind] = useState<'all' | 'classic' | 'original'>('all');
  const { ent } = useAccount();
  const list = SONGS.filter((sg) => (lvl === 'All' || sg.level === lvl) && (kind === 'all' || (kind === 'original') === !!sg.original));
  return (
    <div className="card">
      <div className="shelf-top">
        <div className="shelf-title"><b>Song library</b><small className="muted">{list.length} pieces, easiest first</small></div>
        <div className="shelf-filters">
          <Select value={lvl} aria-label="Level" onChange={(e) => setLvl(e.target.value as typeof lvl)}>
            {(['All', ...SONG_LEVELS] as const).map((l) => <option key={l} value={l}>{l === 'All' ? 'All levels' : l} ({l === 'All' ? SONGS.length : SONGS.filter((x) => x.level === l).length})</option>)}
          </Select>
          <Select value={kind} aria-label="Type" onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="all">Classics and originals</option><option value="classic">Classics</option><option value="original">Originals</option>
          </Select>
        </div>
      </div>
      {list.length === 0 && <p className="muted">No pieces match both filters. Try All levels.</p>}
      {SONG_LEVELS.filter((l) => list.some((x) => x.level === l)).map((l) => (
        <div key={l} className="shelf-level">
          <div className="shelf-head"><span className={`lvl ${l.toLowerCase()}`}>{l}</span><small className="muted">{LEVEL_HINT[l]}</small></div>
          <div className="song-grid">
            {list.filter((x) => x.level === l).map((sg) => (
              <button key={sg.id} className="song-card clean" onClick={() => onOpen(sg.id)}>
                {!allowSong(ent, sg) && <span className="pro-tag">Pro</span>}
                <b>{sg.title}</b>
                <small className="muted">{sg.original ? 'Auxa original' : sg.composer}</small>
                <span className="song-about">{sg.about}</span>
                <span className="song-with">With {[...new Set(Object.values(sg.colors).map((c) => INST_ICON[c!] ?? c))].slice(0, 3).join(', ') || 'piano'}{sg.groove !== 'none' ? ' and a beat' : ''}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
const LEVEL_HINT: Record<SongLevel, string> = {
  Beginner: 'C position, steps and simple rhythms, one bass note at a time.',
  Easy: 'One octave, dotted rhythms, waltz bass, first sharps and flats.',
  Intermediate: 'Eighth and sixteenth notes, other keys, Alberti and arpeggio bass.',
  Advanced: 'Fast runs, wide leaps, flat and sharp keys, full textures.',
};

// sections you have passed, kept on this device only (just ids, nothing you played)
const PASSED_KEY = 'auxa.passed.v1';
function passedBefore(id: string): boolean {
  try { return (JSON.parse(localStorage.getItem(PASSED_KEY) || '[]') as string[]).includes(id); } catch { return false; }
}
function markPassed(id: string) {
  try { const l = (JSON.parse(localStorage.getItem(PASSED_KEY) || '[]') as string[]).filter((x) => x !== id); l.push(id); localStorage.setItem(PASSED_KEY, JSON.stringify(l.slice(-200))); } catch { /* storage full or blocked */ }
}
