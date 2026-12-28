import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  detectNonEnglish,
  detectSourceLanguage,
  type TranslatableSection,
} from "@/lib/translate";

const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 160;
const MAX_SECTIONS = 16;
const MAX_SECTION_CHARS = 2400;
// MyMemory free GET API caps `q` at ~500 bytes (keep UTF-8 safe margin)
const MAX_CHUNK_CHARS = 380;
const CONCURRENCY = 4;

interface CacheEntry {
  sections: TranslatableSection[];
  provider: string;
  expiresAt: number;
}

const translationCache = new Map<string, CacheEntry>();

function makeCacheKey(sections: TranslatableSection[]): string {
  const hash = createHash("sha256");
  hash.update(`mymemory:${JSON.stringify(sections)}`);
  return hash.digest("hex");
}

function setCachedTranslation(
  key: string,
  sections: TranslatableSection[],
  provider: string
) {
  if (translationCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey) translationCache.delete(oldestKey);
  }
  translationCache.set(key, {
    sections,
    provider,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function getCachedTranslation(key: string): CacheEntry | null {
  const entry = translationCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    translationCache.delete(key);
    return null;
  }
  return entry;
}

/**
 * Masks fenced code blocks, inline code, and URLs with compact numeric tokens
 * so machine translation never mangles commands, paths, or links.
 */
function maskProtected(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const stash = (match: string) => {
    const id = tokens.length;
    tokens.push(match);
    return `[[#${id}#]]`;
  };

  let masked = text.replace(/```[\s\S]*?```/g, stash);
  masked = masked.replace(/`[^`\n]+`/g, stash);
  masked = masked.replace(/https?:\/\/[^\s)>\]"']+/g, stash);
  return { masked, tokens };
}

function unmaskProtected(text: string, tokens: string[]): string {
  return text.replace(/\[\[\s*#\s*(\d+)\s*#\s*\]\]/g, (orig, rawIdx) => {
    const idx = Number.parseInt(rawIdx, 10);
    return Number.isFinite(idx) && tokens[idx] !== undefined
      ? tokens[idx]
      : orig;
  });
}

/** Splits text into chunks <= MAX_CHUNK_CHARS on newline / sentence boundaries. */
function splitIntoChunks(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];

  const chunks: string[] = [];
  const lines = text.split("\n");
  let current = "";

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= MAX_CHUNK_CHARS) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (line.length <= MAX_CHUNK_CHARS) {
      current = line;
    } else {
      // Split very long single lines cleanly on punctuation or hard limit
      let rest = line;
      while (rest.length > MAX_CHUNK_CHARS) {
        let cut = rest.slice(0, MAX_CHUNK_CHARS);
        const lastBreak = Math.max(
          cut.lastIndexOf("。"),
          cut.lastIndexOf("！"),
          cut.lastIndexOf("？"),
          cut.lastIndexOf("."),
          cut.lastIndexOf("；"),
          cut.lastIndexOf(" ")
        );
        if (lastBreak > MAX_CHUNK_CHARS * 0.45) {
          cut = rest.slice(0, lastBreak + 1);
        }
        chunks.push(cut);
        rest = rest.slice(cut.length);
      }
      current = rest;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

async function translateChunkMyMemory(
  chunk: string,
  sourceLang: string
): Promise<string | null> {
  const trimmed = chunk.trim();
  if (!trimmed || !detectNonEnglish(trimmed)) return chunk;

  const params = new URLSearchParams({
    q: chunk,
    langpair: `${sourceLang}|en`,
  });
  const contactEmail = process.env.MYMEMORY_EMAIL?.trim();
  if (contactEmail) {
    params.set("de", contactEmail);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${MYMEMORY_ENDPOINT}?${params.toString()}`, {
      method: "GET",
      headers: { "User-Agent": "SkillsGallery/1.0" },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };

    const translated = data.responseData?.translatedText;
    if (!translated || data.responseStatus === 429) return null;
    if (/MYMEMORY WARNING/i.test(translated)) return null;

    return translated;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

async function translateMarkdownField(
  text: string,
  sourceLang: string
): Promise<{ text: string; translatedAny: boolean }> {
  if (!text || !detectNonEnglish(text)) {
    return { text, translatedAny: false };
  }

  const { masked, tokens } = maskProtected(text);
  const chunks = splitIntoChunks(masked);

  const translatedChunks = await mapWithConcurrency(
    chunks,
    CONCURRENCY,
    async (chunk) => {
      if (!detectNonEnglish(chunk)) return { out: chunk, ok: false };
      const out = await translateChunkMyMemory(chunk, sourceLang);
      return { out: out ?? chunk, ok: out !== null };
    }
  );

  const translatedAny = translatedChunks.some((c) => c.ok);
  const joined = translatedChunks.map((c) => c.out).join("\n");
  return {
    text: unmaskProtected(joined, tokens),
    translatedAny,
  };
}

export async function POST(request: NextRequest) {
  let body: { sections?: unknown };
  try {
    body = (await request.json()) as { sections?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(body.sections) || body.sections.length === 0) {
    return NextResponse.json({ error: "No sections provided." }, { status: 400 });
  }

  const sanitized: TranslatableSection[] = body.sections
    .slice(0, MAX_SECTIONS)
    .map((s) => {
      const item = s as Partial<TranslatableSection>;
      return {
        heading:
          typeof item.heading === "string" ? item.heading.slice(0, 180) : "",
        body:
          typeof item.body === "string"
            ? item.body.slice(0, MAX_SECTION_CHARS)
            : "",
      };
    });

  if (sanitized.every((s) => !s.heading.trim() && !s.body.trim())) {
    return NextResponse.json({ error: "Empty sections." }, { status: 400 });
  }

  const cacheKey = makeCacheKey(sanitized);
  const cached = getCachedTranslation(cacheKey);
  if (cached) {
    return NextResponse.json({
      sections: cached.sections,
      provider: cached.provider,
      cached: true,
    });
  }

  const combinedSample = sanitized
    .map((s) => `${s.heading}\n${s.body}`)
    .join("\n")
    .slice(0, 5000);

  if (!detectNonEnglish(combinedSample)) {
    return NextResponse.json({
      sections: sanitized,
      provider: "mymemory",
      cached: false,
    });
  }

  const sourceLang = detectSourceLanguage(combinedSample);
  let anyTranslated = false;

  const translatedSections = await mapWithConcurrency(
    sanitized,
    CONCURRENCY,
    async (section) => {
      const [headingRes, bodyRes] = await Promise.all([
        translateMarkdownField(section.heading, sourceLang),
        translateMarkdownField(section.body, sourceLang),
      ]);
      if (headingRes.translatedAny || bodyRes.translatedAny) {
        anyTranslated = true;
      }
      return {
        heading: headingRes.text,
        body: bodyRes.text,
      };
    }
  );

  if (!anyTranslated) {
    return NextResponse.json(
      {
        error:
          "Free translation limit reached for today. Showing original text.",
        reason: "daily_limit",
      },
      { status: 429 }
    );
  }

  setCachedTranslation(cacheKey, translatedSections, "mymemory");
  return NextResponse.json({
    sections: translatedSections,
    provider: "mymemory",
    cached: false,
  });
}
