// A printable PDF of a purchased score: drawn with the same engraver as the app (OpenSheetMusicDisplay),
// on A4 pages, with a "licensed to" line at the foot of every page.

const A4 = { w: 210, h: 297 }; // mm

export async function scorePdf(xml: string, opts: { title: string; composer?: string; licensedTo: string }): Promise<Blob> {
  const [{ OpenSheetMusicDisplay }, { jsPDF }] = await Promise.all([import('opensheetmusicdisplay'), import('jspdf')]);
  // an off-screen stage at roughly A4 width
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;background:#fff;';
  document.body.appendChild(host);
  try {
    const osmd = new OpenSheetMusicDisplay(host, {
      autoResize: false, backend: 'svg', pageFormat: 'A4_P', pageBackgroundColor: '#FFFFFF',
      drawTitle: true, drawSubtitle: true, drawComposer: true, drawLyricist: true, drawCredits: true, drawPartNames: true,
    });
    await osmd.load(xml);
    osmd.render();
    const pages = Array.from(host.querySelectorAll('svg'));
    if (!pages.length) throw new Error('The score could not be drawn.');
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc.setProperties({ title: opts.title, author: opts.composer ?? '', creator: 'Auxa', subject: `Licensed to ${opts.licensedTo}` });
    for (let i = 0; i < pages.length; i++) {
      if (i) doc.addPage();
      const png = await svgToPng(pages[i], 2);
      doc.addImage(png, 'PNG', 0, 0, A4.w, A4.h, undefined, 'FAST');
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`Licensed to ${opts.licensedTo} for personal use. Auxa marketplace.`, 12, A4.h - 7);
      doc.text(`${i + 1} / ${pages.length}`, A4.w - 12, A4.h - 7, { align: 'right' });
    }
    return doc.output('blob');
  } finally {
    host.remove();
  }
}

/** Rasterize one SVG page at `scale` times its size (sharp enough to print). */
async function svgToPng(svg: SVGSVGElement, scale: number): Promise<string> {
  const w = Number(svg.getAttribute('width')) || svg.clientWidth || 1000;
  const h = Number(svg.getAttribute('height')) || svg.clientHeight || Math.round(w * 1.414);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('page image')); img.src = url; });
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
