import fs from "fs";
import path from "path";
import { eq, sql } from "drizzle-orm";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { getDb, aacTile, staticAudioClip } from "../src/db";
import {
  ELEVENLABS_MODEL_ID,
  ELEVENLABS_OUTPUT_FORMAT,
  ELEVENLABS_VOICE_ID,
  ELEVENLABS_VOICE_NAME,
  ELEVENLABS_VOICE_SETTINGS,
  buildCalmTtsText,
  buildStaticAudioCatalog,
  normalizeAudioLookupKey,
  sanitizeAudioId,
  type StaticAudioSpec,
} from "../src/data/static-audio-catalog";

const PUBLIC_DIR = path.resolve(process.cwd(), "public");
const AUDIO_DIR = path.join(PUBLIC_DIR, "audio");
const TS_MANIFEST_PATH = path.resolve(
  process.cwd(),
  "src/data/static-audio-manifest.ts"
);
const PUBLIC_MANIFEST_PATH = path.join(AUDIO_DIR, "manifest.json");

interface CliArgs {
  dryRun: boolean;
  verifyOnly: boolean;
  forceIds: Set<string>;
  forceAll: boolean;
  concurrency: number;
}

function parseCliArgs(argv: string[]): CliArgs {
  const forceIds = new Set<string>();
  let dryRun = false;
  let verifyOnly = false;
  let forceAll = false;
  let concurrency = 3;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--verify-only") {
      verifyOnly = true;
    } else if (arg === "--force-all") {
      forceAll = true;
    } else if (arg === "--force") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        for (const id of next.split(",")) {
          const clean = id.trim();
          if (clean) forceIds.add(clean);
        }
        i++;
      }
    } else if (arg.startsWith("--force=")) {
      const val = arg.slice("--force=".length);
      for (const id of val.split(",")) {
        const clean = id.trim();
        if (clean) forceIds.add(clean);
      }
    } else if (arg.startsWith("--concurrency=")) {
      const parsed = Number(arg.slice("--concurrency=".length));
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8) {
        concurrency = Math.floor(parsed);
      }
    }
  }

  return { dryRun, verifyOnly, forceIds, forceAll, concurrency };
}

function isValidMp3File(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 512) return false;
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    fs.closeSync(fd);
    // Valid MP3 starts with ID3 tag (0x49 0x44 0x33) or MPEG frame sync (0xFF 0xE0..0xFF)
    const isId3 =
      header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
    const isFrameSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    return isId3 || isFrameSync;
  } catch {
    return false;
  }
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateClipBuffer(
  client: ElevenLabsClient,
  text: string
): Promise<Buffer> {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const stream = await client.textToSpeech.convert(ELEVENLABS_VOICE_ID, {
        text,
        modelId: ELEVENLABS_MODEL_ID,
        outputFormat: ELEVENLABS_OUTPUT_FORMAT,
        voiceSettings: {
          stability: ELEVENLABS_VOICE_SETTINGS.stability,
          similarityBoost: ELEVENLABS_VOICE_SETTINGS.similarityBoost,
          style: ELEVENLABS_VOICE_SETTINGS.style,
          useSpeakerBoost: ELEVENLABS_VOICE_SETTINGS.useSpeakerBoost,
        },
      });
      const buf = await streamToBuffer(stream as unknown as ReadableStream<Uint8Array>);
      if (buf.byteLength < 512) {
        throw new Error(`Received suspiciously tiny MP3 (${buf.byteLength} bytes)`);
      }
      return buf;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      const backoffMs = Math.min(10000, 1000 * 2 ** (attempt - 1));
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `  [retry ${attempt}/${maxAttempts - 1}] "${text.slice(0, 40)}" failed (${msg}); waiting ${backoffMs}ms...`
      );
      await sleep(backoffMs);
    }
  }
  throw new Error("Unreachable retry loop exit");
}

async function loadCombinedCatalog(): Promise<StaticAudioSpec[]> {
  const catalog = buildStaticAudioCatalog();
  const byLookup = new Map<string, StaticAudioSpec>();
  const usedIds = new Set<string>();

  for (const spec of catalog) {
    byLookup.set(spec.lookupKey, spec);
    usedIds.add(spec.id);
    for (const alias of spec.aliases) {
      if (!byLookup.has(alias)) byLookup.set(alias, spec);
    }
  }

  // Also include any custom rows currently stored in PostgreSQL `aac_tile`
  const db = getDb();
  const dbTiles = await db
    .select({
      id: aacTile.id,
      boardKey: aacTile.boardKey,
      label: aacTile.label,
      spokenText: aacTile.spokenText,
      spokenTextOverride: aacTile.spokenTextOverride,
    })
    .from(aacTile);

  for (const row of dbTiles) {
    const key = normalizeAudioLookupKey(row.spokenText, "aac");
    if (!key || byLookup.has(key)) continue;

    let id = sanitizeAudioId(`tile-custom-${row.boardKey}-${row.label}`);
    if (!id || usedIds.has(id)) {
      id = sanitizeAudioId(`tile-custom-${row.id}`);
    }
    let suffix = 2;
    const base = id;
    while (usedIds.has(id)) {
      id = `${base}-${suffix++}`;
    }
    usedIds.add(id);

    const ttsText = buildCalmTtsText(
      row.spokenText,
      "aac",
      row.spokenTextOverride ?? undefined
    );
    const spec: StaticAudioSpec = {
      id,
      category: "tile",
      context: "aac",
      lookupKey: key,
      aliases: [],
      displayText: row.spokenText.trim(),
      ttsText,
      hasOverride: Boolean(row.spokenTextOverride),
      audioPath: `/audio/${id}.mp3`,
    };
    catalog.push(spec);
    byLookup.set(key, spec);
  }

  return catalog;
}

function writeManifests(specs: StaticAudioSpec[]): void {
  const entries: Array<[string, string]> = [];
  const existingPaths = new Set<string>();

  for (const spec of specs) {
    const diskPath = path.join(AUDIO_DIR, `${spec.id}.mp3`);
    if (!isValidMp3File(diskPath)) continue;
    existingPaths.add(spec.audioPath);
    entries.push([spec.lookupKey, spec.audioPath]);
    for (const alias of spec.aliases) {
      entries.push([alias, spec.audioPath]);
    }
  }

  // Sort deterministically for clean git diffs
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  const deduped = new Map<string, string>();
  for (const [k, v] of entries) {
    if (!deduped.has(k)) deduped.set(k, v);
  }

  const lines: string[] = [
    "// AUTO-GENERATED by scripts/generate-static-audio.ts — DO NOT EDIT MANUALLY.",
    `// Voice: ${ELEVENLABS_VOICE_NAME} (${ELEVENLABS_VOICE_ID}) | Model: ${ELEVENLABS_MODEL_ID} | Format: ${ELEVENLABS_OUTPUT_FORMAT}`,
    "",
    `export const STATIC_AUDIO_VOICE_NAME = ${JSON.stringify(ELEVENLABS_VOICE_NAME)};`,
    `export const STATIC_AUDIO_VOICE_ID = ${JSON.stringify(ELEVENLABS_VOICE_ID)};`,
    `export const STATIC_AUDIO_CLIP_COUNT = ${existingPaths.size};`,
    "",
    "export const STATIC_AUDIO_MANIFEST: Record<string, string> = {",
  ];
  for (const [k, v] of deduped.entries()) {
    lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  }
  lines.push("};", "");

  fs.mkdirSync(path.dirname(TS_MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(TS_MANIFEST_PATH, lines.join("\n"), "utf8");

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const sortedAudioFiles = [...existingPaths].sort();
  fs.writeFileSync(
    PUBLIC_MANIFEST_PATH,
    JSON.stringify(
      {
        voice: ELEVENLABS_VOICE_NAME,
        voiceId: ELEVENLABS_VOICE_ID,
        modelId: ELEVENLABS_MODEL_ID,
        count: sortedAudioFiles.length,
        files: sortedAudioFiles,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
}

async function syncDatabase(specs: StaticAudioSpec[]): Promise<{
  clipsSynced: number;
  tilesUpdated: number;
}> {
  const db = getDb();
  let clipsSynced = 0;

  // 1. Upsert all clips into `static_audio_clip`
  const chunkSize = 50;
  for (let i = 0; i < specs.length; i += chunkSize) {
    const chunk = specs.slice(i, i + chunkSize);
    const values = chunk.map((spec) => {
      const diskPath = path.join(AUDIO_DIR, `${spec.id}.mp3`);
      const ready = isValidMp3File(diskPath);
      return {
        id: spec.id,
        category: spec.category,
        lookupKey: spec.lookupKey,
        displayText: spec.displayText,
        spokenText: spec.ttsText,
        audioPath: ready ? spec.audioPath : null,
        voiceId: ELEVENLABS_VOICE_ID,
        modelId: ELEVENLABS_MODEL_ID,
        charCount: spec.ttsText.length,
      };
    });

    await db
      .insert(staticAudioClip)
      .values(values)
      .onConflictDoUpdate({
        target: staticAudioClip.id,
        set: {
          category: sql`excluded.category`,
          lookupKey: sql`excluded.lookup_key`,
          displayText: sql`excluded.display_text`,
          spokenText: sql`excluded.spoken_text`,
          audioPath: sql`excluded.audio_path`,
          voiceId: sql`excluded.voice_id`,
          modelId: sql`excluded.model_id`,
          charCount: sql`excluded.char_count`,
          updatedAt: new Date(),
        },
      });
    clipsSynced += values.length;
  }

  // 2. Map every `aac_tile` row to its generated `audio_path` + `spoken_text_override`
  const lookupToSpec = new Map<string, StaticAudioSpec>();
  for (const spec of specs) {
    lookupToSpec.set(spec.lookupKey, spec);
    for (const alias of spec.aliases) {
      if (!lookupToSpec.has(alias)) lookupToSpec.set(alias, spec);
    }
  }

  const distinctTileTexts = await db
    .selectDistinct({ spokenText: aacTile.spokenText })
    .from(aacTile);

  let tilesUpdated = 0;
  for (const row of distinctTileTexts) {
    const key = normalizeAudioLookupKey(row.spokenText, "aac");
    const spec = lookupToSpec.get(key);
    if (!spec) continue;
    const diskPath = path.join(AUDIO_DIR, `${spec.id}.mp3`);
    const ready = isValidMp3File(diskPath);

    await db
      .update(aacTile)
      .set({
        audioPath: ready ? spec.audioPath : null,
        spokenTextOverride: spec.hasOverride ? spec.ttsText : null,
      })
      .where(eq(aacTile.spokenText, row.spokenText));
    tilesUpdated++;
  }

  return { clipsSynced, tilesUpdated };
}

async function verifyAll(): Promise<boolean> {
  const db = getDb();
  const [tiles, clips] = await Promise.all([
    db
      .select({
        id: aacTile.id,
        label: aacTile.label,
        spokenText: aacTile.spokenText,
        audioPath: aacTile.audioPath,
      })
      .from(aacTile),
    db
      .select({
        id: staticAudioClip.id,
        displayText: staticAudioClip.displayText,
        audioPath: staticAudioClip.audioPath,
      })
      .from(staticAudioClip),
  ]);

  let brokenTiles = 0;
  let nullTiles = 0;
  for (const t of tiles) {
    if (!t.audioPath) {
      nullTiles++;
      continue;
    }
    const diskPath = path.join(PUBLIC_DIR, t.audioPath.replace(/^\/+/, ""));
    if (!isValidMp3File(diskPath)) {
      brokenTiles++;
      console.error(`  [BROKEN TILE] ${t.id} ("${t.label}") -> ${t.audioPath}`);
    }
  }

  let brokenClips = 0;
  let nullClips = 0;
  for (const c of clips) {
    if (!c.audioPath) {
      nullClips++;
      continue;
    }
    const diskPath = path.join(PUBLIC_DIR, c.audioPath.replace(/^\/+/, ""));
    if (!isValidMp3File(diskPath)) {
      brokenClips++;
      console.error(`  [BROKEN CLIP] ${c.id} ("${c.displayText}") -> ${c.audioPath}`);
    }
  }

  console.log("\n=== Verification Summary ===");
  console.log(
    `aac_tile rows:          ${tiles.length} total | ${tiles.length - nullTiles - brokenTiles} valid | ${nullTiles} null | ${brokenTiles} broken`
  );
  console.log(
    `static_audio_clip rows: ${clips.length} total | ${clips.length - nullClips - brokenClips} valid | ${nullClips} null | ${brokenClips} broken`
  );

  return brokenTiles === 0 && nullTiles === 0 && brokenClips === 0 && nullClips === 0;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const specs = await loadCombinedCatalog();

  if (args.verifyOnly) {
    const ok = await verifyAll();
    process.exit(ok ? 0 : 1);
  }

  // Check for unknown --force IDs
  if (args.forceIds.size > 0) {
    const knownIds = new Set(specs.map((s) => s.id));
    const unknown = [...args.forceIds].filter((id) => !knownIds.has(id));
    if (unknown.length > 0) {
      console.error(`Unknown --force clip ID(s): ${unknown.join(", ")}`);
      console.error(
        `Hint: run with --dry-run to inspect valid clip IDs.`
      );
      process.exit(1);
    }
  }

  fs.mkdirSync(AUDIO_DIR, { recursive: true });

  const toGenerate = specs.filter((spec) => {
    if (args.forceAll) return true;
    if (args.forceIds.size > 0) return args.forceIds.has(spec.id);
    const diskPath = path.join(AUDIO_DIR, `${spec.id}.mp3`);
    return !isValidMp3File(diskPath);
  });

  const totalCharsAll = specs.reduce((sum, s) => sum + s.ttsText.length, 0);
  const totalCharsPending = toGenerate.reduce((sum, s) => sum + s.ttsText.length, 0);

  console.log("KindVoice Static ElevenLabs Audio Generator");
  console.log(`  Voice:   ${ELEVENLABS_VOICE_NAME} (${ELEVENLABS_VOICE_ID})`);
  console.log(`  Model:   ${ELEVENLABS_MODEL_ID} | Format: ${ELEVENLABS_OUTPUT_FORMAT}`);
  console.log(
    `  Catalog: ${specs.length} unique clips (${totalCharsAll} total chars)`
  );
  console.log(
    `  Pending: ${toGenerate.length} clips to generate (${totalCharsPending} chars)`
  );

  if (args.dryRun) {
    console.log("\nSample phonetic overrides:");
    for (const s of specs.filter((x) => x.hasOverride).slice(0, 25)) {
      console.log(`  ${s.id}: "${s.displayText}" -> "${s.ttsText}"`);
    }
    const { clipsSynced, tilesUpdated } = await syncDatabase(specs);
    writeManifests(specs);
    console.log(
      `\n[dry-run] Synced ${clipsSynced} catalog rows to static_audio_clip (${tilesUpdated} distinct tile texts checked). No audio generated.`
    );
    return;
  }

  if (toGenerate.length > 0) {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!apiKey) {
      console.error(
        "\nERROR: ELEVENLABS_API_KEY is not set in .env.local or your shell environment."
      );
      console.error(
        "Add ELEVENLABS_API_KEY=... to your local gitignored .env.local (never commit it) and re-run."
      );
      process.exit(1);
    }

    const client = new ElevenLabsClient({ apiKey });
    let completed = 0;
    let failed = 0;
    let totalBytes = 0;
    let nextIndex = 0;

    async function worker() {
      while (nextIndex < toGenerate.length) {
        const idx = nextIndex++;
        const spec = toGenerate[idx];
        const diskPath = path.join(AUDIO_DIR, `${spec.id}.mp3`);
        const tmpPath = `${diskPath}.tmp`;

        try {
          const buf = await generateClipBuffer(client, spec.ttsText);
          fs.writeFileSync(tmpPath, buf);
          fs.renameSync(tmpPath, diskPath);
          completed++;
          totalBytes += buf.byteLength;
          if (completed % 20 === 0 || completed === toGenerate.length) {
            console.log(
              `  [${completed}/${toGenerate.length}] ${spec.id}.mp3 (${(buf.byteLength / 1024).toFixed(1)} KB) — "${spec.ttsText}"`
            );
          }
        } catch (err) {
          failed++;
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`  [FAILED] ${spec.id} ("${spec.ttsText}"): ${msg}`);
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(args.concurrency, toGenerate.length) }, () =>
        worker()
      )
    );

    console.log(
      `\nGeneration finished: ${completed} succeeded, ${failed} failed, ${(totalBytes / (1024 * 1024)).toFixed(2)} MB written.`
    );
    if (failed > 0) {
      console.error(
        "Some clips failed. Re-run `npm run audio:generate` to resume only missing clips."
      );
    }
  } else {
    console.log("All clips already exist as valid MP3 files on disk — skipping synthesis.");
  }

  console.log("\nSyncing PostgreSQL (`static_audio_clip` & `aac_tile`) and manifests...");
  const { clipsSynced, tilesUpdated } = await syncDatabase(specs);
  writeManifests(specs);
  console.log(
    `Synced ${clipsSynced} clips in static_audio_clip and updated ${tilesUpdated} distinct tile groups in aac_tile.`
  );

  const ok = await verifyAll();
  if (!ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
