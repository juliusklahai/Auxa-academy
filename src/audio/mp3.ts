// Turn rendered audio into an MP3 file. The fast path is LAME compiled to WebAssembly in a worker;
// if a phone cannot run that, the JavaScript encoder (lamejs) does it on the page instead.
import mp3WasmUrl from '../../node_modules/wasm-media-encoders/wasm/mp3.wasm?url';

/** Encode a stereo or mono AudioBuffer as a 192 kbps MP3. */
export async function encodeMp3(buf: AudioBuffer, onProgress?: (f: number) => void): Promise<Blob> {
  try { return await encodeInWorker(buf, onProgress); } catch { return encodeOnPage(buf, onProgress); }
}

function encodeInWorker(buf: AudioBuffer, onProgress?: (f: number) => void): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') { reject(new Error('no worker')); return; }
    const w = new Worker(new URL('./mp3.worker.ts', import.meta.url), { type: 'module' });
    const ch = Math.min(2, buf.numberOfChannels);
    const channels = Array.from({ length: ch }, (_, c) => buf.getChannelData(c).slice());
    w.onmessage = (ev) => {
      const d = ev.data as { progress?: number; done?: Blob; error?: string };
      if (d.progress !== undefined) onProgress?.(d.progress);
      else if (d.done) { w.terminate(); onProgress?.(1); resolve(d.done); }
      else { w.terminate(); reject(new Error(d.error || 'encode failed')); }
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'worker failed')); };
    const wasmUrl = new URL(mp3WasmUrl, document.baseURI).href;
    w.postMessage({ wasmUrl, sampleRate: buf.sampleRate, channels, kbps: 192 }, channels.map((c) => c.buffer));
  });
}

async function encodeOnPage(buf: AudioBuffer, onProgress?: (f: number) => void): Promise<Blob> {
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
