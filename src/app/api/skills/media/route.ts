import { NextResponse } from "next/server";
import { fetchGithubSkillMedia } from "@/lib/github-media";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MISS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_CACHE_ENTRIES = 1000;

interface CacheEntry {
  media: { url: string; type: "image" | "video" } | null;
  expiresAt: number;
}

const mediaCache = new Map<string, CacheEntry>();

function pruneCache() {
  if (mediaCache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of mediaCache) {
    if (v.expiresAt < now || mediaCache.size > MAX_CACHE_ENTRIES) {
      mediaCache.delete(k);
    }
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const repo = searchParams.get("repo")?.trim() || null;
  const sourceUrl = searchParams.get("url")?.trim() || null;
  const skillPath = searchParams.get("path")?.trim() || null;

  if (!repo && !sourceUrl) {
    return NextResponse.json({ media: null }, { status: 400 });
  }

  const cacheKey = `${repo ?? ""}|${sourceUrl ?? ""}|${skillPath ?? ""}`;
  const cached = mediaCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(
      { media: cached.media },
      {
        headers: {
          "Cache-Control":
            "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
        },
      }
    );
  }

  const media = await fetchGithubSkillMedia({
    sourceRepo: repo,
    sourceUrl,
    skillPath,
  });

  pruneCache();
  mediaCache.set(cacheKey, {
    media,
    expiresAt: Date.now() + (media ? CACHE_TTL_MS : MISS_TTL_MS),
  });

  return NextResponse.json(
    { media },
    {
      headers: {
        "Cache-Control": media
          ? "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800"
          : "public, max-age=21600, s-maxage=21600, stale-while-revalidate=86400",
      },
    }
  );
}
