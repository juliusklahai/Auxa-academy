// Reading drills that need no score: say a rhythm in syllables, name a tempo, name a meter, and follow a
// score's road map (repeats, endings, D.C., D.S., coda). Same question shape as the ear drills.
import type { DrillQuestion, Sound } from './drills';

type Rnd = () => number;
const pick = <T,>(xs: T[], rnd: Rnd) => xs[Math.floor(rnd() * xs.length)];
const shuffle = <T,>(xs: T[], rnd: Rnd) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------------- rhythm syllables ----------------
   one beat = one quarter note. Each cell is one beat (or two for ta-a) and has a syllable. */
export const CELLS: Record<string, { beats: number[]; say: string; name: string }> = {
  ta: { beats: [1], say: 'ta', name: 'quarter' },
  'ta-a': { beats: [2], say: 'ta-a', name: 'half' },
  'ta-a-a': { beats: [3], say: 'ta-a-a', name: 'dotted half' },
  sh: { beats: [], say: 'sh', name: 'quarter rest' },
  'ti-ti': { beats: [0.5, 0.5], say: 'ti-ti', name: 'two eighths' },
  'ti-ka-ti-ka': { beats: [0.25, 0.25, 0.25, 0.25], say: 'ti-ka-ti-ka', name: 'four sixteenths' },
  'ti-tika': { beats: [0.5, 0.25, 0.25], say: 'ti-tika', name: 'eighth and two sixteenths' },
  'tika-ti': { beats: [0.25, 0.25, 0.5], say: 'tika-ti', name: 'two sixteenths and an eighth' },
  'tri-po-let': { beats: [1 / 3, 1 / 3, 1 / 3], say: 'tri-po-let', name: 'triplet' },
};
/** a rhythm answer ("ta-a  sh  ta") as notes to draw and animate, each with its own syllable */
export function countItems(say: string): { beats: number; rest?: boolean; say: string }[] {
  const out: { beats: number; rest?: boolean; say: string }[] = [];
  for (const c of say.trim().split(/\s{2,}|\s(?=[a-z])/)) {
    const cell = CELLS[c];
    if (!cell) continue;
    if (c === 'sh') { out.push({ beats: 1, rest: true, say: 'sh' }); continue; }
    const parts = cell.beats.length > 1 ? cell.say.split('-') : [cell.say];
    cell.beats.forEach((b, i) => out.push({ beats: b, say: parts[i] ?? '' }));
  }
  return out;
}
/** one bar that shows a rhythm word in use (the word repeated, or filled out with quarter notes) */
export function cellBar(cell: string): { beats: number; rest?: boolean; say: string }[] {
  const one = countItems(cell);
  const len = cell === 'sh' ? 1 : CELLS[cell].beats.reduce((a, b) => a + b, 0);
  const out: { beats: number; rest?: boolean; say: string }[] = [];
  let at = 0;
  while (at + len <= 4 + 1e-6) { if (cell === 'sh') out.push({ beats: 1, say: 'ta' }, ...one); else out.push(...one); at += cell === 'sh' ? 2 : len; }
  while (at < 4 - 1e-6) { out.push({ beats: 1, say: 'ta' }); at += 1; }
  return out;
}
const cellLen = (c: string) => (c === 'sh' ? 1 : CELLS[c].beats.reduce((a, b) => a + b, 0));

/** A four-beat pattern made from the allowed cells. */
function pattern(pool: string[], rnd: Rnd): string[] {
  for (let tries = 0; tries < 50; tries++) {
    const out: string[] = []; let len = 0;
    while (len < 4) { const c = pick(pool, rnd); if (len + cellLen(c) <= 4) { out.push(c); len += cellLen(c); } }
    if (out.some((c) => c !== 'ta')) return out;
  }
  return ['ta', 'ta', 'ta-a'];
}
function rhythmSound(cells: string[], beatMs: number, at = 0, midi = 72): Sound[] {
  const out: Sound[] = []; let t = at;
  for (const c of cells) {
    if (c === 'sh') { t += beatMs; continue; }
    for (const b of CELLS[c].beats) { out.push({ midi, startMs: t, durMs: Math.max(90, b * beatMs * 0.85) }); t += b * beatMs; }
  }
  return out;
}
const clicks = (n: number, beatMs: number): Sound[] => Array.from({ length: n }, (_, i) => ({ midi: i === 0 ? 96 : 91, startMs: i * beatMs, durMs: 60 }));

export function countQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const beatMs = 640;
  const right = pattern(pool, rnd);
  const say = (p: string[]) => p.map((c) => CELLS[c].say).join('  ');
  const wrong = new Set<string>();
  for (let i = 0; i < 40 && wrong.size < 3; i++) { const w = pattern(pool, rnd); if (say(w) !== say(right)) wrong.add(say(w)); }
  const ctx = clicks(4, beatMs);
  return {
    prompt: 'Four clicks, then a rhythm of four beats. Which words fit it? Say them out loud as you listen again.',
    sound: [...ctx, ...rhythmSound(right, beatMs, 4 * beatMs)], context: ctx,
    answers: [say(right)], options: shuffle([say(right), ...wrong], rnd),
    reveal: [...clicks(4, beatMs), ...rhythmSound(right, beatMs, 4 * beatMs)],
    explain: `${right.map((c) => `${CELLS[c].say} (${CELLS[c].name})`).join(', ')}.`,
    tonic: 60,
  };
}

/* ---------------- note values: one note, one length, a whole bar of it ---------------- */
export const VALUES: Record<string, { beats: number; say: string; label: string }> = {
  whole: { beats: 4, say: 'ta-a-a-a', label: 'Whole notes' },
  half: { beats: 2, say: 'ta-a', label: 'Half notes' },
  quarter: { beats: 1, say: 'ta', label: 'Quarter notes' },
  eighth: { beats: 0.5, say: 'ti', label: 'Eighth notes' },
};
export const valueOfLabel = (label: string) => Object.keys(VALUES).find((k) => VALUES[k].label === label) ?? 'quarter';
/** one bar of a single note value on one key */
export function valueBar(v: string, midi = 72): { beats: number; say: string; midi: number }[] {
  const { beats, say } = VALUES[v] ?? VALUES.quarter;
  return Array.from({ length: Math.round(4 / beats) }, () => ({ beats, say, midi }));
}
export function valueQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const beatMs = 700;
  const v = pick(pool, rnd), { beats, label } = VALUES[v] ?? VALUES.quarter;
  const ctx = clicks(4, beatMs);
  const notes: Sound[] = valueBar(v).map((n, i) => ({ midi: 72, startMs: 4 * beatMs + i * beats * beatMs, durMs: beats * beatMs * 0.92 }));
  const per = Math.round(4 / beats);
  return {
    prompt: 'Four clicks, then one bar on one key. How long is each note?',
    sound: [...ctx, ...notes], context: ctx,
    answers: [label], options: pool.map((p) => VALUES[p].label),
    reveal: [...ctx, ...notes],
    explain: `${label}: each one lasts ${beats === 0.5 ? 'half a beat' : beats === 1 ? 'one beat' : `${beats} beats`}, so ${per === 1 ? 'one fills' : `${per} fill`} a bar of four beats.`,
    tonic: 60,
  };
}

/* ---------------- tempo words ---------------- */
export const TEMPOS: { id: string; bpm: number; means: string }[] = [
  { id: 'Largo', bpm: 50, means: 'very slow and broad' },
  { id: 'Adagio', bpm: 66, means: 'slow, at ease' },
  { id: 'Andante', bpm: 84, means: 'walking speed' },
  { id: 'Moderato', bpm: 104, means: 'moderate' },
  { id: 'Allegro', bpm: 136, means: 'quick and bright' },
  { id: 'Presto', bpm: 180, means: 'very fast' },
];
/** the little tune every tempo is played with (so only the speed changes) */
export function tempoSound(bpm: number): Sound[] {
  const beatMs = 60000 / bpm;
  const tune = [60, 64, 67, 64, 65, 62, 64, 60];
  const sound: Sound[] = tune.map((m, i) => ({ midi: m + 12, startMs: i * beatMs, durMs: beatMs * 0.8 }));
  for (let i = 0; i < tune.length; i += 2) sound.push({ midi: i % 4 === 0 ? 48 : 43, startMs: i * beatMs, durMs: beatMs * 1.8 });
  return sound;
}
export function tempoQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const id = pick(pool, rnd);
  const t = TEMPOS.find((x) => x.id === id)!;
  const sound = tempoSound(t.bpm);
  return {
    prompt: 'Listen to the speed. Which tempo word fits best?',
    sound, context: [], answers: [t.id], options: pool,
    reveal: sound,
    explain: `${t.id}: ${t.means}, about ${t.bpm} beats a minute.`,
    tonic: 60,
  };
}

/* ---------------- meter ---------------- */
export const METERS: Record<string, { strong: number[]; per: number; beatMs: number; how: string }> = {
  '2/4': { strong: [1, 0], per: 2, beatMs: 520, how: 'two beats in a bar: STRONG weak, like a march' },
  '3/4': { strong: [1, 0, 0], per: 3, beatMs: 500, how: 'three beats: STRONG weak weak, like a waltz' },
  '4/4': { strong: [1, 0, 0.5, 0], per: 4, beatMs: 480, how: 'four beats: STRONG weak medium weak' },
  '6/8': { strong: [1, 0, 0, 0.5, 0, 0], per: 6, beatMs: 230, how: 'two big beats, each split in three: ONE-and-a TWO-and-a' },
};
export function meterSound(id: string, bars = 4): Sound[] {
  const m = METERS[id];
  const sound: Sound[] = [];
  for (let b = 0; b < bars; b++) {
    for (let k = 0; k < m.per; k++) {
      const t = (b * m.per + k) * m.beatMs, s = m.strong[k];
      if (s === 1) { sound.push({ midi: 41, startMs: t, durMs: m.beatMs * 0.9 }, { midi: 53, startMs: t, durMs: m.beatMs * 0.9 }); }
      else sound.push(...[57, 60, 65].map((x) => ({ midi: x + (s ? 0 : 0), startMs: t, durMs: m.beatMs * (s ? 0.7 : 0.45) })));
    }
  }
  return sound;
}
export function meterQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const id = pick(pool, rnd);
  const m = METERS[id];
  const sound = meterSound(id);
  return {
    prompt: 'Find the strong beat and count to the next one. Which time signature is it?',
    sound, context: [], answers: [id], options: pool,
    reveal: sound,
    explain: `${id}: ${m.how}.`,
    tonic: 53,
  };
}

/* ---------------- road map ----------------
   A tiny score as bar numbers and signs; the answer is the order you play the bars in. */
interface Map { show: string; order: number[]; wrong: number[][]; how: string }
function roadMaps(rnd: Rnd): Map[] {
  const r = (n: number) => 1 + Math.floor(rnd() * n);
  const a = r(2);
  return [
    { // simple repeat
      show: `${a === 1 ? '1 2 |: 3 4 :| 5' : '|: 1 2 :| 3 4'}`,
      order: a === 1 ? [1, 2, 3, 4, 3, 4, 5] : [1, 2, 1, 2, 3, 4],
      wrong: a === 1 ? [[1, 2, 3, 4, 5], [1, 2, 3, 4, 1, 2, 3, 4, 5], [1, 2, 3, 3, 4, 4, 5]] : [[1, 2, 3, 4], [1, 2, 3, 4, 1, 2, 3, 4], [1, 1, 2, 2, 3, 4]],
      how: 'Play to the repeat sign :|, go back to the facing sign |: (or to the start), and play that part once more.',
    },
    { // first and second endings
      show: '|: 1 2 [1. 3 :| [2. 4',
      order: [1, 2, 3, 1, 2, 4], wrong: [[1, 2, 3, 4], [1, 2, 3, 1, 2, 3, 4], [1, 2, 3, 4, 1, 2]],
      how: 'First time through play the 1st ending; on the repeat skip it and play the 2nd ending.',
    },
    { // D.C. al Fine
      show: '1 2 Fine 3 4 D.C. al Fine',
      order: [1, 2, 3, 4, 1, 2], wrong: [[1, 2, 3, 4], [1, 2, 3, 4, 1, 2, 3, 4], [1, 2, 1, 2, 3, 4]],
      how: 'D.C. means back to the beginning; al Fine means stop at the word Fine.',
    },
    { // D.S. al Coda
      show: '1 Segno 2 3 To Coda 4 D.S. al Coda Coda 5',
      order: [1, 2, 3, 4, 2, 3, 5], wrong: [[1, 2, 3, 4, 5], [1, 2, 3, 4, 1, 2, 3, 5], [1, 2, 3, 4, 2, 3, 4, 5]],
      how: 'D.S. sends you back to the Segno sign; at "To Coda" jump to the Coda at the end.',
    },
    { // repeat inside D.C.
      show: '|: 1 2 :| Fine 3 4 D.C. al Fine',
      order: [1, 2, 1, 2, 3, 4, 1, 2], wrong: [[1, 2, 1, 2, 3, 4, 1, 2, 1, 2], [1, 2, 3, 4, 1, 2], [1, 2, 1, 2, 3, 4]],
      how: 'Repeats are usually not taken again after a D.C., so on the way back play bars 1 and 2 once and stop at Fine.',
    },
  ];
}
export function roadmapQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const maps = roadMaps(rnd);
  const idx = pool.length ? Number(pick(pool, rnd)) : Math.floor(rnd() * maps.length);
  const m = maps[Math.max(0, Math.min(maps.length - 1, idx))];
  const fmt = (o: number[]) => o.join(' ');
  const scale = [60, 62, 64, 65, 67, 69];
  const reveal: Sound[] = m.order.map((bar, i) => ({ midi: scale[bar - 1] + 12, startMs: i * 420, durMs: 380 }));
  return {
    prompt: 'In what order do you play the bars?',
    map: m.show.replace('To Coda', 'To-Coda').replace('D.C. al Fine', 'D.C.-al-Fine').replace('D.S. al Coda', 'D.S.-al-Coda').split(' ').map((x) => x.replace(/-/g, ' ')),
    sound: [], context: [], answers: [fmt(m.order)], options: shuffle([fmt(m.order), ...m.wrong.map(fmt)], rnd),
    reveal,
    explain: m.how,
    tonic: 60,
  };
}

/* ---------------- note names on the staff ---------------- */
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const WHITE = (lo: number, hi: number) => { const out: number[] = []; for (let m = lo; m <= hi; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) out.push(m); return out; };
const RANGES: Record<string, { clef: 'treble' | 'bass'; notes: number[]; tip: string }> = {
  // the lines alone and the spaces alone first, then around the landmarks, the whole staff, ledger lines
  'treble-c5': { clef: 'treble', notes: [60, 62, 64, 65, 67], tip: 'C position on the treble staff: middle C on its ledger line, then D, E, F and G, one step at a time.' },
  'bass-c5': { clef: 'bass', notes: [48, 50, 52, 53, 55], tip: 'C position on the bass staff: C in the second space, then D, E, F and G, one step at a time.' },
  'treble-lines': { clef: 'treble', notes: [64, 67, 71, 74, 77], tip: 'Treble lines, bottom to top: E G B D F ("Every Good Boy Does Fine").' },
  'treble-spaces': { clef: 'treble', notes: [65, 69, 72, 76], tip: 'Treble spaces, bottom to top, spell F A C E.' },
  'bass-lines': { clef: 'bass', notes: [43, 47, 50, 53, 57], tip: 'Bass lines, bottom to top: G B D F A ("Good Boys Do Fine Always").' },
  'bass-spaces': { clef: 'bass', notes: [45, 48, 52, 55], tip: 'Bass spaces, bottom to top: A C E G ("All Cows Eat Grass").' },
  'treble-near': { clef: 'treble', notes: WHITE(64, 72), tip: 'Find treble G (the line the clef curls round) and count steps from it.' },
  treble: { clef: 'treble', notes: WHITE(62, 79), tip: 'Lines bottom to top: E G B D F. Spaces spell F A C E.' },
  'bass-near': { clef: 'bass', notes: WHITE(50, 60), tip: 'Find bass F (the line between the two dots) and count steps from it.' },
  bass: { clef: 'bass', notes: WHITE(43, 57), tip: 'Lines bottom to top: G B D F A. Spaces: A C E G.' },
  ledger: { clef: 'treble', notes: [...WHITE(55, 60), ...WHITE(81, 86)], tip: 'Each ledger line adds one more step. Middle C has one ledger line below the treble staff.' },
};
const letterOf = (m: number) => LETTERS[[0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12]];
export function noteNameQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const r = RANGES[pick(pool, rnd)] ?? RANGES.treble;
  const m = pick(r.notes, rnd);
  const name = letterOf(m);
  return {
    prompt: 'What is this note called?',
    staff: { midi: [m], clef: r.clef },
    sound: [], context: [], answers: [name], options: LETTERS,
    reveal: [{ midi: m, startMs: 0, durMs: 700 }],
    explain: `${name}. ${r.tip}`,
    tonic: m,
  };
}

/* ---------------- key signatures ---------------- */
const MAJOR_BY_FIFTHS: Record<number, string> = { 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', [-1]: 'F', [-2]: 'B♭', [-3]: 'E♭', [-4]: 'A♭' };
export function keySigQuestion(pool: string[], rnd: Rnd): DrillQuestion {
  const f = Number(pick(pool, rnd));
  const name = MAJOR_BY_FIFTHS[f];
  const options = pool.map((p) => MAJOR_BY_FIFTHS[Number(p)]);
  const how = f > 0 ? 'Sharps: the last sharp is the 7th note, so go up one key to name the key.'
    : f < 0 ? (f === -1 ? 'One flat (B♭) is always F major.' : 'Flats: the second-to-last flat names the key.')
      : 'No sharps or flats: C major.';
  const tonic = { 0: 60, 1: 67, 2: 62, 3: 69, 4: 64, [-1]: 65, [-2]: 70, [-3]: 63, [-4]: 68 }[f] ?? 60;
  return {
    prompt: 'Which major key has this key signature?',
    staff: { midi: [], clef: 'treble', fifths: f },
    sound: [], context: [], answers: [name], options,
    reveal: [0, 4, 7, 12].map((iv, i) => ({ midi: tonic + iv, startMs: i * 260, durMs: 500 })),
    explain: `${name} major. ${how}`,
    tonic,
  };
}
