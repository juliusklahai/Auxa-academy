// Follow the lights: before a learner reads music, each key to play is a chip with its letter and finger,
// lit in order and colored as it is played. The keyboard below lights the same key.
import type { NoteStatus, ScoreEvent } from '../core/types';
import { midiToName } from '../core/music';

const letter = (m: number) => midiToName(m).replace(/-?\d+$/, '');
/** black keys get their names later (sharps and flats), so here they show as dark chips with the finger */
const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);

export function LightsStrip({ events, statuses, current, hideLabels }: { events: ScoreEvent[]; statuses: NoteStatus[]; current: number; hideLabels?: boolean }) {
  const notes = events.map((e, i) => ({ e, i })).filter(({ e }) => e.pitches.length);
  return (
    <div className="lights" aria-label="Keys to play, in order">
      {notes.map(({ e, i }) => {
        const st = statuses[i] ?? 'pending';
        const f = e.fingers?.length ? e.fingers.join('') : '';
        const black = e.pitches.every(isBlack);
        const named = !hideLabels && !black;
        return (
          <span key={i} className={`lights-key ${st} ${i === current ? 'now' : ''} ${e.beats >= 2 ? 'long' : ''} ${black ? 'black' : ''}`}>
            <b>{named ? e.pitches.map(letter).join('') : (f || '•')}</b>
            {named && f && <small>{f}</small>}
          </span>
        );
      })}
    </div>
  );
}
