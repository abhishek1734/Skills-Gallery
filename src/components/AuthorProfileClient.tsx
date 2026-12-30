"use client";

import { GitFork, Star } from "lucide-react";
import { useMemo, useState } from "react";
import { SkillCard } from "@/components/SkillCard";
import type { RankedAuthorSkill } from "@/lib/authors";

type AuthorSort = "combined" | "stars" | "forks" | "likes" | "newest";

interface AuthorProfileClientProps {
  items: RankedAuthorSkill[];
  authorDisplay: string;
}

function formatCompact(n: number): string {
  if (n >= 1000) {
    const val = n / 1000;
    return `${val >= 10 ? val.toFixed(0) : val.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return n.toLocaleString();
}

const SORT_OPTIONS: { id: AuthorSort; label: string }[] = [
  { id: "combined", label: "Stars & Forks" },
  { id: "stars", label: "Most starred" },
  { id: "forks", label: "Most forked" },
  { id: "likes", label: "Most liked" },
  { id: "newest", label: "Newest" },
];

export function AuthorProfileClient({
  items,
  authorDisplay,
}: AuthorProfileClientProps) {
  const [sort, setSort] = useState<AuthorSort>("combined");
  const [category, setCategory] = useState<string>("All");
  const [notice, setNotice] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) set.add(item.skill.category);
    return Array.from(set).sort();
  }, [items]);

  const sortedItems = useMemo(() => {
    const filtered =
      category === "All"
        ? items
        : items.filter((item) => item.skill.category === category);

    return [...filtered].sort((a, b) => {
      if (sort === "stars") {
        if (b.stars !== a.stars) return b.stars - a.stars;
        return b.forks - a.forks;
      }
      if (sort === "forks") {
        if (b.forks !== a.forks) return b.forks - a.forks;
        return b.stars - a.stars;
      }
      if (sort === "likes") {
        return (b.skill.like_count ?? 0) - (a.skill.like_count ?? 0);
      }
      if (sort === "newest") {
        return (
          new Date(b.skill.created_at).getTime() -
          new Date(a.skill.created_at).getTime()
        );
      }
      // Default: Stars & Forks combined ranking
      const scoreA = a.stars + a.forks * 2;
      const scoreB = b.stars + b.forks * 2;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return (b.skill.like_count ?? 0) - (a.skill.like_count ?? 0);
    });
  }, [items, category, sort]);

  function handleNotice(msg: string) {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 2400);
  }

  return (
    <section aria-labelledby="author-skills-heading" className="space-y-5">
      {/* Header row + sort controls */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="author-skills-heading"
            className="text-[18px] font-semibold tracking-tight text-foreground"
          >
            Skills by {authorDisplay}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {sortedItems.length}{" "}
            {sortedItems.length === 1 ? "skill" : "skills"} ranked by{" "}
            {sort === "combined"
              ? "GitHub stars and forks"
              : sort === "stars"
                ? "most starred"
                : sort === "forks"
                  ? "most forked"
                  : sort === "likes"
                    ? "most liked"
                    : "newest first"}
            .
          </p>
        </div>

        <div
          role="group"
          aria-label="Sort author skills"
          className="flex flex-wrap items-center gap-1.5"
        >
          {SORT_OPTIONS.map((opt) => {
            const active = sort === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSort(opt.id)}
                className={`pressable inline-flex min-h-[34px] items-center rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  active
                    ? "bg-chip-active-bg text-chip-active-fg"
                    : "border border-border bg-background text-muted hover:bg-surface hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Category filter pills (only when author spans 2+ categories) */}
      {categories.length > 1 && (
        <div
          role="group"
          aria-label="Filter author skills by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          {["All", ...categories].map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(cat)}
                className={`pressable inline-flex min-h-[32px] items-center rounded-full px-3 py-1 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  active
                    ? "bg-foreground text-background"
                    : "bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {/* Ranked grid of skills */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sortedItems.map((entry, idx) => (
          <div key={entry.skill.id} className="flex flex-col">
            <div className="mb-1.5 flex items-center justify-between px-1 text-[12px] text-muted">
              <span className="font-mono font-semibold text-foreground/80">
                #{idx + 1}
              </span>
              <div className="flex items-center gap-2.5 tabular-nums">
                {entry.stars > 0 && (
                  <span
                    className="inline-flex items-center gap-1"
                    title={`${entry.stars.toLocaleString()} GitHub stars`}
                  >
                    <Star
                      size={12}
                      className="text-amber-500"
                      fill="currentColor"
                      aria-hidden="true"
                    />
                    <span>{formatCompact(entry.stars)}</span>
                  </span>
                )}
                {entry.forks > 0 && (
                  <span
                    className="inline-flex items-center gap-1"
                    title={`${entry.forks.toLocaleString()} GitHub forks`}
                  >
                    <GitFork size={12} aria-hidden="true" />
                    <span>{formatCompact(entry.forks)}</span>
                  </span>
                )}
              </div>
            </div>
            <SkillCard
              skill={{
                ...entry.skill,
                stars: entry.stars,
              }}
              index={idx}
              onNotice={handleNotice}
            />
          </div>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-foreground px-4 py-2 text-[13px] font-medium text-background shadow-lg"
        >
          {notice}
        </div>
      )}
    </section>
  );
}
