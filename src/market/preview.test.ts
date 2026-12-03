import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { beforeAll, describe, expect, it } from 'vitest';
import { demoChoraleXml } from '../musicxml/demo';
import { parseMusicXml } from '../musicxml/parse';
import { previewOf } from './preview';

beforeAll(() => { Object.assign(globalThis, { DOMParser, XMLSerializer }); });
const bars = (xml: string) => parseMusicXml(new DOMParser().parseFromString(xml, 'text/xml') as unknown as Document, xml).measures.length;

describe('previewOf', () => {
  it('keeps only the first bars of every part, and still plays', () => {
    const xml = demoChoraleXml();
    expect(bars(xml)).toBeGreaterThan(2);
    const p = previewOf(xml, 2);
    expect(bars(p)).toBe(2);
    expect(p).toContain('light-heavy');
    const doc = new DOMParser().parseFromString(p, 'text/xml');
    for (const part of Array.from(doc.getElementsByTagName('part'))) {
      expect(Array.from(part.childNodes).filter((c) => c.nodeName === 'measure').length).toBe(2);
    }
  });
  it('leaves a short piece whole', () => {
    const xml = demoChoraleXml();
    expect(bars(previewOf(xml, 999))).toBe(bars(xml));
  });
});
