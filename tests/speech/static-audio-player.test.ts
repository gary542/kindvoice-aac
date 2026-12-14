import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  buildCalmTtsText,
  buildStaticAudioCatalog,
  normalizeAudioLookupKey,
} from "@/data/static-audio-catalog";

interface MockSourceNode {
  buffer: AudioBuffer | null;
  playbackRate: { value: number };
  onended: (() => void) | null;
  started: boolean;
  stopped: boolean;
  connect: () => void;
  disconnect: () => void;
  start: () => void;
  stop: () => void;
}

function createFakeMp3Bytes(): ArrayBuffer {
  const buf = new Uint8Array(1024);
  // Valid ID3 header ("ID3")
  buf[0] = 0x49;
  buf[1] = 0x44;
  buf[2] = 0x33;
  return buf.buffer;
}

function makeFakeAudioBuffer(length = 4410, sampleRate = 44100): AudioBuffer {
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    data[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25;
  }
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => data,
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as unknown as AudioBuffer;
}

describe("Static ElevenLabs Audio Playback Engine", () => {
  const fetchCalls: string[] = [];
  const createdSources: MockSourceNode[] = [];
  const spokenUtterances: string[] = [];
  let cancelCount = 0;
  let resumeCalls = 0;
  let ctxState: AudioContextState = "suspended";
  let fetchShouldFail = false;

  beforeEach(() => {
    fetchCalls.length = 0;
    createdSources.length = 0;
    spokenUtterances.length = 0;
    cancelCount = 0;
    resumeCalls = 0;
    ctxState = "suspended";
    fetchShouldFail = false;

    class MockAudioContext {
      get state(): AudioContextState {
        return ctxState;
      }
      destination = {};
      async resume() {
        resumeCalls += 1;
        ctxState = "running";
      }
      async decodeAudioData() {
        return makeFakeAudioBuffer();
      }
      createBuffer(channels: number, length: number, sampleRate: number) {
        return makeFakeAudioBuffer(length, sampleRate);
      }
      createBufferSource() {
        const node: MockSourceNode = {
          buffer: null,
          playbackRate: { value: 1 },
          onended: null,
          started: false,
          stopped: false,
          connect() {},
          disconnect() {},
          start() {
            node.started = true;
          },
          stop() {
            node.stopped = true;
          },
        };
        createdSources.push(node);
        return node;
      }
    }

    class MockUtterance {
      text: string;
      lang = "en-US";
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    class MockAudio {
      src = "";
      preload = "auto";
      playbackRate = 1;
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause() {}
      play() {
        return Promise.reject(new Error("Audio load failed"));
      }
    }

    const listeners = new Map<string, Set<() => void>>();
    const mockWindow = {
      AudioContext: MockAudioContext,
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      },
      dispatchGesture: (ev: string) => {
        for (const fn of listeners.get(ev) ?? []) fn();
      },
      speechSynthesis: {
        getVoices: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        cancel: () => {
          cancelCount += 1;
        },
        speak: (utt: MockUtterance) => {
          spokenUtterances.push(utt.text);
        },
      },
    };

    (globalThis as unknown as Record<string, unknown>).window = mockWindow;
    (globalThis as unknown as Record<string, unknown>).Audio = MockAudio;
    (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance =
      MockUtterance;
    (globalThis as unknown as Record<string, unknown>).caches = undefined;
    (globalThis as unknown as Record<string, unknown>).fetch = async (
      input: string | URL
    ) => {
      const url = String(input);
      fetchCalls.push(url);
      if (fetchShouldFail) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(createFakeMp3Bytes(), {
        status: 200,
        headers: { "Content-Type": "audio/mpeg" },
      });
    };
  });

  afterEach(async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();
  });

  it("catalog applies phonetic overrides for abbreviations, isolated phonics & blends", () => {
    assert.equal(buildCalmTtsText("watch TV", "aac"), "Watch T. V.");
    assert.equal(buildCalmTtsText("more", "aac"), "More.");
    assert.equal(buildCalmTtsText("I", "aac"), "I.");
    assert.equal(buildCalmTtsText("st", "phonics"), "sst.");
    assert.equal(buildCalmTtsText("dr", "phonics"), "druh.");

    const catalog = buildStaticAudioCatalog();
    assert.ok(catalog.length >= 450, `Expected full catalog, got ${catalog.length}`);

    const drCard = catalog.find((c) => c.id === "phonics-card-p4-dr");
    assert.ok(drCard, "Missing Phase 4 dr phonics card");
    assert.equal(drCard.ttsText, "druh, as in drink.");

    const stCard = catalog.find((c) => c.id === "phonics-card-p4-st");
    assert.ok(stCard, "Missing Phase 4 st phonics card");
    assert.equal(stCard.ttsText, "sst, as in stop.");

    // Pronoun "I" and phonics letter "i" stay cleanly separated by lookupKey
    assert.equal(normalizeAudioLookupKey("I", "aac"), "aac:i");
    assert.equal(normalizeAudioLookupKey("i", "phonics"), "phonics:i");
  });

  it("plays static tile.audioPath directly with zero /api/tts network calls", async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    await speech.speakTileAudio(null, "more", {
      audioPath: "/audio/tile-core-more.mp3",
    });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(fetchCalls.length, 1);
    assert.ok(
      fetchCalls[0].startsWith("/audio/tile-core-more.mp3"),
      `Expected /audio/tile-core-more.mp3, got ${fetchCalls[0]}`
    );
    assert.ok(
      !fetchCalls.some((u) => u.includes("/api/tts")),
      "Runtime /api/tts call detected!"
    );
    assert.equal(createdSources.length, 1);
    assert.equal(createdSources[0].started, true);
    assert.equal(speech.getLastPlaybackEvent()?.engine, "static-webaudio");
  });

  it("enforces stop-before-play on rapid taps so clips never overlap", async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    speech.speakText("more", { audioPath: "/audio/tile-core-more.mp3" });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(createdSources.length, 1);
    assert.equal(createdSources[0].stopped, false);

    // Rapid second tap must stop the first BufferSource immediately
    speech.speakText("water", { audioPath: "/audio/tile-food-water.mp3" });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(createdSources[0].stopped, true);
    assert.equal(createdSources.length, 2);
    assert.equal(createdSources[1].started, true);
    assert.equal(speech.getSpeechEngineState().activeStreams, 1);
  });

  it("unlocks suspended AudioContext on first user gesture for mobile browsers", async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    assert.equal(ctxState, "suspended");
    (
      globalThis.window as unknown as { dispatchGesture: (ev: string) => void }
    ).dispatchGesture("touchstart");

    assert.ok(resumeCalls >= 1, "AudioContext.resume() was not called on touchstart");
    assert.equal(ctxState, "running");
  });

  it("stitches multi-word tile sequences seamlessly offline via Web Audio API", async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    speech.speakTileSequence([
      { spokenText: "I", audioPath: "/audio/tile-core-i.mp3" },
      { spokenText: "want", audioPath: "/audio/tile-core-want.mp3" },
      { spokenText: "water", audioPath: "/audio/tile-food-water.mp3" },
    ]);
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(createdSources.length, 1);
    assert.equal(createdSources[0].started, true);
    assert.equal(
      speech.getLastPlaybackEvent()?.engine,
      "static-webaudio-stitched"
    );
  });

  it("falls back quietly to window.speechSynthesis only when static MP3 fails to load", async () => {
    fetchShouldFail = true;
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    speech.speakText("water", { audioPath: "/audio/missing-file.mp3" });
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(spokenUtterances.length, 1);
    assert.equal(spokenUtterances[0], "water");
    assert.equal(speech.getLastPlaybackEvent()?.engine, "device-speech");
    assert.ok(cancelCount >= 1);
  });

  it("synthesizes brand-new custom words once via /api/audio/custom (Eve) and caches locally", async () => {
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    // First tap on a custom parent-added word fetches `/api/audio/custom`
    speech.speakText("Trampoline park with Grandpa");
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0], "/api/audio/custom");
    assert.equal(createdSources.length, 1);
    assert.equal(createdSources[0].started, true);
    assert.equal(speech.getLastPlaybackEvent()?.engine, "custom-eve-webaudio");

    // Second tap hits L1 decoded memory buffer with ZERO additional network calls
    speech.speakText("Trampoline park with Grandpa");
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(fetchCalls.length, 1);
    assert.equal(createdSources.length, 2);
    assert.equal(speech.getLastPlaybackEvent()?.cacheStatus, "MEM-BUFFER-HIT");
  });

  it("falls back quietly to window.speechSynthesis when /api/audio/custom is offline", async () => {
    fetchShouldFail = true;
    const speech = await import("@/lib/speech");
    speech.resetSpeechStateForTests();

    speech.speakText("Brand new offline custom word");
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(fetchCalls[0], "/api/audio/custom");
    assert.equal(spokenUtterances.length, 1);
    assert.equal(spokenUtterances[0], "Brand new offline custom word");
    assert.equal(speech.getLastPlaybackEvent()?.engine, "device-speech");
  });
});
