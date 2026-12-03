// The free preview of a marketplace piece: its first bars, still a complete, playable score.

/** The first `n` bars of every part, with a final barline, as a playable MusicXML preview. */
export function previewOf(xml: string, n: number): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const parts = Array.from(doc.getElementsByTagName('part'));
  for (const part of parts) {
    const ms = Array.from(part.childNodes).filter((c) => c.nodeName === 'measure') as Element[];
    ms.slice(n).forEach((m) => part.removeChild(m));
    const last = ms[Math.min(n, ms.length) - 1];
    const hasEnd = last && Array.from(last.getElementsByTagName('barline')).some((b) => b.getAttribute('location') === 'right');
    if (last && !hasEnd) {
      const bl = doc.createElement('barline');
      bl.setAttribute('location', 'right');
      const style = doc.createElement('bar-style');
      style.appendChild(doc.createTextNode('light-heavy'));
      bl.appendChild(style);
      last.appendChild(bl);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

