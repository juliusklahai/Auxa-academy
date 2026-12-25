import { describe, it, expect } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { parseMusicXml } from '../src/musicxml/parse';
import { Timeline } from '../src/musicxml/tempo';

// 4/4 at 60 bpm: bar 1 = C D E(fermata) F, bar 2 = G whole, repeated once
const N = (s: string, f = false, extra = '') => `<note><pitch><step>${s}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice>${f ? '<notations><fermata type="upright"/></notations>' : ''}${extra}</note>`;
const xml = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="60"/></direction>${N('C')}${N('D')}${N('E', true)}${N('F')}</measure>
<measure number="2"><note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note><barline location="right"><repeat direction="backward"/></barline></measure></part></score-partwise>`;
const score = parseMusicXml(new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document);

describe('fermatas', () => {
  it('are found on every pass through a repeat', () => {
    expect(score.holds).toEqual([{ q: 2, durQ: 1 }, { q: 10, durQ: 1 }]);
  });
  it('hold the note longer and push everything after it back', () => {
    const tl = new Timeline(score.tempoMap, 0, 100, true, score.holds);
    expect(tl.msAt(2)).toBe(2000);
    expect(tl.msAt(3)).toBe(4000); // the held E lasts two beats
    expect(tl.msAt(4)).toBe(5000);
    expect(tl.qAt(3000)).toBeCloseTo(2.5);
    expect(tl.pulseMspq(2)).toBe(1000); // the felt beat stays the written tempo
  });
  it('also hold with a fixed practice tempo', () => {
    const tl = new Timeline(score.tempoMap, 0, 50, false, score.holds);
    expect(tl.msAt(3) - tl.msAt(2)).toBe(4000);
  });
});
