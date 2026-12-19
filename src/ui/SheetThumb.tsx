// The first page of a marketplace piece, as a picture: its free preview score drawn with the app's engraver
// (title, composer and the opening bars), so the shelf looks like real sheet music. Drawn once per piece,
// only when it scrolls into view, one at a time so browsing stays smooth.
import { useEffect, useRef, useState } from 'react';
import { scoreEngine } from './scoreEngine';

const done = new Map<string, string>();      // piece id -> picture (blob URL)
let queue: Promise<unknown> = Promise.resolve();

/** Put the shop's title and composer on the page, whatever the file itself says ("Untitled Score"). */
function retitle(xml: string, title: string, composer: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.nodeName === 'parsererror') return xml;
  for (const tag of ['work', 'movement-title', 'movement-number', 'credit']) Array.from(root.getElementsByTagName(tag)).forEach((e) => e.remove());
  Array.from(root.getElementsByTagName('creator')).forEach((e) => e.remove());
  const mt = doc.createElement('movement-title'); mt.textContent = title;
  root.insertBefore(mt, root.firstChild);
  if (composer) {
    let id = root.getElementsByTagName('identification')[0];
    if (!id) { id = doc.createElement('identification'); mt.after(id); }
    const c = doc.createElement('creator'); c.setAttribute('type', 'composer'); c.textContent = composer;
    id.insertBefore(c, id.firstChild);
  }
  return new XMLSerializer().serializeToString(doc);
}

async function draw(xmlUrl: string, title: string, composer: string): Promise<string> {
  const xml = retitle(await (await fetch(xmlUrl)).text(), title, composer);
  const { OpenSheetMusicDisplay } = await scoreEngine();
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px;background:#fff;';
  document.body.appendChild(host);
  try {
    const osmd = new OpenSheetMusicDisplay(host, {
      autoResize: false, backend: 'svg', pageFormat: 'A4_P', pageBackgroundColor: '#FFFFFF',
      drawTitle: true, drawSubtitle: true, drawComposer: true, drawCredits: false, drawPartNames: false, drawMeasureNumbers: false,
    });
    await osmd.load(xml);
    osmd.zoom = 1.45; // bigger notes: the thumbnail shows the top of the page
    osmd.render();
    const svg = host.querySelector('svg');
    if (!svg) throw new Error('no page');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  } finally {
    host.remove();
  }
}

export function SheetThumb({ id, xmlUrl, title, composer = '' }: { id: string; xmlUrl: string; title: string; composer?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState(() => done.get(id) ?? '');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (src || !ref.current) return;
    let live = true;
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      io.disconnect();
      queue = queue.then(() => (done.has(id) ? done.get(id)! : draw(xmlUrl, title, composer).then((u) => { done.set(id, u); return u; })))
        .then((u) => { if (live) setSrc(u as string); })
        .catch(() => { if (live) setFailed(true); });
    }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [id, xmlUrl, src, title, composer]);
  return (
    <div ref={ref} className={`sheet-thumb ${src ? 'ready' : ''}`}>
      {src ? <img src={src} alt="" /> : <span className="sheet-thumb-title">{failed ? title : ''}</span>}
    </div>
  );
}
