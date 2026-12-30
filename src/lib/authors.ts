import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { SkillWithAuthor } from "@/lib/skills";
import { parseGithubRepoParts } from "@/lib/github-media";
import type { PublicProfile, Skill } from "@/types/database";

export interface AuthorGithubProfile {
  login: string;
  name: string | null;
  avatarUrl: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string | null;
  twitterUsername: string | null;
  followers: number;
  following: number;
  publicRepos: number;
  createdAt: string | null;
  htmlUrl: string;
}

export interface RepoMetrics {
  stars: number;
  forks: number;
}

export interface RankedAuthorSkill {
  skill: SkillWithAuthor;
  stars: number;
  forks: number;
}

function slugifyHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

const AUTHOR_CANONICAL_SLUGS: Record<string, string> = {
  "abhishek kumar": "abhishek1734",
  "abhishek-kumar": "abhishek1734",
  abhishek1734: "abhishek1734",
};

/**
 * Returns the canonical URL slug for a skill's author:
 * prefers the GitHub repo owner login when available, otherwise maps known
 * canonical handles or slugifies the author name.
 */
export function getAuthorSlug(skill: SkillWithAuthor): string {
  const gh = parseGithubRepoParts(skill.source_repo, skill.source_url);
  if (gh?.owner) {
    return gh.owner.toLowerCase();
  }
  const fallback =
    skill.author_name?.trim() || skill.author.name?.trim() || "community";
  const lower = fallback.toLowerCase();
  const slug = slugifyHandle(fallback) || "community";
  return AUTHOR_CANONICAL_SLUGS[lower] ?? AUTHOR_CANONICAL_SLUGS[slug] ?? slug;
}

export function getAuthorDisplayName(skill: SkillWithAuthor): string {
  const gh = parseGithubRepoParts(skill.source_repo, skill.source_url);
  return (
    skill.author_name?.trim() ||
    gh?.owner ||
    skill.author.name?.trim() ||
    "Community"
  );
}

const AUTHOR_ALIASES: Record<string, string[]> = {
  abhishek1734: ["abhishek-kumar", "abhishek kumar"],
  "abhishek-kumar": ["abhishek1734"],
};

function getAuthorMatchTokens(raw: string): string[] {
  const normalized = decodeURIComponent(raw).trim().toLowerCase();
  const slug = slugifyHandle(normalized);
  const tokens = new Set<string>([normalized, slug]);
  for (const alias of AUTHOR_ALIASES[normalized] ?? []) {
    tokens.add(alias);
    tokens.add(slugifyHandle(alias));
  }
  for (const alias of AUTHOR_ALIASES[slug] ?? []) {
    tokens.add(alias);
    tokens.add(slugifyHandle(alias));
  }
  return Array.from(tokens).filter(Boolean);
}

export function skillMatchesAuthor(
  skill: SkillWithAuthor,
  authorParam: string
): boolean {
  const targets = getAuthorMatchTokens(authorParam);
  if (targets.length === 0) return false;

  const skillSlug = getAuthorSlug(skill);
  const byNameRaw = (skill.author_name?.trim() || skill.author.name?.trim() || "").toLowerCase();
  const byNameSlug = slugifyHandle(byNameRaw);

  for (const target of targets) {
    if (skillSlug === target) return true;
    if (byNameRaw && byNameRaw === target) return true;
    if (byNameSlug && byNameSlug === target) return true;
  }

  return false;
}

function githubHeaders(): HeadersInit {
  const token = process.env.GITHUB_TOKEN?.trim();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "SkillsGallery/1.0",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchGithubAuthorProfile(
  login: string
): Promise<AuthorGithubProfile | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("skills", `author-${login.toLowerCase()}`);

  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i.test(login)) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(
      `https://api.github.com/users/${encodeURIComponent(login)}`,
      {
        headers: githubHeaders(),
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;

    const blogRaw = typeof data.blog === "string" ? data.blog.trim() : "";
    const blog = blogRaw
      ? /^https?:\/\//i.test(blogRaw)
        ? blogRaw
        : `https://${blogRaw}`
      : null;

    return {
      login: String(data.login ?? login),
      name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : null,
      avatarUrl:
        typeof data.avatar_url === "string" ? data.avatar_url : null,
      bio: typeof data.bio === "string" && data.bio.trim() ? data.bio.trim() : null,
      company:
        typeof data.company === "string" && data.company.trim()
          ? data.company.trim()
          : null,
      location:
        typeof data.location === "string" && data.location.trim()
          ? data.location.trim()
          : null,
      blog,
      twitterUsername:
        typeof data.twitter_username === "string" &&
        data.twitter_username.trim()
          ? data.twitter_username.trim()
          : null,
      followers: Number(data.followers ?? 0) || 0,
      following: Number(data.following ?? 0) || 0,
      publicRepos: Number(data.public_repos ?? 0) || 0,
      createdAt:
        typeof data.created_at === "string" ? data.created_at : null,
      htmlUrl:
        typeof data.html_url === "string"
          ? data.html_url
          : `https://github.com/${encodeURIComponent(login)}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchReposMetrics(
  repoSlugs: string[]
): Promise<Record<string, RepoMetrics>> {
  "use cache";
  cacheLife("hours");
  cacheTag("skills", "repo-metrics");

  const unique = Array.from(
    new Set(repoSlugs.map((r) => r.trim().toLowerCase()).filter(Boolean))
  ).slice(0, 12);

  const out: Record<string, RepoMetrics> = {};
  if (unique.length === 0) return out;

  await Promise.all(
    unique.map(async (slug) => {
      const [owner, repo] = slug.split("/");
      if (!owner || !repo) return;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
          {
            headers: githubHeaders(),
            signal: controller.signal,
          }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          stargazers_count?: number;
          forks_count?: number;
        };
        out[slug] = {
          stars: Number(data.stargazers_count ?? 0) || 0,
          forks: Number(data.forks_count ?? 0) || 0,
        };
      } catch {
        // leave empty on error/timeout
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return out;
}

/**
 * Queries approved skills directly in Supabase for a given author slug/handle
 * so authors beyond the 1,000-row PostgREST default cap always resolve cleanly.
 */
export async function getSkillsByAuthor(
  authorParam: string
): Promise<SkillWithAuthor[]> {
  "use cache";
  cacheLife("minutes");
  const normalized = decodeURIComponent(authorParam).trim().toLowerCase();
  cacheTag("skills", `author-skills-${normalized}`);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || !normalized) return [];

  // Build safe filter clauses for the handle and any known aliases (e.g. abhishek1734 -> abhishek kumar)
  const matchTokens = getAuthorMatchTokens(normalized)
    .map((t) => t.replace(/[^a-z0-9 _-]/g, "").trim())
    .filter(Boolean);
  if (matchTokens.length === 0) return [];

  const orClauses = matchTokens.flatMap((tok) => {
    const urlTok = tok.replace(/\s+/g, "-");
    return [
      `source_repo.ilike.${urlTok}/%`,
      `source_url.ilike.%github.com/${urlTok}/%`,
      `author_name.ilike.%${tok}%`,
    ];
  });

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false },
  });

  // Query by source_repo prefix, source_url containing /handle/, and author_name
  const { data, error } = await supabase
    .from("skills")
    .select("*")
    .eq("status", "approved")
    .or(Array.from(new Set(orClauses)).join(","))
    .order("stars", { ascending: false })
    .limit(500);

  if (error || !data) return [];

  const rows = data as Skill[];
  const authorIds = Array.from(
    new Set(rows.map((s) => s.author_id).filter((id): id is string => Boolean(id)))
  );
  const authorMap = new Map<string, Pick<PublicProfile, "name" | "avatar">>();

  if (authorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("public_profiles")
      .select("id, name, avatar")
      .in("id", authorIds);
    for (const p of (profiles ?? []) as PublicProfile[]) {
      authorMap.set(p.id, { name: p.name, avatar: p.avatar });
    }
  }

  const withAuthors: SkillWithAuthor[] = rows.map((skill) => ({
    ...skill,
    author: (skill.author_id && authorMap.get(skill.author_id)) || {
      name: skill.author_name?.trim() || (skill.is_sample ? "Skills Gallery" : "Community"),
      avatar: skill.author_avatar_url ?? null,
    },
  }));

  // Exact match filter to avoid partial substring false positives (e.g. "dan" matching "daniel")
  const exactMatches = withAuthors.filter((s) => skillMatchesAuthor(s, normalized));
  return exactMatches;
}

