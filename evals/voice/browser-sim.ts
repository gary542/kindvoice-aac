/**
 * Realistic browser speech/audio simulation harness for KindVoice AAC evaluations.
 *
 * Captures EVERY spoken utterance across all 3 playback paths:
 *   1. Web Audio API (AudioContext.decodeAudioData -> AudioBufferSourceNode.start)
 *   2. HTMLAudioElement (new Audio / audio.play)
 *   3. Web Speech API (window.speechSynthesis.speak)
 *
 * Metadata is embedded in a non-audio RIFF `KVMETA` chunk inside mock WAV bytes so
 * tracking survives Response.clone(), Cache API put/match, Blob.arrayBuffer(), and decodeAudioData().
 */

export interface MockTtsMeta {
  text: string;
  personaId: string;
  context: string;
  locale: string;
  engine: "neural" | "device";
  model: string;
  voiceId: string;
  cacheStatus: "HIT" | "MISS" | "PREWARM";
  requestSeq: number;
}

export interface PlaybackEvent {
  id: number;
  channel: "webaudio" | "html-audio" | "speech-synthesis";
  startedAtMs: number;
  endedAtMs: number | null;
  cancelled: boolean;
  text: string;
  engine: "neural" | "device";
  voiceSignature: string;
  model: string;
  personaId: string;
  rate?: number;
  pitch?: number;
  meta: MockTtsMeta | null;
}

export interface FetchLogEntry {
  seq: number;
  url: string;
  body: Record<string, unknown> | null;
  startedAtMs: number;
  finishedAtMs: number | null;
  aborted: boolean;
  status: number | null;
}

export interface MockFetchResponseConfig {
  status?: number;
  delayMs?: number;
  jsonBody?: Record<string, unknown>;
  model?: string;
  voiceId?: string;
  engine?: "neural" | "device";
  cacheStatus?: "HIT" | "MISS";
  headers?: Record<string, string>;
}

export type MockFetchHandler = (
  url: string,
  body: Record<string, unknown> | null,
  seq: number
) => MockFetchResponseConfig;

const META_MARKER = "KVMETA:";

export function buildTaggedMockWav(meta: MockTtsMeta, durationMs = 220): Buffer {
  const sampleRate = 24000;
  const numSamples = Math.max(600, Math.round((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * 2;
  const metaJson = Buffer.from(META_MARKER + JSON.stringify(meta), "utf-8");
  const metaPaddedLen = metaJson.length + (metaJson.length % 2);

  // RIFF header (12) + fmt chunk (24) + data chunk (8 + dataSize) + NOTE chunk (8 + metaPaddedLen)
  const riffSize = 4 + 24 + (8 + dataSize) + (8 + metaPaddedLen);
  const buf = Buffer.alloc(12 + riffSize);

  let off = 0;
  buf.write("RIFF", off); off += 4;
  buf.writeUInt32LE(riffSize, off); off += 4;
  buf.write("WAVE", off); off += 4;

  // fmt chunk
  buf.write("fmt ", off); off += 4;
  buf.writeUInt32LE(16, off); off += 4;
  buf.writeUInt16LE(1, off); off += 2; // PCM
  buf.writeUInt16LE(1, off); off += 2; // mono
  buf.writeUInt32LE(sampleRate, off); off += 4;
  buf.writeUInt32LE(sampleRate * 2, off); off += 4;
  buf.writeUInt16LE(2, off); off += 2;
  buf.writeUInt16LE(16, off); off += 2;

  // data chunk (gentle 330Hz sine wave at -18 dBFS)
  buf.write("data", off); off += 4;
  buf.writeUInt32LE(dataSize, off); off += 4;
  for (let i = 0; i < numSamples; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 330 * i) / sampleRate) * 4000);
    buf.writeInt16LE(v, off + i * 2);
  }
  off += dataSize;

  // NOTE metadata chunk
  buf.write("NOTE", off); off += 4;
  buf.writeUInt32LE(metaJson.length, off); off += 4;
  metaJson.copy(buf, off);

  return buf;
}

export function extractTagFromBytes(bytes: Uint8Array | ArrayBuffer): MockTtsMeta | null {
  try {
    const buf = bytes instanceof ArrayBuffer ? Buffer.from(bytes) : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const markerIdx = buf.indexOf(META_MARKER);
    if (markerIdx === -1) return null;
    const raw = buf.subarray(markerIdx + META_MARKER.length).toString("utf-8").replace(/\0+$/, "");
    // Find balanced JSON end
    const endBrace = raw.lastIndexOf("}");
    if (endBrace === -1) return null;
    return JSON.parse(raw.slice(0, endBrace + 1)) as MockTtsMeta;
  } catch {
    return null;
  }
}

export interface MockVoiceDef {
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
}

export const DEFAULT_UK_BROWSER_VOICES: MockVoiceDef[] = [
  { name: "Daniel", lang: "en-GB", localService: true },
  { name: "Serena (Enhanced)", lang: "en-GB", localService: true },
  { name: "Shelley (English (UK))", lang: "en-GB", localService: true },
  { name: "Kate (Enhanced)", lang: "en-GB", localService: true },
  { name: "Arthur (Enhanced)", lang: "en-GB", localService: true },
  { name: "Samantha", lang: "en-US", localService: true, default: true },
  { name: "Zarvox", lang: "en-GB", localService: true },
  { name: "Albert", lang: "en-GB", localService: true },
];

export class BrowserSpeechSimulator {
  public events: PlaybackEvent[] = [];
  public fetchLog: FetchLogEntry[] = [];
  public activeStreamIds = new Set<number>();
  public maxConcurrentStreams = 0;

  private nextEventId = 1;
  private nextFetchSeq = 1;
  private nextObjectUrlId = 1;
  private objectUrlToBytes = new Map<string, Uint8Array>();
  private cacheStores = new Map<string, Map<string, { bytes: Uint8Array; headers: Record<string, string> }>>();
  private voices: MockVoiceDef[] = [];
  private voicesChangedListeners = new Set<() => void>();
  private onVoicesChangedProp: (() => void) | null = null;
  private fetchHandler: MockFetchHandler;
  private activeTimers = new Set<ReturnType<typeof setTimeout>>();
  private htmlAudioDecodeMs: number;
  private cacheLookupMs: number;
  private speechDurationMs: number;
  private initialAudioContextState: "running" | "suspended";
  private audioContextResumeFails: boolean;
  private synthUtterancesActive = new Map<number, { timer: ReturnType<typeof setTimeout>; onend?: () => void }>();

  // Saved originals for restore()
  private origGlobals: Record<string, unknown> = {};
  private installed = false;

  constructor(opts?: {
    initialVoices?: MockVoiceDef[];
    fetchHandler?: MockFetchHandler;
    htmlAudioDecodeMs?: number;
    cacheLookupMs?: number;
    speechDurationMs?: number;
    initialAudioContextState?: "running" | "suspended";
    audioContextResumeFails?: boolean;
  }) {
    this.voices = opts?.initialVoices ? [...opts.initialVoices] : [...DEFAULT_UK_BROWSER_VOICES];
    this.htmlAudioDecodeMs = opts?.htmlAudioDecodeMs ?? 22;
    this.cacheLookupMs = opts?.cacheLookupMs ?? 6;
    this.speechDurationMs = opts?.speechDurationMs ?? 260;
    this.initialAudioContextState = opts?.initialAudioContextState ?? "running";
    this.audioContextResumeFails = opts?.audioContextResumeFails ?? false;
    this.fetchHandler =
      opts?.fetchHandler ??
      (() => ({
        status: 200,
        delayMs: 140,
        cacheStatus: "HIT",
      }));
  }

  public setAudioContextSuspended(suspended: boolean, resumeFails = false): void {
    this.initialAudioContextState = suspended ? "suspended" : "running";
    this.audioContextResumeFails = resumeFails;
    if (this.activeAudioContextRef) {
      this.activeAudioContextRef.state = suspended ? "suspended" : "running";
    }
  }

  private activeAudioContextRef: { state: "running" | "suspended" | "closed" } | null = null;

  public setFetchHandler(handler: MockFetchHandler): void {
    this.fetchHandler = handler;
  }

  public setVoices(voices: MockVoiceDef[], fireEvent = true): void {
    this.voices = [...voices];
    if (fireEvent) {
      this.onVoicesChangedProp?.();
      for (const fn of this.voicesChangedListeners) {
        try {
          fn();
        } catch {
          // ignore listener errors
        }
      }
    }
  }

  public resetMetrics(): void {
    this.events = [];
    this.fetchLog = [];
    this.maxConcurrentStreams = 0;
  }

  public clearBrowserCaches(): void {
    this.cacheStores.clear();
  }

  private scheduleTimer(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const t = setTimeout(() => {
      this.activeTimers.delete(t);
      fn();
    }, ms);
    this.activeTimers.add(t);
    return t;
  }

  private recordStart(ev: Omit<PlaybackEvent, "id" | "endedAtMs" | "cancelled">): PlaybackEvent {
    const full: PlaybackEvent = {
      ...ev,
      id: this.nextEventId++,
      endedAtMs: null,
      cancelled: false,
    };
    this.events.push(full);
    this.activeStreamIds.add(full.id);
    if (this.activeStreamIds.size > this.maxConcurrentStreams) {
      this.maxConcurrentStreams = this.activeStreamIds.size;
    }
    return full;
  }

  private recordEnd(eventId: number, cancelled: boolean): void {
    this.activeStreamIds.delete(eventId);
    const ev = this.events.find((e) => e.id === eventId);
    if (ev && ev.endedAtMs === null) {
      ev.endedAtMs = performance.now();
      ev.cancelled = cancelled;
    }
  }

  public install(): void {
    if (this.installed) return;
    this.installed = true;

    const g = globalThis as Record<string, unknown>;
    const keys = [
      "window",
      "Audio",
      "AudioContext",
      "SpeechSynthesisUtterance",
      "caches",
      "fetch",
      "URL",
    ];
    for (const k of keys) {
      this.origGlobals[k] = g[k];
    }

    const sim = this;

    // 1. SpeechSynthesisUtterance mock
    class MockSpeechSynthesisUtterance {
      text: string;
      lang = "en-GB";
      voice: MockVoiceDef | null = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onstart: (() => void) | null = null;
      constructor(text = "") {
        this.text = text;
      }
    }

    // 2. speechSynthesis mock
    const mockSpeechSynthesis = {
      speaking: false,
      pending: false,
      paused: false,
      get onvoiceschanged() {
        return sim.onVoicesChangedProp;
      },
      set onvoiceschanged(fn: (() => void) | null) {
        sim.onVoicesChangedProp = fn;
      },
      addEventListener(type: string, fn: () => void) {
        if (type === "voiceschanged") sim.voicesChangedListeners.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        if (type === "voiceschanged") sim.voicesChangedListeners.delete(fn);
      },
      getVoices() {
        return sim.voices.map((v) => ({
          name: v.name,
          lang: v.lang,
          default: Boolean(v.default),
          localService: v.localService ?? true,
          voiceURI: v.name,
        }));
      },
      cancel() {
        mockSpeechSynthesis.speaking = false;
        for (const [evId, entry] of sim.synthUtterancesActive.entries()) {
          clearTimeout(entry.timer);
          sim.activeTimers.delete(entry.timer);
          sim.recordEnd(evId, true);
        }
        sim.synthUtterancesActive.clear();
      },
      speak(utterance: MockSpeechSynthesisUtterance) {
        const voiceName = utterance.voice?.name ?? "OS_DEFAULT_UNSET";
        const voiceLang = utterance.voice?.lang ?? utterance.lang ?? "unknown";
        const ev = sim.recordStart({
          channel: "speech-synthesis",
          startedAtMs: performance.now(),
          text: utterance.text,
          engine: "device",
          voiceSignature: `device:${voiceName}(${voiceLang})`,
          model: "web-speech-api",
          personaId: "device",
          rate: utterance.rate,
          pitch: utterance.pitch,
          meta: null,
        });
        mockSpeechSynthesis.speaking = true;
        utterance.onstart?.();
        const timer = sim.scheduleTimer(() => {
          sim.synthUtterancesActive.delete(ev.id);
          if (sim.synthUtterancesActive.size === 0) {
            mockSpeechSynthesis.speaking = false;
          }
          sim.recordEnd(ev.id, false);
          utterance.onend?.();
        }, sim.speechDurationMs);
        sim.synthUtterancesActive.set(ev.id, { timer, onend: utterance.onend ?? undefined });
      },
    };

    // 3. HTMLAudioElement mock
    class MockAudio {
      src = "";
      currentTime = 0;
      volume = 1;
      playbackRate = 1;
      preload = "auto";
      paused = true;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private activeEventId: number | null = null;
      private endTimer: ReturnType<typeof setTimeout> | null = null;
      private decodeTimer: ReturnType<typeof setTimeout> | null = null;
      private listeners = new Map<string, Set<() => void>>();

      constructor(src?: string) {
        if (src) this.src = src;
      }

      addEventListener(type: string, fn: () => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(fn);
      }

      removeEventListener(type: string, fn: () => void) {
        this.listeners.get(type)?.delete(fn);
      }

      load() {
        // no-op
      }

      pause() {
        this.paused = true;
        if (this.decodeTimer) {
          clearTimeout(this.decodeTimer);
          sim.activeTimers.delete(this.decodeTimer);
          this.decodeTimer = null;
        }
        if (this.endTimer) {
          clearTimeout(this.endTimer);
          sim.activeTimers.delete(this.endTimer);
          this.endTimer = null;
        }
        if (this.activeEventId !== null) {
          sim.recordEnd(this.activeEventId, true);
          this.activeEventId = null;
        }
      }

      play(): Promise<void> {
        this.paused = false;
        const srcUrl = this.src;
        const bytes = sim.objectUrlToBytes.get(srcUrl);
        const meta = bytes ? extractTagFromBytes(bytes) : null;

        return new Promise<void>((resolve) => {
          // Realistic HTMLAudioElement media-pipeline + WAV decode delay
          this.decodeTimer = sim.scheduleTimer(() => {
            this.decodeTimer = null;
            if (this.paused) {
              resolve();
              return;
            }
            const ev = sim.recordStart({
              channel: "html-audio",
              startedAtMs: performance.now(),
              text: meta?.text ?? srcUrl,
              engine: meta?.engine ?? "neural",
              voiceSignature: meta
                ? `${meta.engine}:${meta.model}:${meta.voiceId}`
                : `html-audio:${srcUrl}`,
              model: meta?.model ?? "unknown",
              personaId: meta?.personaId ?? "unknown",
              meta,
            });
            this.activeEventId = ev.id;
            resolve();

            this.endTimer = sim.scheduleTimer(() => {
              this.endTimer = null;
              if (this.activeEventId === ev.id) {
                sim.recordEnd(ev.id, false);
                this.activeEventId = null;
                this.paused = true;
                this.onended?.();
                this.listeners.get("ended")?.forEach((fn) => fn());
              }
            }, sim.speechDurationMs);
          }, sim.htmlAudioDecodeMs);
        });
      }
    }

    // 4. Web Audio API mock (instant <2ms playback for pre-decoded AudioBuffers)
    interface MockAudioBuffer {
      duration: number;
      length: number;
      sampleRate: number;
      numberOfChannels: number;
      __kvMeta: MockTtsMeta | null;
      getChannelData: (channel: number) => Float32Array;
    }

    class MockGainNode {
      gain = {
        value: 1,
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      };
      connect(dest: unknown) {
        return dest;
      }
      disconnect() {}
    }

    class MockBiquadFilterNode {
      type = "lowpass";
      frequency = { value: 1000, setValueAtTime: () => {} };
      connect(dest: unknown) {
        return dest;
      }
      disconnect() {}
    }

    class MockOscillatorNode {
      type = "sine";
      frequency = { value: 440, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} };
      connect(dest: unknown) {
        return dest;
      }
      start() {}
      stop() {}
      disconnect() {}
    }

    class MockBufferSourceNode {
      buffer: MockAudioBuffer | null = null;
      onended: (() => void) | null = null;
      private ownerCtx: MockAudioContext;
      private connectedToDestination = false;
      private activeEventId: number | null = null;
      private endTimer: ReturnType<typeof setTimeout> | null = null;

      constructor(ownerCtx: MockAudioContext) {
        this.ownerCtx = ownerCtx;
      }

      connect(dest: unknown) {
        if (dest === ctxDestinationMarker) {
          this.connectedToDestination = true;
        }
        return dest;
      }
      disconnect() {}

      start() {
        // Real iPad Safari behavior: calling source.start() on a suspended AudioContext produces ZERO sound!
        if (this.ownerCtx.state !== "running") return;

        let meta = this.buffer?.__kvMeta ?? null;
        // Stitched neural Web Audio buffers are created via ctx.createBuffer() and
        // connected directly to ctx.destination (unlike environmental noise synths which go through filter->gain).
        if (!meta && this.connectedToDestination && lastDecodedNeuralMeta) {
          meta = {
            ...lastDecodedNeuralMeta,
            text: "<stitched-neural-sentence>",
            cacheStatus: "HIT",
          };
        }
        // Ignore environmental noise synth buffers
        if (!meta) return;

        const ev = sim.recordStart({
          channel: "webaudio",
          startedAtMs: performance.now(),
          text: meta.text,
          engine: meta.engine,
          voiceSignature: `${meta.engine}:${meta.model}:${meta.voiceId}`,
          model: meta.model,
          personaId: meta.personaId,
          meta,
        });
        this.activeEventId = ev.id;
        this.endTimer = sim.scheduleTimer(() => {
          this.endTimer = null;
          if (this.activeEventId === ev.id) {
            sim.recordEnd(ev.id, false);
            this.activeEventId = null;
            this.onended?.();
          }
        }, sim.speechDurationMs);
      }

      stop() {
        if (this.endTimer) {
          clearTimeout(this.endTimer);
          sim.activeTimers.delete(this.endTimer);
          this.endTimer = null;
        }
        if (this.activeEventId !== null) {
          sim.recordEnd(this.activeEventId, true);
          this.activeEventId = null;
        }
      }
    }

    const ctxDestinationMarker = { __isDestination: true };
    let lastDecodedNeuralMeta: MockTtsMeta | null = null;

    class MockAudioContext {
      state: "running" | "suspended" | "closed" = sim.initialAudioContextState;
      sampleRate = 24000;
      currentTime = 0;
      destination = ctxDestinationMarker;

      constructor() {
        sim.activeAudioContextRef = this;
      }

      async resume() {
        if (sim.audioContextResumeFails) {
          throw new DOMException("AudioContext resume blocked outside user gesture", "NotAllowedError");
        }
        this.state = "running";
      }

      async close() {
        this.state = "closed";
      }

      createGain() {
        return new MockGainNode();
      }

      createBiquadFilter() {
        return new MockBiquadFilterNode();
      }

      createOscillator() {
        return new MockOscillatorNode();
      }

      createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
        const data = new Float32Array(length);
        return {
          duration: length / sampleRate,
          length,
          sampleRate,
          numberOfChannels: channels,
          __kvMeta: null,
          getChannelData: () => data,
        };
      }

      createBufferSource() {
        return new MockBufferSourceNode(this);
      }

      async decodeAudioData(arrayBuffer: ArrayBuffer): Promise<MockAudioBuffer> {
        const meta = extractTagFromBytes(arrayBuffer);
        if (meta) {
          lastDecodedNeuralMeta = meta;
        }
        // Fast async decode (~2ms in Web Audio API)
        await new Promise((r) => sim.scheduleTimer(() => r(undefined), 2));
        const length = 5280;
        const data = new Float32Array(length);
        return {
          duration: length / 24000,
          length,
          sampleRate: 24000,
          numberOfChannels: 1,
          __kvMeta: meta,
          getChannelData: () => data,
        };
      }
    }

    // 5. Cache API mock
    const mockCaches = {
      async keys() {
        return Array.from(sim.cacheStores.keys());
      },
      async delete(name: string) {
        return sim.cacheStores.delete(name);
      },
      async open(name: string) {
        if (!sim.cacheStores.has(name)) {
          sim.cacheStores.set(name, new Map());
        }
        const store = sim.cacheStores.get(name)!;
        return {
          async match(key: string | Request) {
            const k = typeof key === "string" ? key : key.url;
            await new Promise((r) => sim.scheduleTimer(() => r(undefined), sim.cacheLookupMs));
            const entry = store.get(k);
            if (!entry) return undefined;
            const resp = new Response(new Uint8Array(entry.bytes), {
              status: 200,
              headers: entry.headers,
            });
            const origBlob = resp.blob.bind(resp);
            resp.blob = async () => {
              const b = await origBlob();
              (b as unknown as { __kvBytes?: Uint8Array }).__kvBytes = entry.bytes;
              return b;
            };
            return resp;
          },
          async put(key: string | Request, response: Response) {
            const k = typeof key === "string" ? key : key.url;
            const buf = new Uint8Array(await response.clone().arrayBuffer());
            const headers: Record<string, string> = {};
            response.headers.forEach((v, hk) => {
              headers[hk] = v;
            });
            store.set(k, { bytes: buf, headers });
          },
          async delete(key: string | Request) {
            const k = typeof key === "string" ? key : key.url;
            return store.delete(k);
          },
        };
      },
    };

    // 6. URL.createObjectURL / revokeObjectURL wrapper (preserving URL class)
    const OrigURL = globalThis.URL;
    class PatchedURL extends OrigURL {
      static override createObjectURL(blob: Blob): string {
        const url = `blob:kindvoice-eval/${sim.nextObjectUrlId++}`;
        // Capture bytes asynchronously? Wait: Blob in Node has arrayBuffer() async,
        // so we eagerly kick off extraction AND also store a sync lookup for Blobs we created.
        const syncBytes = (blob as unknown as { __kvBytes?: Uint8Array }).__kvBytes;
        if (syncBytes) {
          sim.objectUrlToBytes.set(url, syncBytes);
        } else {
          blob
            .arrayBuffer()
            .then((ab) => {
              sim.objectUrlToBytes.set(url, new Uint8Array(ab));
            })
            .catch(() => {});
        }
        return url;
      }

      static override revokeObjectURL(url: string): void {
        sim.objectUrlToBytes.delete(url);
      }
    }

    // 7. Fetch mock with AbortSignal support + tagged WAV synthesis
    const mockFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      let body: Record<string, unknown> | null = null;
      if (typeof init?.body === "string") {
        try {
          body = JSON.parse(init.body) as Record<string, unknown>;
        } catch {
          body = null;
        }
      }

      const seq = sim.nextFetchSeq++;
      const logEntry: FetchLogEntry = {
        seq,
        url,
        body,
        startedAtMs: performance.now(),
        finishedAtMs: null,
        aborted: false,
        status: null,
      };
      sim.fetchLog.push(logEntry);

      const cfg = sim.fetchHandler(url, body, seq);
      const status = cfg.status ?? 200;
      const delayMs = cfg.delayMs ?? 120;

      return new Promise<Response>((resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          logEntry.aborted = true;
          logEntry.finishedAtMs = performance.now();
          reject(new DOMException("The operation was aborted.", "AbortError"));
          return;
        }

        const onAbort = () => {
          clearTimeout(timer);
          sim.activeTimers.delete(timer);
          logEntry.aborted = true;
          logEntry.finishedAtMs = performance.now();
          reject(new DOMException("The operation was aborted.", "AbortError"));
        };

        signal?.addEventListener("abort", onAbort, { once: true });

        const timer = sim.scheduleTimer(() => {
          signal?.removeEventListener("abort", onAbort);
          logEntry.finishedAtMs = performance.now();
          logEntry.status = status;

          if (status !== 200 || cfg.jsonBody) {
            resolve(
              new Response(JSON.stringify(cfg.jsonBody ?? { fallback: true, reason: "provider_error" }), {
                status,
                headers: {
                  "Content-Type": "application/json",
                  ...(cfg.headers ?? {}),
                },
              })
            );
            return;
          }

          const personaId = String(body?.personaId ?? new URL(url, "http://localhost").searchParams.get("personaId") ?? "warm-uk-gentle");
          const text = String(body?.text ?? new URL(url, "http://localhost").searchParams.get("text") ?? url);
          const context = String(body?.context ?? new URL(url, "http://localhost").searchParams.get("context") ?? "aac");
          const locale = String(body?.locale ?? new URL(url, "http://localhost").searchParams.get("locale") ?? "en-GB");
          const model = cfg.model ?? "gemini-3.8-flash-tts";
          const voiceId = cfg.voiceId ?? (personaId === "warm-uk-friendly" ? "Puck" : personaId === "warm-uk-storyteller" ? "Kore" : personaId === "warm-us-gentle" ? "Aoede" : "Sulafat");
          const engine = cfg.engine ?? "neural";
          const cacheStatus = cfg.cacheStatus ?? "HIT";
          const canonicalVoiceId = `gemini-neural:${model}:${personaId}:${voiceId}`;

          const wav = buildTaggedMockWav({
            text,
            personaId,
            context,
            locale,
            engine,
            model,
            voiceId,
            cacheStatus,
            requestSeq: seq,
          });
          const wavBytes = new Uint8Array(wav);

          const resp = new Response(wavBytes, {
            status: 200,
            headers: {
              "Content-Type": "audio/wav",
              "X-TTS-Cache": cacheStatus === "HIT" ? "BLOB-HIT" : "MISS",
              "X-TTS-Persona": personaId,
              "X-TTS-Model": model,
              "X-TTS-Voice": voiceId,
              "X-TTS-Voice-Id": canonicalVoiceId,
              "X-TTS-Engine": "gemini-neural",
              "X-TTS-Latency-Ms": String(delayMs),
              ...(cfg.headers ?? {}),
            },
          });

          // Attach sync bytes onto returned blob() so URL.createObjectURL captures immediately
          const origBlob = resp.blob.bind(resp);
          resp.blob = async () => {
            const b = await origBlob();
            (b as unknown as { __kvBytes?: Uint8Array }).__kvBytes = wavBytes;
            return b;
          };

          resolve(resp);
        }, delayMs);
      });
    };

    const mockWindow: Record<string, unknown> = {
      speechSynthesis: mockSpeechSynthesis,
      SpeechSynthesisUtterance: MockSpeechSynthesisUtterance,
      Audio: MockAudio,
      AudioContext: MockAudioContext,
      webkitAudioContext: MockAudioContext,
      caches: mockCaches,
      fetch: mockFetch,
      URL: PatchedURL,
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      performance: globalThis.performance,
      navigator: { onLine: true, userAgent: "KindVoice-Eval-Sim/1.0" },
    };

    g.window = mockWindow;
    g.Audio = MockAudio;
    g.AudioContext = MockAudioContext;
    g.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;
    g.caches = mockCaches;
    g.fetch = mockFetch;
    g.URL = PatchedURL;
  }

  public uninstall(): void {
    for (const t of this.activeTimers) {
      clearTimeout(t);
    }
    this.activeTimers.clear();
    this.synthUtterancesActive.clear();
    this.activeStreamIds.clear();

    if (!this.installed) return;
    const g = globalThis as Record<string, unknown>;
    for (const [k, v] of Object.entries(this.origGlobals)) {
      if (v === undefined) {
        delete g[k];
      } else {
        g[k] = v;
      }
    }
    this.installed = false;
  }
}
