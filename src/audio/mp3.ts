// Turn rendered audio into an MP3 file (lamejs, loaded only when someone downloads).

/** Encode a stereo or mono AudioBuffer as a 192 kbps MP3, yielding to the page so progress can show. */
export async function encodeMp3(buf: AudioBuffer, onProgress?: (f: number) => void): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const ch = Math.min(2, buf.numberOfChannels);
  const enc = new Mp3Encoder(ch, buf.sampleRate, 192);
  const L = buf.getChannelData(0), R = ch > 1 ? buf.getChannelData(1) : null;
  const toI16 = (src: Float32Array, a: number, b: number) => {
    const out = new Int16Array(b - a);
    for (let i = a; i < b; i++) { const v = Math.max(-1, Math.min(1, src[i])); out[i - a] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    return out;
  };
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 40;
  let last = performance.now();
  for (let i = 0; i < L.length; i += BLOCK) {
    const j = Math.min(L.length, i + BLOCK);
    const mp3 = R ? enc.encodeBuffer(toI16(L, i, j), toI16(R, i, j)) : enc.encodeBuffer(toI16(L, i, j));
    if (mp3.length) parts.push(new Uint8Array(mp3));
    if (performance.now() - last > 40) { onProgress?.(j / L.length); await new Promise((r) => setTimeout(r, 0)); last = performance.now(); }
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  onProgress?.(1);
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' });
}

/** Trim silence at the end (keeps a short natural tail) and normalize so the loudest moment is just below full scale. */
export function finishMix(buf: AudioBuffer, tailSec = 1.2): AudioBuffer {
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  let end = 0, peak = 0;
  for (const d of chans) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; if (v > 0.0015) end = Math.max(end, i); }
  const n = Math.min(buf.length, end + Math.round(buf.sampleRate * tailSec));
  const out = new AudioBuffer({ length: Math.max(1, n), numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  const g = peak > 0 ? Math.min(4, 0.89 / peak) : 1; // MP3 can overshoot the source a little
  chans.forEach((d, c) => {
    const o = out.getChannelData(c);
    const fade = Math.round(buf.sampleRate * 0.4);
    for (let i = 0; i < n; i++) o[i] = d[i] * g * (i > n - fade ? (n - i) / fade : 1);
  });
  return out;
}
