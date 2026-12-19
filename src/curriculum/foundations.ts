// Foundations: the first 10 lessons, in the order the best teachers use, sound before symbol.
// Find the keys and make music first, then count, then a real melody, and only then read it.
//
//  1 The piano            2 The musical alphabet   3 Fingers and C position   4 The beat
//  5 First melody         6 Reading music          7 Both hands               8 Sharps, flats, steps
//  9 The C major scale   10 Chords and a progression
//
// Most steps and exercises come from the lessons this replaces, unchanged, so their words, the coach's
// recordings and learners' passes carry over. Each lesson lists the old exercises that already prove
// its skill (carryFrom), so nobody loses their place.

import type { Clef, DrillSpec, Exercise, Lesson, ScoreEvent, SkillId, TeachStep } from '../core/types';
import { NARRATION } from './narration';
import { TEACH_DEMOS } from './teachDemos';
import { hands, seqOf } from './levels';

type Get = (id: string) => Lesson;

function ex(id: string, title: string, objective: string, clef: Clef, mode: 'wait' | 'timed', events: ScoreEvent[], skills: SkillId[], opts: Partial<Exercise> = {}): Exercise {
  return { id, title, objective, clef, mode, events, skills, tempo: 60, timeSig: [4, 4], passScore: 80, maxConsecutiveMistakes: 3, requiredPasses: 1, inputs: ['midi', 'mic', 'screen', 'computer-keyboard'], ...opts };
}
const drill = (id: string, title: string, objective: string, spec: DrillSpec, skills: SkillId[], opts: Partial<Exercise> = {}): Exercise =>
  ex(id, title, objective, 'treble', 'wait', [], skills, { drill: spec, ...opts });
const t = (title: string, body: string, show?: number[], play?: number[], more: Partial<TeachStep> = {}): TeachStep => ({ title, body, show, play, sequential: true, narration: speakable(body), ...more });
/** the coach reads new steps aloud as written, minus symbols the voice can't say */
const speakable = (b: string) => b.replace(/♭/g, ' flat').replace(/♯|#(?=\s|\)|,|\.)/g, ' sharp').replace(/\s+/g, ' ').trim();
const rh = (spec: string, fingers?: (number | number[])[]) => seqOf(spec, 'RH', fingers);
const lh = (spec: string, fingers?: (number | number[])[]) => seqOf(spec, 'LH', fingers);

export const FOUNDATION_IDS = ['L0-0', 'L0-1', 'L0-2', 'L0-4', 'L1-4', 'L1-1', 'L1-3', 'L0-3', 'L2-2', 'L1-5'];
/** lessons folded into the foundations (their steps and exercises live on there) */
/** lessons whose pieces follow the lights (no reading yet; the beat lesson's pieces too, since both hands play before the bass clef is taught) */
export const LIGHTS_IDS = ['L0-0', 'L0-1', 'L0-2', 'L0-4', 'L1-4'];
export const FOLDED_IDS = ['L0-5', 'L1-2', 'L1-6', 'L1-7'];

export function buildFoundations(get: Get): { foundations: Lesson[]; after: Lesson[] } {
  /** a step from an older lesson, keeping its narration and hand demo */
  const step = (id: string, i: number): TeachStep => {
    const s = get(id).teach[i];
    if (!s) throw new Error(`foundations: ${id} has no step ${i}`);
    return { ...s, narration: s.narration ?? NARRATION[`${id}#${i}`], demo: s.demo ?? TEACH_DEMOS[`${id}:${i}`] };
  };
  const exs = (id: string, ...ids: string[]) => ids.map((x) => {
    const e = get(id).exercises.find((y) => y.id === x);
    if (!e) throw new Error(`foundations: ${id} has no exercise ${x}`);
    return e;
  });
  const L = (l: Omit<Lesson, 'level'>): Lesson => ({ ...l, level: 0 });
  /** before lesson 6 nobody reads yet: these exercises follow the lights instead of a staff */
  const lights = (l: Lesson): Lesson => ({ ...l, exercises: l.exercises.map((e) => (e.drill ? e : { ...e, byLights: true, hideLabels: false })) });

  // ---------------- 1. The piano ----------------
  const one = L({
    id: 'L0-0', title: 'The piano: keys, high and low, and your first music', prerequisites: [],
    summary: 'Sit well, find the groups of black keys, hear high and low, and make music on the black keys straight away.',
    teach: [
      step('L0-0', 0), step('L0-0', 1),
      step('L0-1', 1), // black keys in groups of 2 and 3
      t('Follow the lights', 'For now you do not need to read anything. Every key you should play lights up on the keyboard, so just follow the lights. Reading music comes a little later, once you know the keys.'),
      step('L0-0', 2), // arm weight
      step('L0-0', 4), // high and low, make it yours
    ],
    exercises: [
      ...exs('L0-0', 'L0-0-a', 'L0-0-b'),
      ex('L0-0-c', 'Every group of two', 'Play every group of two black keys, from the bottom of the piano to the top.', 'treble', 'wait',
        hands('R:6 C#4:1 D#4:1 C#5:1 D#5:1 C#6:1 D#6:1', 'C#2:1 D#2:1 C#3:1 D#3:1 R:6'), ['keyboardGeography'], { grand: true, hideLabels: true }),
      ex('L0-0-d', 'Every group of three', 'Now every group of three black keys, low to high.', 'treble', 'wait',
        hands('R:9 F#4:1 G#4:1 A#4:1 F#5:1 G#5:1 A#5:1', 'F#2:1 G#2:1 A#2:1 F#3:1 G#3:1 A#3:1 R:6'), ['keyboardGeography'], { grand: true, hideLabels: true }),
    ],
    carryFrom: ['L0-0-a', 'L0-0-b'],
  });

  // ---------------- 2. The musical alphabet ----------------
  const two = L({
    id: 'L0-1', title: 'The musical alphabet and middle C', prerequisites: ['L0-0'],
    summary: 'Seven letters, A to G, that repeat up the piano. Find C and F from the black keys, then every white key, and middle C.',
    teach: [
      step('L0-2', 0), // only seven letters
      step('L0-1', 2), // middle C (C is left of the two black keys)
      step('L0-2', 1), // landmarks D, E, F
      step('L0-2', 2), // A and B
      step('L0-2', 3), // every octave is the same
    ],
    exercises: [
      ...exs('L0-1', 'L0-1-a', 'L0-1-b'),
      ...exs('L0-2', 'L0-2-b', 'L0-2-c'),
    ],
    carryFrom: ['L0-1-a', 'L0-1-b', 'L0-2-b'],
  });

  // ---------------- 3. Fingers and C position ----------------
  const three = L({
    id: 'L0-2', title: 'Finger numbers and C position', prerequisites: ['L0-1'],
    summary: 'Number your fingers 1 to 5, keep them curved and loose, and play C to G and back with each hand on its own.',
    teach: [
      step('L0-1', 4), // finger numbers
      t('Curved, loose and quiet', 'Keep each finger gently curved, as if holding a small ball, and play on the fingertip. Only the finger that plays moves. If your wrist or shoulder tightens, stop, shake your hands out and start again slowly.'),
      step('L0-2', 4), // RH C position
      step('L1-3', 1), // LH C position
      t('One hand at a time', 'Practice each hand on its own first. Say the finger numbers out loud as you play: 1 2 3 4 5 4 3 2 1 in the right hand, 5 4 3 2 1 2 3 4 5 in the left. Slow and even is the goal, not fast.'),
    ],
    exercises: [
      ...exs('L0-2', 'L0-2-a'),
      ...exs('L1-3', 'L1-3-a'),
      ex('L0-2-e', 'Five in a row, right hand', 'C to G and back, five times without stopping. Keep the hand loose.', 'treble', 'wait',
        rh('C4 D4 E4 F4 G4 F4 E4 D4 C4 D4 E4 F4 G4 F4 E4 D4 C4 D4 E4 F4 G4 F4 E4 D4 C4 D4 E4 F4 G4 F4 E4 D4 C4 D4 E4 F4 G4 F4 E4 D4 C4:2',
          [1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1]), ['fingerTechnique'], { passScore: 90 }),
      ex('L0-2-f', 'Five in a row, left hand', 'The same in the left hand: 5 4 3 2 1 and back, five times.', 'bass', 'wait',
        lh('C3 D3 E3 F3 G3 F3 E3 D3 C3 D3 E3 F3 G3 F3 E3 D3 C3 D3 E3 F3 G3 F3 E3 D3 C3 D3 E3 F3 G3 F3 E3 D3 C3 D3 E3 F3 G3 F3 E3 D3 C3:2',
          [5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5]), ['fingerTechnique'], { passScore: 90 }),
    ],
    carryFrom: ['L0-2-a', 'L1-3-a'],
  });

  // ---------------- 4. The beat ----------------
  const four = L({
    id: 'L0-4', title: 'The beat: count, clap and play', prerequisites: ['L0-2'],
    summary: 'Music moves in a steady beat. Count it, clap it, then play whole, half, quarter and eighth notes and rests on one key.',
    teach: [
      step('L0-4', 0), // the beat
      step('L1-6', 7), // tempo words
      step('L1-6', 8), // beats per minute
      step('L0-5', 1), step('L0-5', 2), step('L0-5', 3), step('L0-5', 4), // whole, half, quarter, eighth
      step('L1-6', 0), // rhythm has words
      step('L0-5', 6), // rests
      step('L1-6', 6), // count the bar too
      t('Clap it, then play it', 'Before you play a rhythm, clap it and say the counts. When your hands can clap it, your fingers can play it. Use the Clap button before each piece.'),
    ],
    exercises: [
      ...exs('L0-5', 'L0-5-a'),
      ...exs('L0-4', 'L0-4-w', 'L0-4-h', 'L0-4-a', 'L0-4-m'),
      ...exs('L1-6', 'L1-6-a', 'L1-6-b'),
      ...exs('L0-4', 'L0-4-e', 'L0-4-n'),
      ...exs('L0-5', 'L0-5-b'),
      ...exs('L1-6', 'L1-6-c'),
    ],
    carryFrom: ['L0-4-a', 'L0-4-m', 'L0-5-a'],
  });

  // ---------------- 5. First melody ----------------
  const ODE_EVEN = 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4:2';
  const ODE_EVEN_2 = 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4:2';
  const ODE_F = [3, 3, 4, 5, 5, 4, 3, 2, 1, 1, 2, 3, 3, 2, 2];
  const ODE_F2 = [3, 3, 4, 5, 5, 4, 3, 2, 1, 1, 2, 3, 2, 1, 1];
  const five = L({
    id: 'L1-4', title: 'Your first melody: Ode to Joy', prerequisites: ['L0-4'],
    summary: 'Beethoven\'s famous tune, in C position, in steady beats. Listen, copy, then play it all the way through.',
    teach: [
      t('A melody is a tune', 'A melody is one note after another that you could sing. Ode to Joy, by Beethoven, uses only the five notes of C position, so your hand never has to move.', [60, 62, 64, 65, 67], [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62], { fingers: [[3], [3], [4], [5], [5], [4], [3], [2], [1], [1], [2], [3], [3], [2], [2]] }),
      t('Steps, repeats and phrases', 'Most of this tune moves by step, to the very next key, up or down. Some notes repeat. It comes in two phrases, like two sentences: the first ends up on D, the second comes home to C.', undefined, [64, 64, 65, 67, 67, 65, 64, 62]),
      t('Listen, then copy', 'Press Demo and listen to each phrase first. Hum it. Then play it with the fingers shown. In this lesson every note gets one beat, except the last note of each phrase, which you hold for two.'),
    ],
    exercises: [
      ex('L1-4-e', 'Phrase one, by ear and finger', 'The first phrase, one beat per note, holding the last note for two. Labels are on.', 'treble', 'wait', rh(ODE_EVEN, ODE_F), ['pitchAccuracy', 'fingerTechnique']),
      ex('L1-4-f', 'Phrase two, coming home', 'The second phrase ends on C, home.', 'treble', 'wait', rh(ODE_EVEN_2, ODE_F2), ['pitchAccuracy', 'fingerTechnique']),
      ex('L1-4-g', 'The whole tune in time', 'Both phrases in steady beats at 66 BPM, without stopping.', 'treble', 'timed', rh(`${ODE_EVEN} ${ODE_EVEN_2}`, [...ODE_F, ...ODE_F2]), ['rhythm', 'pitchAccuracy'], { tempo: 66 }),
    ],
    carryFrom: ['L1-4-a', 'L1-4-b'],
  });

  // ---------------- 6. Reading music ----------------
  const six = L({
    id: 'L1-1', title: 'Reading music: the staff, C to G', prerequisites: ['L1-4'],
    summary: 'The keys you know, now on paper. The staff, the treble and bass clefs, middle C, and C to G in each hand, without labels.',
    teach: [
      step('L0-6', 0), // five lines, four spaces
      step('L0-6', 1), // treble clef
      step('L1-1', 1), // line, space, line: C D E F G on the treble staff
      step('L0-6', 4), // bass clef
      step('L1-3', 0), // bass clef and the left hand's notes
      step('L0-6', 7), // middle C joins them
      step('L1-7', 0), step('L1-7', 1), step('L1-7', 2), // landmarks, steps, skips
    ],
    exercises: [
      drill('L1-1-n', 'Name it: treble C to G', 'Name each note in C position on the treble staff.', { kind: 'notename', pool: ['treble-c5'], rounds: 10 }, ['noteReadingTreble'], { passScore: 90 }),
      ...exs('L1-1', 'L1-1-a'),
      drill('L1-1-o', 'Name it: bass C to G', 'Name each note in C position on the bass staff.', { kind: 'notename', pool: ['bass-c5'], rounds: 10 }, ['noteReadingBass'], { passScore: 90 }),
      ...exs('L1-3', 'L1-3-b'),
      ...exs('L1-2', 'L1-2-a'),
      ...exs('L1-7', 'L1-7-c', 'L1-7-d'),
    ],
    carryFrom: ['L1-1-a', 'L1-3-b'],
  });

  // ---------------- 7. The left hand and both hands ----------------
  const seven = L({
    id: 'L1-3', title: 'The left hand, then both hands together', prerequisites: ['L1-1'],
    summary: 'The left hand mirrors the right. Play together, in opposite directions, then hold a left-hand note while the right hand plays the tune.',
    teach: [
      t('The left hand is a mirror', 'In the left hand the little finger plays the lowest note, so the numbers run backwards: 5 on C, 1 on G. Both thumbs point to the middle of the piano.', [48, 50, 52, 53, 55], [48, 50, 52, 53, 55], { fingers: [[5], [4], [3], [2], [1]] }),
      t('Same direction', 'Both hands can play the same letters at the same time, an octave apart. Thumb with little finger, index with ring: each hand uses its own numbers.', undefined, undefined, { seq: [[48, 60], [50, 62], [52, 64], [53, 65], [55, 67]], seqBeats: 2, fingers: [[5, 1], [4, 2], [3, 3], [2, 4], [1, 5]] }),
      t('Opposite directions', 'Put both thumbs near middle C and move outwards: the right hand goes up while the left goes down. This is called contrary motion, and it feels natural because the hands mirror each other.', undefined, undefined, { seq: [[59, 60], [57, 62], [55, 64], [53, 65], [52, 67]], seqBeats: 2, fingers: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]] }),
      t('Hold one, move the other', 'Now the left hand plays one long note and holds it while the right hand plays the tune. That long low note is a simple accompaniment: the melody on top, support underneath.'),
    ],
    exercises: [
      ex('L1-3-c', 'Same notes, both hands', 'C to G and back with both hands together, an octave apart.', 'treble', 'wait',
        hands('C4 D4 E4 F4 G4 F4 E4 D4 C4:2', 'C3 D3 E3 F3 G3 F3 E3 D3 C3:2'), ['fingerTechnique', 'pitchAccuracy'], { grand: true }),
      ex('L1-3-d', 'Opposite directions', 'Both hands start on middle C. The right hand goes up while the left hand goes down, then both come back.', 'treble', 'wait',
        hands('C4 D4 E4 F4 G4 F4 E4 D4 C4:2', 'C4 B3 A3 G3 F3 G3 A3 B3 C4:2'), ['fingerTechnique'], { grand: true }),
      ex('L1-3-e', 'Hold C, play the tune', 'The left hand holds low C for each whole bar while the right hand plays phrase one of Ode to Joy.', 'treble', 'timed',
        hands(ODE_EVEN, 'C3:4 C3:4 C3:4 C3:4'), ['fingerTechnique', 'rhythm'], { grand: true, tempo: 60 }),
      ex('L1-3-f', 'C or G underneath', 'Now the left hand changes between C and G under the whole tune. Do not lose the beat.', 'treble', 'timed',
        hands(`${ODE_EVEN} ${ODE_EVEN_2}`, 'C3:4 G2:4 C3:4 G2:4 C3:4 G2:4 C3:2 G2:2 C3:4'), ['fingerTechnique', 'rhythm'], { grand: true, tempo: 60 }),
    ],
    carryFrom: ['L1-3-a', 'L1-3-b'],
  });

  // ---------------- 8. Sharps, flats and steps ----------------
  const eight = L({
    id: 'L0-3', title: 'Sharps, flats, half steps and whole steps', prerequisites: ['L1-3'],
    summary: 'All 12 keys in an octave. Sharps, flats and naturals, the half step and the whole step, and hearing the distance between two notes.',
    teach: [
      step('L0-3', 0), step('L0-3', 1), step('L0-3', 2),
      t('The natural sign cancels', 'A natural sign (♮) takes away a sharp or flat: the note goes back to its white key. C# with a natural in front is plain C again.', [61, 60], [61, 60]),
      t('One key, two names', 'Every black key has two names. The key between C and D is C# (C raised) and also D♭ (D lowered). Same key, same sound. These are called enharmonic notes.', [61], [61]),
      t('Half step and whole step', 'From any key to the very next key, black or white, is a half step (a semitone). Two half steps make a whole step (a tone). E to F and B to C are half steps with no black key between them.', [64, 65, 60, 62, 71, 72], [64, 65, 60, 62, 71, 72], { teaches: ['interval:m2', 'interval:M2'], steps: true }),
      t('Hear the distance', 'Two notes close together sound like a step. Further apart they sound like a leap. Listen to a half step, a whole step, then wider gaps. Your ear will learn the size of each one.', undefined, undefined, { seq: [[60], [61], [60], [62], [60], [64], [60], [67]] }),
    ],
    exercises: [
      ...exs('L0-3', 'L0-3-a', 'L0-3-b'),
      ex('L0-3-c', 'All 12 keys', 'Every key from middle C up to the next C, white and black, one after another.', 'treble', 'wait',
        rh('C4 C#4 D4 D#4 E4 F4 F#4 G4 G#4 A4 A#4 B4 C5:2', [1, 2, 1, 2, 3, 1, 2, 1, 2, 3, 4, 3, 4]), ['keyboardGeography']),
      ex('L0-3-d', 'Half step or whole step?', 'Play each pair: E to F and B to C are half steps, the others are whole steps.', 'treble', 'wait',
        rh('C4 D4 E4 F4 F4 G4 B3 C4 D4 E4:2', [1, 2, 3, 4, 1, 2, 1, 2, 2, 3]), ['keyboardGeography']),
      drill('L0-3-e', 'Hear it: half or whole step?', 'Listen to two notes. Is it a half step (minor 2nd) or a whole step (major 2nd)?', { kind: 'interval', pool: ['m2', 'M2'], style: 'up', rounds: 8 }, ['pitchAccuracy']),
    ],
    carryFrom: ['L0-3-a', 'L0-3-b'],
  });

  // ---------------- 9. The C major scale ----------------
  const nine = L({
    id: 'L2-2', title: 'The C major scale', prerequisites: ['L0-3'],
    summary: 'Eight notes from C to C following whole and half steps, with the thumb tucking under, and the names Do Re Mi.',
    teach: [
      t('What a scale is', 'A scale is the notes of a key in order, from home to home. C major starts and ends on C, the home note (the tonic), and uses only white keys.', [60, 62, 64, 65, 67, 69, 71, 72], [60, 62, 64, 65, 67, 69, 71, 72]),
      t('Whole, whole, half, whole, whole, whole, half', 'Every major scale follows the same pattern of steps: W W H W W W H. In C major the half steps fall between E and F, and between B and C, exactly where there is no black key.', [60, 62, 64, 65, 67, 69, 71, 72], [60, 62, 64, 65, 67, 69, 71, 72], { steps: true }),
      t('Numbers and Do Re Mi', 'Each note of the scale has a number, its scale degree, from 1 (C) to 8 (C again). Singers use names for them too: Do Re Mi Fa Sol La Ti Do. Do is always home.', [60, 62, 64, 65, 67, 69, 71, 72], [60, 62, 64, 65, 67, 69, 71, 72], { tags: ['1 Do', '2 Re', '3 Mi', '4 Fa', '5 Sol', '6 La', '7 Ti', '8 Do'] }),
      ...get('L2-2').teach.map((_, i) => step('L2-2', i)), // thumb under, coming down
    ],
    exercises: [...exs('L2-2', 'L2-2-a', 'L2-2-b')],
    carryFrom: ['L2-2-a', 'L2-2-b'],
  });

  // ---------------- 10. Chords and a progression ----------------
  const ten = L({
    id: 'L1-5', title: 'Chords and your first progression', prerequisites: ['L2-2'],
    summary: 'Melody and harmony. Build C, F, G and A minor chords from root, third and fifth, then play C, G, A minor, F under a tune.',
    teach: [
      t('Melody and harmony', 'The melody is the tune you sing. Harmony is the notes that sound with it and give it color. A chord is three or more notes played together, and chords are the most common harmony.', undefined, undefined, { seq: [[48, 52, 55, 64], [62], [48, 52, 55, 60], [62], [43, 47, 50, 64], [62], [48, 52, 55, 60]], seqBeats: 2 }),
      step('L1-5', 0), // two keys, one moment
      t('Root, third and fifth', 'A basic chord is three notes, each a skip apart: the root (it names the chord), the third and the fifth. C major is C, E and G: skip a key, skip a key.', [60, 64, 67], [60, 64, 67]),
      step('L1-5', 1), // the C major chord
      step('L1-5', 2), // F and G chords
      t('Major and minor', 'Major chords sound bright. Minor chords sound softer and sadder. A minor is A, C and E: the same shape on different keys. Listen to C major, then A minor.', [57, 60, 64], undefined, { seq: [[60, 64, 67], [57, 60, 64]] }),
      t('Block and broken', 'Play all three notes together and it is a block chord. Play them one after another and it is a broken chord. Same chord, two textures.', undefined, undefined, { seq: [[60, 64, 67], [60], [64], [67]] }),
      t('Your first progression: C, G, Am, F', 'Chords in a row make a progression. C, G, A minor, F (I, V, vi, IV) is one of the most used progressions in songs everywhere. Play each chord for four beats and change without stopping the beat.', undefined, undefined, { seq: [[48, 52, 55], [47, 50, 55], [45, 48, 52], [45, 48, 53]], seqBeats: 2 }),
      step('L1-5', 3), // every note counts
    ],
    exercises: [
      ...exs('L1-5', 'L1-5-a', 'L1-5-b', 'L1-5-c'),
      ex('L1-5-d', 'Add A minor', 'C, then A minor, then F, then G, each held for a whole bar.', 'treble', 'wait',
        rh('C4+E4+G4:4 C4+E4+A4:4 C4+F4+A4:4 B3+D4+G4:4 C4+E4+G4:4', [[1, 3, 5], [1, 2, 5], [1, 2, 4], [1, 2, 5], [1, 3, 5]]), ['pitchAccuracy', 'keyboardGeography']),
      ex('L1-5-e', 'C, G, Am, F in the left hand', 'Four beats each at 60 BPM, changing on beat 1 without stopping.', 'bass', 'timed',
        lh('C3+E3+G3:4 B2+D3+G3:4 A2+C3+E3:4 A2+C3+F3:4 C3+E3+G3:4', [[5, 3, 1], [5, 3, 1], [5, 3, 1], [5, 3, 1], [5, 3, 1]]), ['rhythm', 'pitchAccuracy']),
      ex('L1-5-f', 'Chords under a melody', 'The left hand holds each chord for a bar while the right hand plays a simple tune on top.', 'treble', 'timed',
        hands('E4:2 G4:2 D4:2 G4:2 C4:2 E4:2 C4:2 F4:2 E4:4', 'C3+E3+G3:4 B2+D3+G3:4 A2+C3+E3:4 A2+C3+F3:4 C3+E3+G3:4'), ['rhythm', 'pitchAccuracy'], { grand: true, tempo: 56 }),
    ],
    carryFrom: ['L1-5-b', 'L1-5-c'],
  });

  // ---------------- after the foundations (Level 1) ----------------
  const odeReal = {
    ...get('L1-4'), id: 'L1-8', level: 1, title: 'Ode to Joy in its real rhythm', prerequisites: ['L1-5'],
    summary: 'Two new rhythms, eighth notes and the dotted quarter, then Ode to Joy exactly as Beethoven wrote it.',
    teach: get('L1-4').teach.map((_, i) => step('L1-4', i)),
    exercises: exs('L1-4', 'L1-4-a', 'L1-4-b'),
  } as Lesson;
  const wholeStaff = {
    ...get('L0-6'), level: 1, title: 'The whole staff: every line and space', prerequisites: ['L1-5'],
    summary: 'Every line and space on both staves, with the sayings that help you remember them.',
    teach: get('L0-6').teach.map((_, i) => step('L0-6', i)),
    exercises: [...get('L0-6').exercises, ...exs('L1-7', 'L1-7-a', 'L1-7-b', 'L1-7-e')],
  } as Lesson;

  // Level 0 is the four basics before any melody or reading; from Ode to Joy on it's Level 1, First notes and melodies
  const up = (l: Lesson): Lesson => ({ ...l, level: 1 });
  return { foundations: [lights(one), lights(two), lights(three), four, up(lights(five)), up(six), up(seven), up(eight), up(nine), up(ten)], after: [odeReal, wholeStaff] };
}
