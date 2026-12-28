import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { PublicProfile, Skill } from "@/types/database";
import { SKILL_CATEGORIES } from "@/types/database";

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

  if (q) {
    // Strip PostgREST control characters so multi-word or punctuated queries never 500
    const safe = q.replace(/[,()%_]/g, " ").replace(/\s+/g, " ").trim();
    if (safe) {
      const orParts = [
        `title.ilike.%${safe}%`,
        `slug.ilike.%${safe}%`,
        `summary.ilike.%${safe}%`,
        `description.ilike.%${safe}%`,
        `author_name.ilike.%${safe}%`,
        `source_repo.ilike.%${safe}%`,
      ];
      if (/^[a-z0-9-]+$/i.test(safe)) {
        orParts.push(`tags.cs.{${safe}}`);
      }
      queryBuilder = queryBuilder.or(orParts.join(","));
    }
  }

  const { data, error, count } = await queryBuilder.range(
    offset,
    offset + limit - 1
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const skills = (data ?? []) as unknown as Skill[];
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

  const total = count ?? offset + skillsWithAuthors.length;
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
