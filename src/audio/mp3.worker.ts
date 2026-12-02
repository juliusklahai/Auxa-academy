// Encodes rendered audio to MP3 off the main thread, with LAME compiled to WebAssembly
// (about 3 to 4 times faster than the JavaScript encoder, and the page stays smooth).
import { createEncoder } from 'wasm-media-encoders';

interface Job { wasmUrl: string; sampleRate: number; channels: Float32Array[]; kbps: number }

self.onmessage = async (ev: MessageEvent<Job>) => {
  const { wasmUrl, sampleRate, channels, kbps } = ev.data;
  try {
    const bytes = await (await fetch(wasmUrl)).arrayBuffer();
    const enc = await createEncoder('audio/mpeg', bytes);
    enc.configure({ sampleRate, channels: channels.length as 1 | 2, bitrate: kbps as 192 });
    const n = channels[0].length, BLOCK = 1152 * 128, parts: Uint8Array[] = [];
    let lastPct = -1;
    for (let i = 0; i < n; i += BLOCK) {
      const out = enc.encode(channels.map((c) => c.subarray(i, Math.min(n, i + BLOCK))));
      if (out.length) parts.push(out.slice()); // the encoder reuses its buffer: copy
      const pct = Math.floor((Math.min(n, i + BLOCK) / n) * 100);
      if (pct >= lastPct + 3) { lastPct = pct; (self as unknown as Worker).postMessage({ progress: pct / 100 }); }
    }
    const end = enc.finalize();
    if (end.length) parts.push(end.slice());
    (self as unknown as Worker).postMessage({ done: new Blob(parts as BlobPart[], { type: 'audio/mpeg' }) });
  } catch (e) {
    (self as unknown as Worker).postMessage({ error: String((e as Error)?.message ?? e) });
  }
};
