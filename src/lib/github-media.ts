export interface DiscoveredMedia {
  url: string;
  type: "image" | "video";
  score: number;
  source: "readme" | "skill-readme";
}

const BADGE_HOST_PATTERNS = [
  /shields\.io/i,
  /img\.shields\.io/i,
  /badgen\.net/i,
  /badge\.fury\.io/i,
  /coveralls\.io/i,
  /codecov\.io/i,
  /travis-ci\./i,
  /circleci\.com/i,
  /david-dm\.org/i,
  /snyk\.io\/test/i,
  /star-history\.com/i,
  /api\.star-history\.com/i,
  /vercel\.com\/button/i,
  /deploy-with-vercel/i,
  /buymeacoffee\.com/i,
  /ko-fi\.com/i,
  /opencollective\.com/i,
  /patreon\.com/i,
  /github\.com\/[^/]+\/[^/]+\/actions\/workflows\/.+\/badge/i,
  /github\.com\/[^/]+\/[^/]+\/workflows\/.+\/badge/i,
  /visitor-badge/i,
  /hits\.seeyoufarm/i,
  /komarev\.com\/ghpvc/i,
  /trendshift\.io\/api\/badge/i,
  /api\.producthunt\.com\/widgets/i,
  /contrib\.rocks/i,
  /avatars\.githubusercontent\.com/i,
  /github\.com\/[^/?#]+\.png/i,
  /twitter\.com\/favicon/i,
  /discordapp\.com\/api\/guilds/i,
  /skill\.sh\/badge/i,
  /glama\.ai\/mcp\/servers\/.+\/badge/i,
  /smithery\.ai\/badge/i,
];

const BAD_PATH_PATTERNS = [
  /\bbadge\b/i,
  /\bsponsor/i,
  /\bdonat/i,
  /\bdiscord\b/i,
  /\btwitter\b/i,
  /\bfavicon\b/i,
  /\bshield\b/i,
  /\/badge\.svg/i,
  /1x1|pixel|spacer|tracker/i,
];

const GOOD_MEDIA_KEYWORDS = [
  "banner",
  "cover",
  "hero",
  "preview",
  "demo",
  "screenshot",
  "thumb",
  "thumbnail",
  "overview",
  "showcase",
  "header",
  "social",
  "og",
  "example",
  "output",
  "ui",
  "screen",
];

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov)(?:[?#].*)?$/i;
const IMAGE_EXTENSIONS = /\.(gif|png|jpe?g|webp|avif)(?:[?#].*)?$/i;
const SVG_EXTENSION = /\.svg(?:[?#].*)?$/i;

export function parseGithubRepoParts(
  sourceRepo?: string | null,
  sourceUrl?: string | null
): { owner: string; repo: string; subDir?: string } | null {
  if (sourceRepo) {
    const clean = sourceRepo.trim().replace(/^https?:\/\/github\.com\//i, "");
    const parts = clean.split("/").filter(Boolean);
    if (parts.length >= 2) {
      return {
        owner: parts[0],
        repo: parts[1].replace(/\.git$/i, ""),
      };
    }
  }

  if (sourceUrl) {
    const match = sourceUrl.match(
      /github\.com\/([^/?#]+)\/([^/?#]+)(?:\/(?:tree|blob)\/[^/]+\/(.+?))?(?:[?#]|$)/i
    );
    if (match?.[1] && match?.[2]) {
      return {
        owner: match[1],
        repo: match[2].replace(/\.git$/i, ""),
        subDir: match[3]
          ? match[3].replace(/\/(SKILL|README)\.md$/i, "").replace(/\/+$/, "")
          : undefined,
      };
    }
  }

  return null;
}

function isDisallowedUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (!url) return true;
  if (url.startsWith("data:") || url.startsWith("#") || url.startsWith("mailto:")) {
    return true;
  }
  if (BADGE_HOST_PATTERNS.some((re) => re.test(url))) return true;
  if (BAD_PATH_PATTERNS.some((re) => re.test(url))) return true;
  return false;
}

function resolveGithubAssetUrl(
  rawUrl: string,
  owner: string,
  repo: string,
  branch: string,
  baseDir: string
): string | null {
  let cleaned = rawUrl.trim().replace(/^<|>$/g, "");
  // Strip optional markdown title: image.png "Title"
  cleaned = cleaned.split(/\s+["']/)[0].trim();
  if (!cleaned || isDisallowedUrl(cleaned)) return null;

  // Convert github.com/owner/repo/blob/branch/path → raw.githubusercontent.com
  const blobMatch = cleaned.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i
  );
  if (blobMatch) {
    const raw = `https://raw.githubusercontent.com/${blobMatch[1]}/${blobMatch[2]}/${blobMatch[3]}/${blobMatch[4]}`;
    return isDisallowedUrl(raw) ? null : raw;
  }

  // Already a full https/http URL
  if (/^https?:\/\//i.test(cleaned)) {
    // Allow raw.githubusercontent.com, user-attachments, githubusercontent, CDNs
    if (cleaned.startsWith("http://")) {
      cleaned = cleaned.replace(/^http:\/\//i, "https://");
    }
    return isDisallowedUrl(cleaned) ? null : cleaned;
  }

  // Resolve relative path against repo root / baseDir
  if (cleaned.startsWith("//")) {
    return `https:${cleaned}`;
  }

  let rel = cleaned;
  if (rel.startsWith("/")) {
    rel = rel.slice(1);
  } else if (baseDir) {
    rel = `${baseDir}/${rel}`;
  }

  // Normalize ./ and ../ segments safely
  const segments: string[] = [];
  for (const part of rel.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      segments.pop();
    } else {
      segments.push(part);
    }
  }
  if (segments.length === 0) return null;

  const encodedPath = segments.map((s) => encodeURIComponent(decodeURIComponentSafe(s))).join("/");
  const resolved = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${encodedPath}`;
  return isDisallowedUrl(resolved) ? null : resolved;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function scoreMediaCandidate(
  url: string,
  alt: string,
  type: "image" | "video",
  isSkillLocal: boolean
): number {
  const lower = `${url} ${alt}`.toLowerCase();
  let score = 0;

  if (type === "video") score += 45;
  else if (/\.gif(?:[?#].*)?$/i.test(url)) score += 42;
  else if (/\.webp(?:[?#].*)?$/i.test(url)) score += 26;
  else if (/\.png(?:[?#].*)?$/i.test(url)) score += 24;
  else if (/\.jpe?g(?:[?#].*)?$/i.test(url)) score += 22;
  else if (/\.avif(?:[?#].*)?$/i.test(url)) score += 20;
  else if (SVG_EXTENSION.test(url)) score -= 25;

  if (isSkillLocal) score += 16;

  for (const kw of GOOD_MEDIA_KEYWORDS) {
    if (lower.includes(kw)) {
      score += 12;
      break;
    }
  }

  // GitHub user-attachments are almost always real demo videos/screenshots
  if (/user-attachments\/assets/i.test(url)) {
    score += 32;
  }

  // Slightly penalize generic logos so banners/demos/screenshots win
  if (/\blogo\b/i.test(lower) && !/banner|cover|hero|demo|preview/i.test(lower)) {
    score -= 10;
  }

  return score;
}

export function extractMediaFromMarkdown(
  markdown: string,
  owner: string,
  repo: string,
  branch: string,
  baseDir = "",
  source: "readme" | "skill-readme" = "readme"
): DiscoveredMedia[] {
  const results: DiscoveredMedia[] = [];
  const seen = new Set<string>();
  const isSkillLocal = source === "skill-readme";

  const add = (rawUrl: string, alt: string, forceType?: "image" | "video") => {
    const resolved = resolveGithubAssetUrl(rawUrl, owner, repo, branch, baseDir);
    if (!resolved || seen.has(resolved)) return;

    const isVideo =
      forceType === "video" || VIDEO_EXTENSIONS.test(resolved);
    const isImage =
      !isVideo &&
      (forceType === "image" ||
        IMAGE_EXTENSIONS.test(resolved) ||
        /user-attachments\/assets/i.test(resolved));

    // Skip plain SVGs unless they clearly look like a banner/cover/preview
    if (
      !isVideo &&
      SVG_EXTENSION.test(resolved) &&
      !/banner|cover|hero|preview|screenshot/i.test(`${resolved} ${alt}`)
    ) {
      return;
    }

    if (!isVideo && !isImage) return;

    const type: "image" | "video" = isVideo ? "video" : "image";
    seen.add(resolved);
    results.push({
      url: resolved,
      type,
      score: scoreMediaCandidate(resolved, alt, type, isSkillLocal),
      source,
    });
  };

  // 1. HTML <video src="..."> and <source src="...">
  const videoTagRe = /<(?:video|source)[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = videoTagRe.exec(markdown)) !== null) {
    add(m[1], "video", "video");
  }

  // 2. HTML <img src="..." alt="...">
  const imgTagRe = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  while ((m = imgTagRe.exec(markdown)) !== null) {
    const altMatch = m[0].match(/alt=["']([^"']*)["']/i);
    // Skip explicit tiny icons/badges (e.g. width="16" or height="20")
    const widthMatch = m[0].match(/width=["']?(\d+)(?:px)?["']?/i);
    if (widthMatch && Number(widthMatch[1]) > 0 && Number(widthMatch[1]) < 120) {
      continue;
    }
    add(m[1], altMatch?.[1] ?? "", "image");
  }

  // 3. Markdown images: ![alt](url)
  const mdImgRe = /!\[([^\]]*)\]\(([^)\s]+(?:\s+["'][^"']*["'])?)\)/g;
  while ((m = mdImgRe.exec(markdown)) !== null) {
    add(m[2], m[1] ?? "");
  }

  // 4. Bare GitHub user-attachment URLs (GitHub auto-renders these as videos/images)
  const attachmentRe =
    /https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]+/gi;
  while ((m = attachmentRe.exec(markdown)) !== null) {
    add(m[0], "demo");
  }

  return results;
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 3500
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "SkillsGallery/1.0" },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 0 ? text.slice(0, 120_000) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Discovers the best thumbnail, GIF, video, cover, or banner for a skill
 * directly from raw.githubusercontent.com README files (zero REST API quota).
 */
export async function fetchGithubSkillMedia(params: {
  sourceRepo?: string | null;
  sourceUrl?: string | null;
  skillPath?: string | null;
}): Promise<{ url: string; type: "image" | "video" } | null> {
  const parsed = parseGithubRepoParts(params.sourceRepo, params.sourceUrl);
  if (!parsed) return null;

  const { owner, repo } = parsed;
  const rawSkillDir = params.skillPath
    ? params.skillPath.replace(/\/(SKILL|README)\.md$/i, "").replace(/^\/+|\/+$/g, "")
    : parsed.subDir || "";

  const branches = ["main", "master"];
  const candidates: DiscoveredMedia[] = [];

  // Try skill-local README.md first, then root README.md
  for (const branch of branches) {
    if (rawSkillDir) {
      const localReadme = await fetchTextWithTimeout(
        `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rawSkillDir}/README.md`
      );
      if (localReadme) {
        candidates.push(
          ...extractMediaFromMarkdown(
            localReadme,
            owner,
            repo,
            branch,
            rawSkillDir,
            "skill-readme"
          )
        );
      }
    }

    const rootReadme = await fetchTextWithTimeout(
      `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/README.md`
    );
    if (rootReadme) {
      candidates.push(
        ...extractMediaFromMarkdown(rootReadme, owner, repo, branch, "", "readme")
      );
      // Found a valid branch README, no need to probe the fallback branch
      break;
    }

    if (candidates.length > 0) break;
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best.score < 5) return null;

  return { url: best.url, type: best.type };
}
