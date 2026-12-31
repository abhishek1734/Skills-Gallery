import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { PublicProfile, Skill } from "@/types/database";
import { SKILL_CATEGORIES } from "@/types/database";
import {
  buildSupabaseTokenGroups,
  scoreNormalizedSearch,
} from "@/lib/search-match";

const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 40;

export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return NextResponse.json(
      { error: "Supabase environment variables are not configured." },
      { status: 500 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const rawOffset = Number.parseInt(sp.get("offset") ?? "0", 10);
  const rawLimit = Number.parseInt(sp.get("limit") ?? String(DEFAULT_LIMIT), 10);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, MAX_LIMIT)
      : DEFAULT_LIMIT;

  const category = sp.get("category");
  const tag = sp.get("tag");
  const q = (sp.get("q") ?? "").trim().toLowerCase();
  const sort = (sp.get("sort") ?? "popular").toLowerCase();

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false },
  });

  // Slim column projection: exclude heavy markdown blobs (instructions, generated_guide) for fast gallery & search responses
  const CARD_COLUMNS =
    "id,slug,title,description,summary,category,tags,compatible_tools,agent_compatibility,license,license_allows_full,audit_status,installs,stars,like_count,preview_url,preview_type,source_url,source_repo,skill_path,author_id,author_name,is_sample,status,repo_updated_at,created_at,updated_at";

  let queryBuilder = supabase
    .from("skills")
    .select(CARD_COLUMNS, { count: "exact" })
    .eq("status", "approved");

  if (sort === "newest") {
    queryBuilder = queryBuilder.order("created_at", { ascending: false });
  } else if (sort === "trending") {
    queryBuilder = queryBuilder
      .order("repo_updated_at", { ascending: false, nullsFirst: false })
      .order("installs", { ascending: false, nullsFirst: false })
      .order("like_count", { ascending: false });
  } else if (sort === "stars") {
    queryBuilder = queryBuilder
      .order("stars", { ascending: false, nullsFirst: false })
      .order("installs", { ascending: false, nullsFirst: false });
  } else {
    // Default: "popular" (installs + stars + likes)
    queryBuilder = queryBuilder
      .order("installs", { ascending: false, nullsFirst: false })
      .order("stars", { ascending: false, nullsFirst: false })
      .order("like_count", { ascending: false });
  }

  if (category && category !== "All" && SKILL_CATEGORIES.includes(category as (typeof SKILL_CATEGORIES)[number])) {
    queryBuilder = queryBuilder.eq("category", category);
  }

  if (tag && tag !== "All") {
    queryBuilder = queryBuilder.contains("tags", [tag.toLowerCase()]);
  }

  const tokenGroups = q ? buildSupabaseTokenGroups(q) : [];

  if (q && tokenGroups.length > 0) {
    // Chain one `.or(...)` per token group (SQL AND across tokens, OR across stems within each token)
    // so common words like "ai" never crowd out newer 0-install skills like "Remove-ai-slop".
    for (const group of tokenGroups) {
      const orParts: string[] = [];
      for (const term of group) {
        orParts.push(`title.ilike.%${term}%`);
        orParts.push(`slug.ilike.%${term}%`);
        orParts.push(`summary.ilike.%${term}%`);
        orParts.push(`description.ilike.%${term}%`);
        orParts.push(`author_name.ilike.%${term}%`);
        orParts.push(`source_repo.ilike.%${term}%`);
        if (/^[a-z0-9-]+$/i.test(term)) {
          orParts.push(`tags.cs.{${term}}`);
        }
      }
      queryBuilder = queryBuilder.or(orParts.join(","));
    }
  }

  let skills: Skill[] = [];
  let totalCount = 0;

  if (q && tokenGroups.length > 0) {
    // Fetch a generous candidate pool so fuzzy scoring ranks best matches accurately
    const poolSize = Math.max(offset + limit * 4, 240);
    const { data, error } = await queryBuilder.range(0, poolSize - 1);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const candidates = (data ?? []) as unknown as Skill[];
    const scored = candidates
      .map((skill) => ({
        skill,
        score: scoreNormalizedSearch(skill, q),
      }))
      .filter((entry) => entry.score > 0);

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aPop = (a.skill.installs ?? 0) + (a.skill.stars ?? 0) * 0.1 + (a.skill.like_count ?? 0) * 10;
      const bPop = (b.skill.installs ?? 0) + (b.skill.stars ?? 0) * 0.1 + (b.skill.like_count ?? 0) * 10;
      return bPop - aPop;
    });

    totalCount = scored.length;
    skills = scored.slice(offset, offset + limit).map((entry) => entry.skill);
  } else {
    const { data, error, count } = await queryBuilder.range(
      offset,
      offset + limit - 1
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    skills = (data ?? []) as unknown as Skill[];
    totalCount = count ?? skills.length;
  }

  const authorIds = Array.from(
    new Set(skills.map((s) => s.author_id).filter((id): id is string => Boolean(id)))
  );

  const authorMap = new Map<string, Pick<PublicProfile, "name" | "avatar">>();
  if (authorIds.length > 0) {
    const { data: authorsData } = await supabase
      .from("public_profiles")
      .select("id, name, avatar")
      .in("id", authorIds);

    for (const author of (authorsData ?? []) as PublicProfile[]) {
      authorMap.set(author.id, { name: author.name, avatar: author.avatar });
    }
  }

  const skillsWithAuthors = skills.map((skill) => ({
    ...skill,
    author: (skill.author_id && authorMap.get(skill.author_id)) || {
      name: skill.is_sample ? "Skills Gallery" : "Community",
      avatar: null,
    },
  }));

  const total = totalCount ?? offset + skillsWithAuthors.length;
  const hasMore = offset + skillsWithAuthors.length < total;

  return NextResponse.json(
    {
      skills: skillsWithAuthors,
      total,
      hasMore,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
      },
    }
  );
}
