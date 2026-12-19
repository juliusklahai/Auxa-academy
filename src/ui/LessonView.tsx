import { useEffect, useMemo, useRef, useState } from 'react';
import { AssessmentSession, type Feedback } from '../assessment/session';
import { audio } from '../audio/engine';
import { beatToMs, clickBpm, effectiveBpm, feelBeat, metronomeClicks, msPerBeat } from '../audio/timing';
import { midiToName } from '../core/music';
import type { AssessmentReport, Exercise, Lesson, NoteStatus } from '../core/types';
import { onLearnerNote } from '../input/bus';
import { setExpected } from '../input/expect';
import { mic, micHelp } from '../input/mic';
import { midiIn } from '../input/midi';
import { KeyboardArea } from './KeyboardArea';
import { applyVoiceLevel, VOICE_LEVELS } from '../assessment/voiceLevels';
import { allowVoiceLevel, voiceLevelTier, TIER_NAME } from '../account/gate';
import { getAccount, openUpgrade } from '../account/store';
import { Icon } from './Icon';
import { Piano, type KeyMark } from './Piano';
import { aloneFrom, isMasteryAttempt } from '../hands3d/alone';
import { noteTrouble } from '../outside';
import { bumpProgress, progress, setSettings, useProgressVersion, useSettings } from './settings';
import { LightsStrip } from './LightsStrip';
import { Staff } from './Staff';
import { RhythmDemo } from './RhythmDemo';
import { MeterDemo, TempoDemo } from './PulseDemos';
import { EarDrill } from './EarDrill';
import { coachOn, say, stopSpeaking, useCoachSilent } from './voice';
import { demoFor } from '../curriculum/teachDemos';
import { pathOrder, reviewFor, STAGES, stageExercises, watchStep, type StageKey } from '../curriculum/stages';
import { lessonById } from '../curriculum/lessons';
import { witnessStart } from '../account/witness';
import { SyncNotice } from './SyncNotice';
import { MicFab } from './MicFab';
import { demoScript } from '../hands3d/demos';
import { TeachDemo, playDemo } from './TeachDemo';
import { LiveDemo, liveMs, playLive, stepScript } from './LiveDemo';
import { exerciseLine, hubLine, RESULT_LINES, stepLine } from '../curriculum/spoken';
import { VoiceHelp } from './VoiceHelp';
import { PitchRoll } from './PitchRoll';
import { carryFocus, isPhone, useFocusMode } from './focus';
import { RhythmTap } from './RhythmTap';
import { readPlace, writePlace } from './route';
import { FocusBar, FloatHead, RotateHint } from './FocusBar';

function rangeFor(pitches: number[]): [number, number] {
  if (!pitches.length) return [48, 84];
  const lo = Math.min(...pitches), hi = Math.max(...pitches);
  return [Math.min(48, Math.floor((lo - 2) / 12) * 12), Math.max(72, Math.ceil((hi + 2) / 12) * 12)];
}

export function Metric({ label, value, unit, big }: { label: string; value: React.ReactNode; unit?: string; big?: boolean }) {
  return <div className={`metric ${big ? 'big' : ''}`}><small>{label}</small><b>{value}{unit && <span className="unit">{unit}</span>}</b></div>;
}

const LEARN_KEY = 'maestro.learnSeen.v1';
const learnSeen = (id: string) => { try { return (JSON.parse(localStorage.getItem(LEARN_KEY) || '[]') as string[]).includes(id); } catch { return false; } };
const markLearn = (id: string) => { try { const a = JSON.parse(localStorage.getItem(LEARN_KEY) || '[]') as string[]; if (!a.includes(id)) localStorage.setItem(LEARN_KEY, JSON.stringify([...a, id])); } catch { /* storage off */ } };

/** Circle with a progress ring (0..1). */
function Ring({ value, done, size = 112, children }: { value: number; done?: boolean; size?: number; children?: React.ReactNode }) {
  const r = size / 2 - 6, c = 2 * Math.PI * r;
  return (
    <span className={`ring ${done ? 'done' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
        {value > 0.001 && <circle cx={size / 2} cy={size / 2} r={r} className="ring-bar" strokeDasharray={`${c * Math.max(0, Math.min(1, value))} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      </svg>
      <span className="ring-in">{children}</span>
    </span>
  );
}

const exProgress = (e: Exercise) => { const p = progress.ex(e.id); return { p, done: p.passes >= e.requiredPasses, value: p.passes >= e.requiredPasses ? 1 : Math.min(0.95, p.best / Math.max(1, e.passScore)) }; };

/** The lesson at a glance: one circle per step, the ring shows how far you are. */
const greeted = new Set<string>();

function LessonHub({ lesson, view, review, onLearn, onWatch, onExercise }: { lesson: Lesson; view: Lesson; review: Exercise | null; onLearn: () => void; onWatch: () => void; onExercise: (i: number) => void }) {
  useProgressVersion();
  const seen = learnSeen(lesson.id);
  const st = stageExercises(lesson);
  const at = (e: Exercise) => view.exercises.indexOf(e);
  const group = (list: Exercise[], none: string) => {
    if (!list.length) return { sub: none, value: 1, done: true, empty: true, go: undefined as undefined | (() => void) };
    const done = list.filter((e) => exProgress(e).done).length;
    const open = list.find((e) => !exProgress(e).done) ?? list[0];
    const value = list.reduce((t, e) => t + exProgress(e).value, 0) / list.length;
    const sub = done === list.length ? (list.length > 1 ? `All ${list.length} passed` : 'Passed') : list.length > 1 ? `${done} of ${list.length} passed` : open.title;
    return { sub, value, done: done === list.length, empty: false, go: () => onExercise(at(open)) };
  };
  const fresh = review ? progress.ex(review.id).passes > 0 && (progress.ex(review.id).reviewDue ?? 0) > Date.now() : true;
  const parts: Record<StageKey, { sub: string; value: number; done: boolean; empty?: boolean; go?: () => void }> = {
    review: review ? { sub: fresh ? 'Fresh in your mind' : review.title, value: fresh ? 1 : 0, done: fresh, go: () => onExercise(at(review)) } : { sub: 'Your first lesson', value: 1, done: true, empty: true },
    learn: { sub: `${lesson.teach.length} short steps`, value: seen ? 1 : 0, done: seen, go: onLearn },
    watch: { sub: 'See and hear it', value: seen ? 1 : 0, done: seen, go: onWatch },
    guided: group(st.guided, 'Nothing guided here'),
    own: group(st.own, 'Nothing extra here'),
    piece: group(st.piece, 'Pieces come next'),
    check: group(st.check, 'Nothing to check'),
  };
  const nodes = STAGES.map((g, i) => ({ ...g, n: i + 1, ...parts[g.key] }));
  const next = nodes.findIndex((n) => !n.done && n.go);
  // greet once when the lesson opens; coming back from an exercise (Exit) stays quiet
  useEffect(() => { if (greeted.has(lesson.id)) return; greeted.add(lesson.id); void say(hubLine(lesson)); return () => stopSpeaking(); }, [lesson.id]); // eslint-disable-line
  const passed = lesson.exercises.filter((e) => exProgress(e).done).length;
  const start = nodes[next >= 0 ? next : 1].go!;
  return (
    <section className="hub">
      <div className="hub-head">
        <small>Level {lesson.level} · {passed}/{lesson.exercises.length} passed</small>
        <h1>{lesson.title}</h1>
        <p>{lesson.summary}</p>
        <button className="btn lime hub-go" onClick={start}><Icon name="play" size={16} />{next < 0 ? 'Start again' : passed || seen ? 'Continue' : 'Start'}</button>
      </div>
      <div className="hub-path" role="list">
        {nodes.map((n, i) => (
          <button key={n.key} role="listitem" className={`hub-node ${i === next ? 'next' : ''} ${n.empty ? 'empty' : ''}`} onClick={n.go} disabled={!n.go}>
            <Ring value={n.value} done={n.done && !n.empty}>
              <span className="hub-title"><small className="hub-step">{n.n}</small>{n.title}</span>
              <span className="hub-icon"><Icon name={n.done && !n.empty ? 'check' : n.icon} size={22} /></span>
            </Ring>
            <span className={`hub-badge ${n.done && !n.empty ? 'done' : ''}`}><Icon name={n.done && !n.empty ? 'check' : n.icon} size={16} /></span>
            <span className="hub-label"><b>{n.n}. {n.title}</b><small className="hub-sub">{n.sub}</small></span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function LessonView({ lesson: base, onNextLesson, nextLocked, initialExercise: initial }: { lesson: Lesson; onNextLesson?: () => void; nextLocked?: boolean; initialExercise?: number }) {
  // the same seven stages in every lesson: a review from last time first, then the lesson's own exercises in path order
  const review = useMemo(() => reviewFor(base, lessonById, (id) => progress.dueReviews().includes(id)), [base.id]); // eslint-disable-line
  const lesson = useMemo(() => ({ ...base, exercises: pathOrder(base, review), reviewId: review?.id }), [base, review]);
  const initialExercise = initial === undefined ? undefined : lesson.exercises.indexOf(base.exercises[initial]);
  const [place0] = useState(() => (initialExercise === undefined ? readPlace(lesson.id) : null));
  const [phase, setPhase] = useState<'hub' | 'teach' | 'practice'>(place0?.phase ?? (initialExercise !== undefined ? 'practice' : 'hub'));
  const [step, setStep] = useState(place0?.step ?? 0);
  const [exIdx, setExIdx] = useState(place0?.ex ?? initialExercise ?? 0);
  const ex = lesson.exercises[exIdx] ?? lesson.exercises[0];
  useProgressVersion();
  const firstId = useRef(lesson.id);
  useEffect(() => {
    if (firstId.current === lesson.id) return; // first open: keep the restored place
    firstId.current = lesson.id;
    setPhase(initialExercise !== undefined ? 'practice' : 'hub'); setExIdx(initialExercise ?? 0); setStep(0);
  }, [lesson.id]); // eslint-disable-line
  useEffect(() => writePlace({ id: lesson.id, phase, ex: exIdx, step }), [lesson.id, phase, exIdx, step]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [phase, exIdx]);

  // compact step strip: back to the lesson, then a small ring per step
  const chips = (
    <div className="step-strip">
      <button className="strip-back" onClick={() => setPhase('hub')}><Icon name="back" size={15} />Lesson</button>
      <button className={`strip-node ${phase === 'teach' ? 'on' : ''}`} onClick={() => setPhase('teach')} title="Learn">
        <Ring value={learnSeen(lesson.id) ? 1 : 0} done={learnSeen(lesson.id)} size={34}><Icon name="play" size={13} /></Ring>
      </button>
      {lesson.exercises.map((e, i) => {
        const x = exProgress(e);
        return (
          <button key={e.id} className={`strip-node ${phase === 'practice' && i === exIdx ? 'on' : ''}`} onClick={() => { setExIdx(i); setPhase('practice'); }} title={e.title}>
            <Ring value={x.value} done={x.done} size={34}>{x.done ? <Icon name="check" size={13} /> : <span className="num">{i + 1}</span>}</Ring>
          </button>
        );
      })}
    </div>
  );

  // after the review comes Learn; after that the exercises in path order
  const nextEx = review && exIdx === 0 && !learnSeen(lesson.id) ? () => { setStep(0); setPhase('teach'); } : exIdx < lesson.exercises.length - 1 ? () => setExIdx(exIdx + 1) : onNextLesson;
  return (
    <div className="page lesson">
      {phase !== 'teach' && <SyncNotice />}
      {phase === 'hub'
        ? <LessonHub lesson={base} view={lesson} review={review} onLearn={() => { setStep(0); setPhase('teach'); }} onWatch={() => { setStep(watchStep(base, (i) => base.teach[i]?.demo ?? demoFor(base.id, i))); setPhase('teach'); }} onExercise={(i) => { setExIdx(i); setPhase('practice'); }} />
        : phase === 'teach'
          ? <TeachPanel lesson={lesson} step={step} setStep={setStep} onDone={() => { markLearn(lesson.id); setExIdx(review ? 1 : 0); setPhase('practice'); }} chips={chips} />
          : ex.drill
            ? <DrillPanel key={ex.id} lesson={lesson} exercise={ex} index={exIdx} chips={chips} onNext={nextEx} />
            : <PracticePanel key={ex.id} lesson={lesson} exercise={ex} index={exIdx} chips={chips} onExit={() => setPhase('hub')} onNext={nextEx} nextLocked={exIdx === lesson.exercises.length - 1 && !!nextLocked} />}
    </div>
  );
}

/** Review from last time, or where this exercise sits in the lesson */
const kickerFor = (l: Lesson, e: Exercise, i: number) => (l.reviewId === e.id ? 'Review from last time' : `Exercise ${l.reviewId ? i : i + 1} of ${l.exercises.length - (l.reviewId ? 1 : 0)}`);

/** A tidy heading: what this is, its goal and a few small numbers. */
function ExHead({ kicker, title, goal, stats, actions }: { kicker: string; title: string; goal?: string; stats?: [string, string][]; actions?: React.ReactNode }) {
  return (
    <section className={`ex-head ${actions ? 'with-actions' : ''}`}>
      <small>{kicker}</small>
      {actions ? <div className="ex-title-row"><h2>{title}</h2><div className="ex-actions">{actions}</div></div> : <h2>{title}</h2>}
      {goal && <p>{goal}</p>}
      {stats && <div className="ex-stats">{stats.map(([k, v]) => <span key={k}><i>{k}</i>{v}</span>)}</div>}
    </section>
  );
}

function DrillPanel({ lesson, exercise, index, chips, onNext }: { lesson: Lesson; exercise: Exercise; index: number; chips: React.ReactNode; onNext?: () => void }) {
  useProgressVersion();
  const p = progress.ex(exercise.id);
  return (
    <>
      {chips}
      <ExHead kicker={kickerFor(lesson, exercise, index)} title={exercise.title} goal={exercise.objective} stats={[['Best', `${Math.round(p.best)}%`], ['Pass', `${exercise.passScore}%`]]} />
      <EarDrill exercise={exercise} onNext={onNext} />
    </>
  );
}

function TeachPanel({ lesson, step, setStep, onDone, chips }: { lesson: Lesson; step: number; setStep: (n: number) => void; onDone: () => void; chips: React.ReactNode }) {
  const s = lesson.teach[step];
  const settings = useSettings();
  const [demo, setDemo] = useState<Set<number>>(new Set());
  const seq = s.seq ?? (s.compare ? s.compare[s.compare.length - 1].seq : undefined);
  const show = s.show ?? s.play ?? (seq ? [...new Set(seq.slice(0, 1).flat())] : []);
  const [lo, hi] = rangeFor([...show, ...(s.play ?? []), ...(seq ?? []).flat()]);
  const marks = new Map<number, KeyMark>(show.map((m) => [m, 'show']));
  demo.forEach((m) => marks.set(m, 'demo'));
  useEffect(() => {
    setExpected(null);
    audio.onAppNote = (m, on) => setDemo((d) => { const n = new Set(d); if (on) n.add(m); else n.delete(m); return n; });
    return () => { audio.onAppNote = null; audio.stopAll(); };
  }, []);
  const beatsOf = (q: number[][]) => s.seqBeats ?? (q.some((c) => c.length > 1) ? 2 : 1);
  const playSeq = (q: number[][]) => {
    audio.stopAll();
    const b = beatsOf(q) * 480;
    audio.playNotes(q.flatMap((c, i) => c.map((m) => ({ midi: m, startMs: i * b, durMs: b * 0.94 }))));
  };
  const demoId = (lesson.teach[step]?.demo as ReturnType<typeof demoFor>) ?? demoFor(lesson.id, step);
  // a step with notes to play is played out live: keys, hand, staff and sound on one clock
  const live = useMemo(() => (demoId && !seq && !s.play ? null : stepScript(s, seq ?? null, seq ? beatsOf(seq) : 1, `${lesson.id}:${step}`)), [lesson.id, step]); // eslint-disable-line
  const [liveIdx, setLiveIdx] = useState(-1);
  // on a phone the page is taller than the screen: when the example plays, bring the staff, the keyboard and
  // the hand into view together, above the dock
  const staffCard = useRef<HTMLDivElement>(null);
  const keysCard = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const showExample = () => {
    const k = keysCard.current, d = dockRef.current, st = staffCard.current;
    if (!k || !d || !st) return;
    const over = k.getBoundingClientRect().bottom - (d.getBoundingClientRect().top - 8);
    if (over <= 0) return;
    const room = st.getBoundingClientRect().top - 64; // never past the top of the staff card
    window.scrollBy({ top: Math.min(over, Math.max(0, room)), behavior: 'smooth' });
  };
  const [restart, setRestart] = useState(0);
  // animated demos (rhythm on the staff, tempo pulses, meter beats) start from one play counter
  const [demoKey, setDemoKey] = useState(0);
  const hasPulse = !!(s.rhythm || s.tempos || s.meters);
  useEffect(() => { setDemoKey(0); }, [step]);
  // the demonstration runs while the coach explains, so it should be in view from the start
  useEffect(() => { if (!live) return; const t = window.setTimeout(showExample, 450); return () => clearTimeout(t); }, [step]); // eslint-disable-line
  const play = () => {
    if (hasPulse) { setDemoKey((k) => k + 1); return; }
    if (demoId && !seq && !s.play) { setRestart((n) => n + 1); return playDemo(demoId); }
    if (live) { setRestart((n) => n + 1); showExample(); return playLive(live); }
    if (seq) return playSeq(seq);
    if (!s.play) return;
    audio.stopAll();
    audio.playNotes(s.play.map((m, i) => ({ midi: m, startMs: s.sequential ? i * 550 : 0, durMs: s.sequential ? 500 : 1500 })));
  };
  // voice coach: read the step, then play its example, every time a step opens
  const [voiceOn, setVoiceOn] = useState(coachOn());
  // with the coach speaking, the step's text is optional ("Read" shows it); without a voice it is always there
  const silent = useCoachSilent();
  const listenOnly = voiceOn && !silent;
  const textOpen = !!settings.teachText;
  const showText = !listenOnly || textOpen;
  // when the coach and the example have finished, the next button pulses (and scrolls into view) so it's
  // clear what to do next
  const [nudge, setNudge] = useState(false);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const exampleMs = live ? liveMs(live) : seq ? seq.length * 600 : s.play ? (s.sequential ? s.play.length * 550 : 1500) : demoId || hasPulse ? 4000 : 0;
  // Replay: read the step again (even with the coach switched off) and play its example again
  const [replays, setReplays] = useState(0);
  const forced = useRef(false);
  useEffect(() => {
    let live = true;
    let t = 0;
    const ready = (ms: number) => { t = window.setTimeout(() => { if (live) setNudge(true); }, ms); };
    setNudge(false);
    const speak = voiceOn || forced.current;
    forced.current = false;
    if (speak) {
      const text = stepLine(lesson, step);
      void say(text, { force: true }).then(() => {
        if (!live) return;
        if (seq || s.play || demoId || hasPulse) window.setTimeout(() => { if (live) play(); }, 250);
        ready(250 + exampleMs + 700);
      });
    } else ready(5000);
    return () => { live = false; clearTimeout(t); stopSpeaking(); };
  }, [step, voiceOn, replays]); // eslint-disable-line
  useEffect(() => {
    const b = nextBtn.current;
    if (!nudge || !b) return;
    const r = b.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) b.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [nudge]);
  const seqShow = s.sequential ? (s.play ?? show) : show;
  const staffEvents = useMemo(() => {
    if (seq) { const b = beatsOf(seq); return seq.slice(0, 8).map((c, i) => ({ pitches: c, beat: i * b, beats: b })); }
    // notes stack as one chord only when they are a real chord; neighbors (D E F G) read left to right
    const sorted = [...show].sort((x, y) => x - y);
    const chord = sorted.length > 1 && sorted.every((m, i) => i === 0 || m - sorted[i - 1] >= 3);
    const inRow = s.sequential || show.length > 4 || !chord;
    const notes = inRow ? (s.sequential ? seqShow : sorted).slice(0, 8) : show;
    return inRow ? notes.map((m, i) => ({ pitches: [m], beat: i, beats: 1 })) : [{ pitches: notes, beat: 0, beats: 4 }];
  }, [step]); // eslint-disable-line
  const allStaff = staffEvents.flatMap((e) => e.pitches);
  const allStaffNotes = staffEvents.length > 0 && allStaff.length > 0;
  const grand = allStaff.some((m) => m < 57) && allStaff.some((m) => m > 64);
  const clef = allStaff.length && Math.max(...allStaff) < 60 ? 'bass' : 'treble';
  const paras = s.body.split(/\n\n+/);
  return (
    <>
      {chips}
      {/* the coach reads each step aloud, so the text waits behind "Read" and the staff and keyboard get the room */}
      <ExHead kicker={`Learn · step ${step + 1} of ${lesson.teach.length}`} title={s.title} actions={<>
        <button className="coach-btn replay" onClick={() => { forced.current = true; setReplays((n) => n + 1); }} aria-label="Replay this step" title="Hear this step again"><Icon name="restart" size={17} /></button>
        <button className={`coach-btn ${voiceOn ? 'on' : ''}`} onClick={() => { const v = !voiceOn; setVoiceOn(v); setSettings({ coachVoice: v }); if (!v) stopSpeaking(); }} aria-label={voiceOn ? 'Voice coach on' : 'Voice coach off'} title={voiceOn ? 'Voice coach is reading this aloud. Tap to mute.' : 'Turn on the voice coach'}><Icon name={voiceOn ? 'speaker' : 'mute'} size={17} /></button>
        {listenOnly && <button className={`coach-btn read ${textOpen ? 'on' : ''}`} onClick={() => setSettings({ teachText: !textOpen })} aria-pressed={textOpen} aria-label={textOpen ? 'Hide the text' : 'Read the text'} title={textOpen ? 'Hide the text' : 'Read this step'}><Icon name="doc" size={17} /></button>}
      </>} />
      {voiceOn && <VoiceHelp />}
      <section className={`teach-grid ${showText || s.compare ? '' : 'no-text'}`}>
        {(showText || s.compare) && (
          <div className="card teach-card">
            {showText && <>
              {paras.map((p, i) => <p key={i}>{p}</p>)}
              {s.tips && <ul className="teach-tips">{s.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>}
            </>}
            {s.compare && (
              <div className="teach-compare">
                {s.compare.map((c, i) => <button key={i} className={`btn ${i === s.compare!.length - 1 ? 'lime' : ''}`} onClick={() => playSeq(c.seq)}><Icon name="play" size={14} />{c.label}</button>)}
              </div>
            )}
          </div>
        )}
        <div ref={staffCard} className="card staff-card">
          <div className="card-head"><b>{s.tempos ? 'How fast' : s.meters ? 'Strong and weak beats' : demoId && !allStaffNotes ? 'Demonstration' : 'On the staff'}</b></div>
          {s.rhythm ? <RhythmDemo key={step} demo={s.rhythm} playKey={demoKey} />
            : s.tempos ? <TempoDemo key={step} words={s.tempos} playKey={demoKey} />
            : s.meters ? <MeterDemo key={step} meters={s.meters} playKey={demoKey} />
            : staffEvents.length > 0 && allStaff.length > 0
            ? <Staff events={staffEvents} clef={clef} grand={grand} timeSig={[4, 4]} highContrast={settings.highContrast} measureWidth={staffEvents.length > 1 ? 210 : 160} showTime={false} height={grand ? 260 : undefined}
                current={live && liveIdx >= 0 && liveIdx < staffEvents.length && live.events.length === Math.max(staffEvents.length, live.events.length) ? liveIdx : undefined} />
            : demoId ? <div className="demo-note"><b>Watch the hands</b><p>{demoScript(demoId).caption}</p><button className="btn" onClick={play}><Icon name="play" size={14} />Play it with sound</button></div>
            : <p className="muted">This step is about listening and thinking. No notation needed.</p>}
        </div>
      </section>
      <section ref={keysCard} className="card keys-card">
        {demoId && !seq && !s.play ? <TeachDemo id={demoId} restart={restart} caption={showText} />
          : live ? <LiveDemo key={live.key} script={live} restart={restart} onIndex={setLiveIdx} />
          : <Piano lo={lo} hi={hi} marks={marks} labels={settings.labels} scrollTo={show[0]} />}
      </section>
      <div ref={dockRef} className="dock teach-dock">
        <button className="dock-btn lime" onClick={play} disabled={!s.play && !seq && !demoId && !hasPulse} aria-label="Hear it"><Icon name="play" size={18} /></button>
        <span className="dock-label">Hear it</span>
        <span className="dock-sep" />
        <div className="dock-steps">
          {lesson.teach.map((t, i) => <button key={i} className={`dot-btn ${i === step ? 'on' : i < step ? 'done' : ''}`} onClick={() => setStep(i)} aria-label={`Step ${i + 1}: ${t.title}`}>{i + 1}</button>)}
        </div>
        <span className="dock-fill" />
        {step > 0 && <button className="dock-text" onClick={() => setStep(step - 1)} aria-label="Back a step"><Icon name="back" size={16} /><span className="dock-back-word"> Back</span></button>}
        {step < lesson.teach.length - 1
          ? <button ref={nextBtn} className={`dock-text light ${nudge ? 'nudge' : ''}`} onClick={() => setStep(step + 1)}>Next step</button>
          : <button ref={nextBtn} className={`dock-text lime ${nudge ? 'nudge' : ''}`} onClick={onDone}>Start practicing</button>}
      </div>
    </>
  );
}

interface FeedItem { kind: Feedback['kind']; text: string; id: number }

function PracticePanel({ lesson, exercise: base, index, chips, onNext, nextLocked, onExit }: { lesson: Lesson; exercise: Exercise; index: number; chips: React.ReactNode; onNext?: () => void; nextLocked?: boolean; onExit?: () => void }) {
  const settings = useSettings();
  const fm = useFocusMode(onExit);
  // phones: lessons open full screen and sideways (Android turns the screen only in full screen)
  useEffect(() => { if (isPhone()) fm.enter(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tempoPct, setTempoPct] = useState(100);
  const [metroOn, setMetroOn] = useState(base.mode === 'timed');
  const exercise = useMemo<Exercise>(() => { const e = applyVoiceLevel(base, allowVoiceLevel(getAccount().ent, settings.voiceLevel) ? settings.voiceLevel : 'easy'); return settings.mistakePolicy === 'pause' ? { ...e, maxConsecutiveMistakes: 99 } : e; }, [base, settings.mistakePolicy, settings.voiceLevel]);
  const bpm = effectiveBpm(exercise.tempo, tempoPct);
  const [prep, setPrep] = useState(false);
  useEffect(() => setPrep(false), [exercise.id]);
  const session = useRef<AssessmentSession>(new AssessmentSession(exercise, bpm));
  const t0 = useRef(0);
  const clock = useRef<{ t0: number; mspb: number } | null>(null);
  const playhead = useRef<number | null>(null);
  const [, force] = useState(0);
  const rerender = () => force((x) => x + 1);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [held, setHeld] = useState<Map<number, KeyMark>>(new Map());
  const [demoKeys, setDemoKeys] = useState<Set<number>>(new Set());
  const [demoIdx, setDemoIdx] = useState<number | null>(null);
  /** by-ear demo: sound only, no glowing keys, hands or moving notes */
  const earDemo = useRef(false);
  const [timedIdx, setTimedIdx] = useState(0);
  const [fix, setFix] = useState(false);
  // the guide hands' feelings: a correct note makes its fingertips glow, a pass makes them celebrate
  const [right, setRight] = useState({ n: 0, ev: 0 });
  const [win, setWin] = useState(0);
  // the signature moment: on the attempt that can master it, you play the last bars alone
  const [masteryTry, setMasteryTry] = useState(false);
  const aloneSaid = useRef(false);
  const [aloneDone, setAloneDone] = useState(false);
  const aloneAt = useMemo(() => aloneFrom(exercise.events, exercise.timeSig), [exercise]);
  const fixTimer = useRef(0);
  const [report, setReport] = useState<AssessmentReport | null>(null);
  // voice coach: what this exercise asks, and how it went
  useEffect(() => {
    void say(exerciseLine(base));
    return () => stopSpeaking();
  }, [base.id]); // eslint-disable-line
  useEffect(() => {
    if (!report) return;
    void say(report.passed ? (index < lesson.exercises.length - 1 ? RESULT_LINES.passedMore : RESULT_LINES.passedLast) : RESULT_LINES.tryAgain);
  }, [report]); // eslint-disable-line
  const [beatFlash, setBeatFlash] = useState(-1);
  // the count-in, big over the music: 4, 3, 2, 1, Play!
  const [count, setCount] = useState<string | null>(null);
  const [nice, setNice] = useState<{ id: number; text: string } | null>(null);
  const streak = useRef(0);
  const timers = useRef<number[]>([]);
  const starts = useRef(0);
  const fid = useRef(0);
  const s = session.current;
  const latest = useRef<{ handleFeedback: (fb: Feedback | null) => void; finishIfDone: () => void; start: (fresh?: boolean) => void; playBacking: (a: number, b: number, at?: number) => void }>(null!);

  const pushFeed = (kind: Feedback['kind'], text: string) => {
    if (!text) return;
    setFeed((f) => [{ kind, text, id: fid.current++ }, ...f].slice(0, 5));
  };
  const clearTimers = () => { timers.current.forEach((t) => { clearTimeout(t); clearInterval(t); }); timers.current = []; setCount(null); };
  const stopClock = () => { clock.current = null; playhead.current = null; };
  /** Play-along: the app plays the backing notes in [fromBeat, toBeat) starting atMs from now. */
  const playBacking = (fromBeat: number, toBeat: number, atMs = 0) => {
    const bk = exercise.backing;
    if (!bk?.length) return;
    const mspb = msPerBeat(bpm);
    const ctx = audio.ensure();
    const base = ctx.currentTime + 0.03 + atMs / 1000;
    for (const n of bk) {
      if (n.beat < fromBeat - 1e-6 || n.beat >= toBeat - 1e-6) continue;
      const off = (n.beat - fromBeat) * mspb;
      audio.scheduleNote(n.midi, base + off / 1000, (n.beats * mspb * 0.94) / 1000, n.vel ?? (n.line === 'melody' ? 0.56 : 0.36), false, 'piano', n.line === 'melody' ? 'guide' : 'band');
      if (n.line === 'melody') {
        timers.current.push(window.setTimeout(() => audio.onAppNote?.(n.midi, true), atMs + off + 30));
        timers.current.push(window.setTimeout(() => audio.onAppNote?.(n.midi, false), atMs + off + n.beats * mspb * 0.9));
      }
    }
  };

  // playhead clock (rAF): beats since exercise start
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const c = clock.current;
      playhead.current = c ? (performance.now() - c.t0) / c.mspb : null;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const reported = useRef<AssessmentReport | null>(null);
  const finishIfDone = () => {
    const cur = session.current;
    if (cur.state === 'COMPLETED' && cur.report && reported.current !== cur.report) {
      reported.current = cur.report;
      clearTimers();
      stopClock();
      setExpected(null);
      const r = { ...cur.report };
      if (settings.mistakePolicy === 'pause') { r.passed = false; r.advice = ['Supported mode is for learning. Switch to Challenge mode in Setup to earn mastery.', ...r.advice]; }
      progress.record(r);
      noteTrouble(exercise.title, r.troubleMeasures?.[0], r.passed);
      progress.logPractice(Math.round((performance.now() - t0.current) / 1000));
      bumpProgress();
      setReport(r);
      if (r.passed) setWin((w) => w + 1);
      setAloneDone(aloneSaid.current);
    }
  };

  const handleFeedback = (fb: Feedback | null) => {
    if (!fb || fb.kind === 'ignored' || (fb.kind === 'progress' && !fb.message)) return;
    if ((fb.kind === 'correct' || fb.kind === 'partial') && fb.eventIndex !== undefined) setRight((x) => ({ n: x.n + 1, ev: fb.eventIndex! }));
    if (fb.kind === 'correct') {
      streak.current++;
      const words = ['Nice', 'Good', 'Steady', 'Yes', 'Lovely'];
      setNice({ id: Date.now(), text: streak.current >= 5 ? `${streak.current} in a row` : words[streak.current % words.length] });
    } else if (fb.kind === 'wrong' || fb.kind === 'restart') {
      streak.current = 0;
      if (fb.kind === 'wrong') { setFix(true); if (fixTimer.current) clearTimeout(fixTimer.current); fixTimer.current = window.setTimeout(() => setFix(false), 2600); }
    }
    pushFeed(fb.kind, fb.message);
    if (fb.kind === 'restart') {
      clearTimers();
      stopClock();
      timers.current.push(window.setTimeout(() => {
        session.current.restart();
        rerender();
        if (exercise.mode === 'wait') latest.current.start(false);
      }, 2200));
    }
    finishIfDone();
    rerender();
  };

  useEffect(() => {
    const off = onLearnerNote((n) => {
      const clearLater = (ms: number) => window.setTimeout(() => setHeld((x) => { if (x.get(n.midi) === 'played' || !n.on || n.source === 'mic') { const y = new Map(x); y.delete(n.midi); return y; } return x; }), ms);
      if (n.on) setHeld((h) => new Map(h).set(n.midi, 'played'));
      if (!n.on || n.source === 'mic') clearLater(n.source === 'mic' ? 550 : 450);
      const cur = session.current;
      if (cur.state !== 'LISTENING') return;
      const time = n.at - t0.current;
      if (!n.on) { cur.noteOff(n.midi, time); return; }
      const before = cur.currentIndex();
      const fb = cur.input({ midi: n.midi, time, source: n.source, confidence: n.confidence, velocity: n.velocity });
      const after = cur.currentIndex();
      if (cur.exercise.mode === 'wait' && before >= 0 && after !== before) {
        const evs = cur.exercise.events;
        latest.current.playBacking(evs[before].beat, after >= 0 ? evs[after].beat : Infinity);
      }
      if (fb.kind === 'correct' || fb.kind === 'partial' || fb.kind === 'progress') setHeld((h) => new Map(h).set(n.midi, fb.kind === 'partial' ? 'partial' : 'correct'));
      if (fb.kind === 'wrong' || fb.kind === 'restart') setHeld((h) => new Map(h).set(n.midi, 'wrong'));
      latest.current.handleFeedback(fb);
    });
    audio.onAppNote = (m, on) => { if (earDemo.current) return; setDemoKeys((d) => { const x = new Set(d); if (on) x.add(m); else x.delete(m); return x; }); }
    if (exercise.voice) mic.settings.mode = 'voice';
    return () => { off(); clearTimers(); audio.onAppNote = null; audio.stopAll(); setExpected(null); mic.settings.mode = settings.micMode; };
  }, []); // eslint-disable-line

  // leaving full screen (Exit / X / Esc) stops a demo or attempt: nothing keeps playing underneath
  const wasFocus = useRef(fm.focus);
  useEffect(() => {
    if (wasFocus.current && !fm.focus) {
      clearTimers(); audio.stopAll(); stopClock(); setDemoIdx(null); setExpected(null); earDemo.current = false;
      const st = session.current.state;
      if (st === 'LISTENING' || st === 'COUNT_IN') { session.current = new AssessmentSession(exercise, bpm); rerender(); }
    }
    wasFocus.current = fm.focus;
  }, [fm.focus]); // eslint-disable-line
  const [micErr, setMicErr] = useState('');
  const start = (fresh = true) => {
    if (isPhone() && !fm.focus) fm.enter();
    if (exercise.voice && !mic.active) {
      mic.start().then(() => { mic.settings.mode = 'voice'; setMicErr(''); latest.current.start(fresh); }).catch((e) => setMicErr(micHelp(e)));
      return;
    }
    if (exercise.voice) mic.settings.mode = 'voice';
    clearTimers();
    audio.stopAll();
    setReport(null);
    setDemoIdx(null);
    streak.current = 0;
    { const ep = progress.ex(exercise.id); setMasteryTry(!exercise.voice && isMasteryAttempt(ep.passes, exercise.requiredPasses, ep.attempts.length)); aloneSaid.current = false; }
    if (fresh || session.current.state === 'COMPLETED') {
      session.current = new AssessmentSession(exercise, bpm);
      setFeed([]);
    }
    const cur = session.current;
    cur.begin();
    witnessStart(exercise.id); // the server's clock starts for this attempt
    audio.ensure();
    if (exercise.mode === 'wait') {
      t0.current = performance.now();
      stopClock();
      pushFeed('progress', exercise.backing?.length ? `Attempt ${cur.attempt}: the band plays; you play only the glowing notes. Take your time, it waits for you.` : `Attempt ${cur.attempt}: play the glowing note${exercise.events[0]?.pitches.length > 1 ? 's together' : ''}. Take your time.`);
      const first = exercise.events.find((e) => e.pitches.length);
      if (first) playBacking(0, first.beat);
      rerender();
      return;
    }
    const mspb = msPerBeat(bpm);
    // clicks follow the time signature's bottom number (eighths in 6/8, halves in 2/2); count in one bar
    const cbpm = clickBpm(bpm, exercise.timeSig), cms = msPerBeat(cbpm);
    // always one full bar of count-in, so you always know when to come in
    starts.current++;
    const countIn = exercise.timeSig[0];
    const inMs = countIn * cms;
    const last = exercise.events[exercise.events.length - 1];
    const totalMs = beatToMs(last.beat + last.beats, bpm);
    const lead = 150;
    t0.current = performance.now() + lead + inMs;
    clock.current = { t0: t0.current, mspb };
    for (let i = 0; i < countIn; i++) {
      audio.click(i === 0, false, lead + i * cms);
      timers.current.push(window.setTimeout(() => { setBeatFlash(i); setCount(String(countIn - i)); }, lead + i * cms));
    }
    timers.current.push(window.setTimeout(() => setCount('Play!'), lead + inMs));
    timers.current.push(window.setTimeout(() => setCount(null), lead + inMs + Math.max(600, mspb)));
    if (metroOn) metronomeClicks(0, totalMs, cbpm, exercise.timeSig[0]).forEach((c) => {
      audio.click(c.accent, c.sub, lead + inMs + c.time);
      timers.current.push(window.setTimeout(() => setBeatFlash(Math.round(c.time / cms) % exercise.timeSig[0]), lead + inMs + c.time));
    });
    playBacking(0, Infinity, lead + inMs);
    pushFeed('progress', `Attempt ${cur.attempt}: you'll hear ${countIn} clicks (${Array.from({ length: countIn }, (_, i) => countIn - i).join(', ')}). Start playing right after the last one, with the moving line${exercise.backing?.length ? ' and the band' : ''}.`);
    timers.current.push(window.setTimeout(() => { cur.listen(); rerender(); }, lead + inMs - Math.min(250, mspb * 0.5)));
    timers.current.push(window.setInterval(() => {
      const nowMs = performance.now() - t0.current;
      // score-informed hint for the microphone: notes due around now
      const due = exercise.events.filter((e) => cur.isOpen(beatToMs(e.beat, bpm), nowMs)).flatMap((e) => e.pitches);
      setExpected(due.length ? due : null);
      const beat = nowMs / mspb;
      const idx = Math.max(0, exercise.events.findIndex((e, k) => k === exercise.events.length - 1 || beat < exercise.events[k + 1].beat - 0.25));
      setTimedIdx((p) => (p === idx ? p : idx));
      if (cur.state !== 'LISTENING') return;
      const fb = cur.tick(nowMs);
      if (fb) latest.current.handleFeedback(fb);
      else latest.current.finishIfDone();
    }, 40) as unknown as number);
    rerender();
  };

  const demo = () => {
    if (isPhone() && !fm.focus) fm.enter(); // phones: playback full screen and sideways too
    clearTimers();
    audio.stopAll();
    if (session.current.state === 'LISTENING' || session.current.state === 'COUNT_IN') session.current = new AssessmentSession(exercise, bpm);
    const mspb = msPerBeat(bpm);
    const sw = exercise.swing;
    // by ear: hear the key first (a few chords), then the phrase
    const ctx = exercise.byEar && exercise.context ? exercise.context : [];
    const off = ctx.length ? ctx.length * 900 + 500 : 0;
    const end = audio.playNotes([
      ...ctx.flatMap((c, i) => c.map((m) => ({ midi: m, startMs: i * 900, durMs: 850 }))),
      ...exercise.events.flatMap((e) => e.pitches.map((m) => ({ midi: m, startMs: off + feelBeat(e.beat, sw) * mspb, durMs: (feelBeat(e.beat + e.beats, sw) - feelBeat(e.beat, sw)) * mspb * 0.92 }))),
    ]);
    earDemo.current = !!exercise.byEar;
    playBacking(0, Infinity, 50);
    const bandEnd = Math.max(0, ...(exercise.backing ?? []).map((n) => (n.beat + n.beats) * mspb));
    const startAt = performance.now() + 50;
    clock.current = { t0: startAt, mspb };
    if (exercise.byEar) clock.current = null;
    else exercise.events.forEach((e, i) => timers.current.push(window.setTimeout(() => setDemoIdx(i), 50 + feelBeat(e.beat, sw) * mspb)));
    timers.current.push(window.setTimeout(() => { setDemoIdx(null); stopClock(); earDemo.current = false; }, Math.max(end, bandEnd) + 400));
    pushFeed('progress', exercise.byEar ? 'Listen closely. Sing it back in your head, then find the first note on the keys. Press Listen again any time.' : 'Demo: watch the hands, the keys and the moving line. Nothing is scored during the demo.');
    rerender();
  };

  latest.current = { handleFeedback, finishIfDone, start, playBacking };

  const statuses: NoteStatus[] = s.results().map((r) => r.status);
  const cursor = s.currentIndex();
  const curEv = cursor >= 0 ? exercise.events[cursor] : null;
  const listening = s.state === 'LISTENING' || s.state === 'COUNT_IN';
  useEffect(() => { if (exercise.mode === 'wait') setExpected(s.state === 'LISTENING' && curEv ? curEv.pitches : null); });

  const allPitches = exercise.events.flatMap((e) => e.pitches);
  const [lo, hi] = rangeFor(allPitches);
  const marks = new Map<number, KeyMark>();
  const reveal = !exercise.hideLabels || s.consecutive >= 2;
  if (curEv && s.state === 'LISTENING' && reveal) curEv.pitches.forEach((p) => { if (!curEv.hidden?.includes(p) || s.consecutive >= 2) marks.set(p, 'target'); });
  if (exercise.mode === 'timed' && s.state === 'LISTENING' && !exercise.hideLabels) exercise.events[timedIdx]?.pitches.forEach((p) => marks.set(p, 'target'));
  held.forEach((v, k) => marks.set(k, v));
  demoKeys.forEach((k) => marks.set(k, 'demo'));
  const labels = exercise.hideLabels ? 'none' : settings.labels;
  const handIdx = demoIdx ?? (exercise.mode === 'wait' ? Math.max(0, cursor) : timedIdx);
  const handsActive = demoIdx !== null || (s.state === 'LISTENING' && reveal);
  const alone = masteryTry && settings.hands && aloneAt >= 0 && demoIdx === null && s.state === 'LISTENING' && handIdx >= aloneAt;
  useEffect(() => { if (alone && !aloneSaid.current) { aloneSaid.current = true; pushFeed('progress', 'The last bars are yours. Play them alone.'); } }, [alone]); // eslint-disable-line
  const glowIdx = s.state === 'LISTENING' && exercise.mode === 'wait' ? cursor : demoIdx ?? -1;
  const input = exercise.voice ? 'Voice' : midiIn.devices.length ? 'MIDI' : mic.active ? 'Microphone' : 'Touch / keys';
  const best = progress.ex(exercise.id).best;

  const dock = (
      <div className="dock">
        <button className={`dock-btn lime ${listening ? 'live' : ''}`} onClick={() => { if (settings.autoFocus && !fm.focus) fm.enter(); start(true); }} aria-label={listening ? 'Restart' : 'Start'}>
          <Icon name={listening || s.state === 'COMPLETED' || s.state === 'RESTART' ? 'restart' : 'play'} size={18} />
        </button>
        <span className="dock-label">{listening ? 'Restart' : s.state === 'RESTART' ? `Attempt ${s.attempt + 1}` : s.state === 'COMPLETED' ? 'Again' : 'Start'}</span>
        <button className="dock-btn dock-demo" onClick={demo} aria-label={exercise.byEar ? 'Listen' : 'Demo'} title={exercise.byEar ? 'Listen to the phrase' : 'Watch a demo'}><Icon name={exercise.byEar ? 'ear' : 'eye'} size={17} /></button>
        <span className="dock-label">{exercise.byEar ? 'Listen' : 'Demo'}</span>
        {!exercise.byEar && <><button className="dock-btn dock-prep" onClick={() => setPrep(true)} aria-label="Tap the rhythm first" title="Prepare: tap the rhythm first"><Icon name="clap" size={17} /></button><span className="dock-label">Clap</span></>}
        <span className="dock-sep" />
        <div className="dock-group">
          {[50, 75, 100].map((p) => <button key={p} className={`dock-chip ${tempoPct === p ? 'on' : ''}`} disabled={listening} onClick={() => setTempoPct(p)}>{p}%</button>)}
          <input className="dock-range" type="range" min={20} max={150} step={5} value={tempoPct} disabled={listening} onChange={(e) => setTempoPct(+e.target.value)} aria-label="Tempo percent" />
          <span className="dock-label">{tempoPct}%</span>
        </div>
        <span className="dock-sep" />
        {exercise.mode === 'timed' && <>
          <button className={`dock-btn ${metroOn ? 'on' : ''}`} onClick={() => setMetroOn(!metroOn)} disabled={listening} aria-label="Metronome"><Icon name="metro" size={17} /></button>
          <button className={`dock-chip ${s.strict ? 'on' : ''}`} disabled={listening || exercise.strictTiming !== undefined} onClick={() => setSettings({ strictTiming: !settings.strictTiming })} title={exercise.strictTiming ? 'This level is marked on exact timing' : s.strict ? 'Pro timing: notes only count right on the beat. Tap for relaxed.' : 'Relaxed timing: a late note still counts. Tap for pro timing.'}>{s.strict ? 'Pro timing' : 'Relaxed'}</button>
          <div className="beats" aria-hidden>{Array.from({ length: exercise.timeSig[0] }, (_, i) => <span key={i} className={beatFlash === i ? (i === 0 ? 'on accent' : 'on') : ''} />)}</div>
          <span className="dock-sep" />
        </>}
        {!exercise.voice && <><button className={`dock-btn ${settings.hands ? 'on' : ''}`} onClick={() => setSettings({ hands: !settings.hands })} aria-label="Show hands"><Icon name="hand" size={17} /></button>
        <span className="dock-label">Hands {settings.hands ? 'on' : 'off'}</span></>}
        <span className="dock-fill" />
        <span className="dock-status" title="Where your playing is coming from"><Icon name={input === 'MIDI' ? 'midi' : input === 'Microphone' || input === 'Voice' ? 'mic' : 'keys'} size={15} /> Input: {input}</span>
        {/* in full screen the bar above already has Exit, so no second close here */}
        {!fm.focus && <button className="dock-btn dock-fs" onClick={fm.toggle} aria-label="Full screen practice" title="Full screen practice"><Icon name="expand" size={16} /></button>}
      </div>
  );

  return (
    <div className={`practice-root ${fm.focus ? 'focus' : ''} ${fm.panel ? 'show-' + fm.panel : ''} ${fm.dockOpen ? 'dock-open' : ''}`}>
      {count && <div className={`count-in ${count === 'Play!' ? 'go' : ''}`} role="status" aria-live="assertive">{count}</div>}
      {fm.focus && <FocusBar title={exercise.title} panel={fm.panel} onPanel={fm.togglePanel} onExit={fm.exit} infoLabel="Teacher" tools={<>
        <button className={`fbtn tool lime ${listening ? 'live' : ''}`} onClick={() => start(true)} aria-label={listening ? 'Restart' : 'Start'}><Icon name={listening || s.state === 'COMPLETED' || s.state === 'RESTART' ? 'restart' : 'play'} size={16} /><span className="fl">{listening ? 'Restart' : 'Start'}</span></button>
        <button className="fbtn tool" onClick={demo} aria-label={exercise.byEar ? 'Listen' : 'Demo'}><Icon name={exercise.byEar ? 'ear' : 'eye'} size={16} /><span className="fl">{exercise.byEar ? 'Listen' : 'Demo'}</span></button>
        <button className={`fbtn tool ${fm.dockOpen ? 'on' : ''}`} onClick={fm.toggleDock} aria-expanded={fm.dockOpen} aria-label="Options"><Icon name="sliders" size={16} /><span className="fl">Options</span></button>
      </>} onNext={onNext ? () => { if (index < lesson.exercises.length - 1) carryFocus(); onNext(); } : undefined} nextLocked={nextLocked} nextLabel={index < lesson.exercises.length - 1 ? 'Next' : 'Next lesson'} />}
      {fm.focus && fm.rotateHint && <RotateHint onDismiss={fm.dismissRotate} />}
      {fm.focus ? chips : <div className="ex-toolbar">{chips}{dock}</div>}
      <ExHead kicker={kickerFor(lesson, exercise, index)} title={exercise.title} goal={exercise.objective}
        stats={[['Tempo', `${Math.round(bpm)} bpm`], ['Best', `${Math.round(best)}%`], ['Try', `${s.attempt}`], ['Slips', `${s.consecutive}/${exercise.maxConsecutiveMistakes > 10 ? '∞' : exercise.maxConsecutiveMistakes}`]]} />
      {prep && <RhythmTap events={exercise.events} bpm={bpm} timeSig={exercise.timeSig} onClose={() => setPrep(false)} />}
      <section className="play-grid">
        <div className="stage">
          <div className="card score-card">
            <div className="card-head">
              <b>{exercise.mode === 'wait' ? 'Wait-for-note' : `Timed · ${exercise.timeSig[0]}/${exercise.timeSig[1]}`}</b>
              <span className="legend"><i className="lg correct" />correct <i className="lg partial" />timing <i className="lg wrong" />wrong <i className="lg pending" />to play</span>
            </div>
            {nice && <span key={nice.id} className="nice">{nice.text}</span>}
            <MicFab voice={!!exercise.voice} />
            {exercise.byLights ? <LightsStrip events={exercise.events} statuses={statuses} current={glowIdx ?? -1} hideLabels={exercise.hideLabels} /> : <Staff events={exercise.events} clef={exercise.clef} timeSig={exercise.timeSig} statuses={statuses} current={glowIdx} playhead={playhead} highContrast={settings.highContrast} height={exercise.grand ? 260 : 168} measureWidth={fm.focus ? 340 : 250} backing={exercise.backing} grand={exercise.grand} hidePending={exercise.byEar} flats={exercise.flats} fifths={exercise.fifths} />}
            {feed[0] && !report && <div key={feed[0].id} className={`latest fb ${feed[0].kind}`}><span className="ic">{icon(feed[0].kind)}</span>{feed[0].text}</div>}
            {report && <div className={`latest fb ${report.passed ? 'correct' : 'wrong'}`}><span className="ic">{report.passed ? '✓' : '✗'}</span>Score {Math.round(report.score)}/100 · {report.grade}{report.passed ? '' : '. 80 needed to pass.'}</div>}
          </div>
          {exercise.voice && (
            <div className="card roll-card">
              <div className="card-head"><b>Your voice</b><span className="legend"><i className="lg correct" />in tune <i className="lg partial" />close <i className="lg wrong" />off</span></div>
              {micErr && <p className="small tip">{micErr}</p>}
              <PitchRoll octaveFree={!!exercise.octaveFree}
                hold={() => (exercise.mode === 'wait' && session.current.state === 'LISTENING' ? exercise.events[session.current.currentIndex()]?.pitches[0] ?? null : null)}
                targets={() => { const c = clock.current; return c ? exercise.events.filter((e) => e.pitches.length).map((e) => ({ midi: e.pitches[0], startMs: c.t0 + feelBeat(e.beat, exercise.swing) * c.mspb, endMs: c.t0 + feelBeat(e.beat + e.beats, exercise.swing) * c.mspb - 40 })) : []; }} />
            </div>
          )}
        </div>
        <aside className="side">
          <FloatHead title="Teacher" onClose={fm.closePanel} />
          {exercise.voice && (
            <div className="card voice-level">
              <div className="card-head"><b>Singing level</b></div>
              <div className="seg wide level-grid">{VOICE_LEVELS.map((v) => <button key={v.id} className={settings.voiceLevel === v.id ? 'on' : ''} disabled={s.state === 'LISTENING'} onClick={() => { if (!allowVoiceLevel(getAccount().ent, v.id)) { openUpgrade(`${v.label} singing is part of ${TIER_NAME[voiceLevelTier(v.id)]}`); return; } setSettings({ voiceLevel: v.id }); }}><span>{v.label}</span>{!allowVoiceLevel(getAccount().ent, v.id) && <small><Icon name="lock" size={11} />{TIER_NAME[voiceLevelTier(v.id)]}</small>}</button>)}</div>
              <p className="muted small">{VOICE_LEVELS.find((v) => v.id === settings.voiceLevel)?.blurb}</p>
            </div>
          )}
          {report
            ? <ReportCard r={report} onRetry={() => start(true)} onNext={onNext} mastered={progress.ex(exercise.id).passes >= exercise.requiredPasses} required={exercise.requiredPasses} passes={progress.ex(exercise.id).passes} alone={aloneDone} />
            : (
              <div className="card feed panel-info" aria-live="polite">
                <div className="card-head"><b>Teacher</b><span className={`state-pill ${s.state.toLowerCase()}`}>{s.state.replace('_', '-')}</span></div>
                {curEv && s.state === 'LISTENING' && !exercise.hideLabels && <div className="next"><small>Next</small><b>{curEv.pitches.map(midiToName).join(' + ')}</b>{curEv.fingers && <span>finger{curEv.fingers.length > 1 ? 's' : ''} {curEv.fingers.join('-')}</span>}</div>}
                {feed.length === 0 && !exercise.byEar && exercise.events.some((e) => e.hidden) && <p className="muted small">Some notes are hidden: work them out from the rules in this lesson, then play the whole chord. A hidden note appears when you get it. Two misses and its key lights up.</p>}
                {feed.length === 0 && exercise.byEar && <p className="muted small">This one is by ear: the notes stay hidden. Press <b>Listen</b>, hum it back, then press <b>Start</b> and find the notes. Each one appears on the staff when you get it. Stuck twice on a note and the key lights up.</p>}
                {feed.length === 0 && !exercise.byEar && !exercise.events.some((e) => e.hidden) && <p className="muted small">Press <b>Demo</b> to see and hear it, then the lime <b>Start</b> button. I'll explain every mistake. Three in a row restarts the attempt, never your course.</p>}
                {feed.map((f) => <div key={f.id} className={`fb ${f.kind}`}><span className="ic">{icon(f.kind)}</span>{f.text}</div>)}
              </div>
            )}
        </aside>
      </section>
      <div className="kb-full">
        <KeyboardArea lo={lo} hi={hi} marks={marks} labels={labels} showKeyHints={settings.keyHints} baseHeight={exercise.voice ? 120 : fm.focus ? 200 : 180} scrollTo={curEv?.pitches[0] ?? allPitches[0]}
          hands={exercise.voice ? undefined : {
            events: exercise.events, exerciseId: exercise.id, timeOf: (b) => (b * msPerBeat(bpm)) / 1000, timeKey: bpm,
            clock: () => { const c = clock.current; return c ? (performance.now() - c.t0) / 1000 : null; },
            index: handIdx, active: handsActive, demo: exercise.mode === 'wait' && s.state === 'LISTENING' && reveal && demoIdx === null, correction: fix && exercise.mode === 'wait', right, win, alone,
          }} />
      </div>
      {fm.focus && dock}
    </div>
  );
}

export const icon = (k: string) => ({ correct: '✓', partial: '~', wrong: '✗', restart: '↻', uncertain: '?', extra: '+', progress: '•' } as Record<string, string>)[k] ?? '•';

export function ReportCard({ r, onRetry, onNext, mastered, required, passes, alone }: { r: AssessmentReport; onRetry: () => void; onNext?: () => void; mastered: boolean; required: number; passes: number; alone?: boolean }) {
  return (
    <div className={`card report ${r.passed ? 'pass' : 'fail'}`}>
      <div className="card-head"><b>Result</b><span className={`state-pill ${r.passed ? 'completed' : 'restart'}`}>{r.grade}</span></div>
      <div className="score"><b>{Math.round(r.score)}</b><span>/100</span></div>
      <p className="verdict">{r.passed ? (mastered ? "It's yours. The next step is open." : `Passed, ${passes} of ${required}. Once more makes it stick.`) : 'Not yet. You need 80 to move on. The tips below show what to work on.'}</p>
      {r.passed && alone && <p className="alone-line">You played the ending alone.</p>}
      <div className="rubric">
        {r.components.map((c) => (
          <div key={c.key} className={`rb ${c.measured ? '' : 'na'}`}>
            <span>{c.label}</span>
            <div className="track"><div className={`fill ${c.score >= 0.8 ? 'ok' : ''}`} style={{ width: c.measured ? `${c.score * 100}%` : 0 }} /></div>
            <b>{c.measured ? Math.round(c.score * 100) : 'n/a'}</b>
          </div>
        ))}
        <small className="muted">n/a means your input can't measure it, so the others count for more.</small>
      </div>
      <div className="counts"><span>✓ {r.correct}</span><span>~ {r.partial}</span><span>✗ {r.wrong}</span><span>missed {r.missed}</span><span>extra {r.extra}</span>{r.uncertainIgnored > 0 && <span>unclear {r.uncertainIgnored}</span>}</div>
      {r.advice.length > 0 && <ul className="advice">{r.advice.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      <div className="row"><button className="btn" onClick={onRetry}><Icon name="restart" size={15} /> Try again</button>{mastered && onNext && <button className="btn dark" onClick={onNext}>Next</button>}</div>
    </div>
  );
}
