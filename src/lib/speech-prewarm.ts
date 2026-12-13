import type { SpeechContext } from "@/lib/voice-config";
import {
  isStaticAudioPath,
  resolveStaticAudioPath,
} from "@/lib/static-audio";
import {
  hasMemoryCachedAudioPath,
  loadStaticAudioBuffer,
  type SpeechOptions,
} from "@/lib/speech";

export interface PrewarmItem {
  text: string;
  context?: SpeechContext;
  audioPath?: string | null;
}

export interface PrewarmConfig {
  concurrency?: number;
  maxItems?: number;
  signal?: AbortSignal;
  /** Retained as a no-op option for call-site compatibility (zero API synthesis at runtime) */
  synthesizeMissing?: number;
}

export interface PrewarmResult {
  total: number;
  hydratedFromMemory: number;
  hydratedFromCacheApi: number;
  fetchedFromStatic: number;
  skipped: number;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let index = 0;

  async function next(): Promise<void> {
    while (index < items.length) {
      if (signal?.aborted) return;
      const current = items[index++];
      await worker(current);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => next()));
}

/**
 * Pre-warms static `/audio/*.mp3` clips directly into the L1 Web Audio
 * `AudioBuffer` cache and Browser Cache API with zero runtime TTS API calls.
 */
export async function prewarmPhrases(
  items: PrewarmItem[],
  opts: SpeechOptions = {},
  config: PrewarmConfig = {}
): Promise<PrewarmResult> {
  const result: PrewarmResult = {
    total: 0,
    hydratedFromMemory: 0,
    hydratedFromCacheApi: 0,
    fetchedFromStatic: 0,
    skipped: 0,
  };

  if (typeof window === "undefined" || items.length === 0) {
    return result;
  }

  const maxItems = config.maxItems ?? 48;
  const concurrency = config.concurrency ?? 4;

  const uniquePaths: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const path = isStaticAudioPath(item.audioPath)
      ? item.audioPath
      : resolveStaticAudioPath(item.text, item.context ?? opts.context ?? "aac");
    if (!path || seen.has(path)) continue;
    seen.add(path);
    uniquePaths.push(path);
    if (uniquePaths.length >= maxItems) break;
  }

  result.total = uniquePaths.length;
  if (uniquePaths.length === 0) return result;

  await runWithConcurrency(
    uniquePaths,
    concurrency,
    async (audioPath) => {
      if (config.signal?.aborted) return;
      if (hasMemoryCachedAudioPath(audioPath)) {
        result.hydratedFromMemory += 1;
        return;
      }
      const { buffer, cacheStatus } = await loadStaticAudioBuffer(
        audioPath,
        config.signal
      );
      if (!buffer) {
        result.skipped += 1;
      } else if (cacheStatus === "CACHE-API-HIT") {
        result.hydratedFromCacheApi += 1;
      } else {
        result.fetchedFromStatic += 1;
      }
    },
    config.signal
  );

  return result;
}

/**
 * Pre-warms visible AAC board tiles using their DB `audioPath` (skipping parent recordings).
 */
export async function prewarmBoardTiles(
  tiles: Array<{
    spokenText: string;
    audioPathname?: string | null;
    audioPath?: string | null;
  }>,
  opts: SpeechOptions = {},
  config: PrewarmConfig = {}
): Promise<PrewarmResult> {
  const items: PrewarmItem[] = tiles
    .filter((t) => !t.audioPathname && Boolean(t.spokenText?.trim()))
    .map((t) => ({
      text: t.spokenText,
      audioPath: t.audioPath,
      context: opts.context ?? "aac",
    }));
  return prewarmPhrases(items, opts, config);
}

/**
 * Lightweight single-phrase static MP3 prefetch on hover/focus (zero API calls).
 */
export async function prefetchPhrase(
  text: string,
  opts: SpeechOptions = {}
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const audioPath = isStaticAudioPath(opts.audioPath)
    ? opts.audioPath
    : resolveStaticAudioPath(text, opts.context ?? "aac");
  if (!audioPath) return false;
  if (hasMemoryCachedAudioPath(audioPath)) return true;

  try {
    const { buffer } = await loadStaticAudioBuffer(audioPath);
    return Boolean(buffer);
  } catch {
    return false;
  }
}
