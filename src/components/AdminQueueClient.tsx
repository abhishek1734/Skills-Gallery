"use client";

import {
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Filter,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  SKILL_CATEGORIES,
  type Skill,
  type SkillStatus,
} from "@/types/database";
import { useAuth } from "@/components/AuthProvider";
import { ListPageSkeleton } from "@/components/Skeletons";

type QueueFilter = "pending" | "approved" | "rejected" | "all";
const PAGE_SIZE = 1000;
const INITIAL_VISIBLE_PER_CAT = 40;

export function AdminQueueClient() {
  const { user, profile, loading: authLoading, openAuthDialog } = useAuth();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [filter, setFilter] = useState<QueueFilter>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >({});
  const [expandedLimitByCat, setExpandedLimitByCat] = useState<
    Record<string, number>
  >({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = profile?.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    const supabase = createClient();

    async function loadAll() {
      setLoading(true);
      setError(null);
      const collected: Skill[] = [];
      let from = 0;

      while (active) {
        const { data, error: queryErr } = await supabase
          .from("skills")
          .select("*")
          .order("created_at", { ascending: false })
          .range(from, from + PAGE_SIZE - 1);

        if (!active) return;
        if (queryErr) {
          setError(queryErr.message);
          break;
        }

        const chunk = (data ?? []) as Skill[];
        collected.push(...chunk);
        if (chunk.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      if (active) {
        setSkills(collected);
        setLoading(false);
      }
    }

    void loadAll();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  async function updateStatus(id: string, nextStatus: SkillStatus) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/skills/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Update failed.");
      setSkills((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status: nextStatus } : s))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update skill.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeSkill(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/skills/${id}`, {
        method: "DELETE",
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Delete failed.");
      setSkills((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove skill.");
    } finally {
      setBusyId(null);
    }
  }

  const statusFiltered = useMemo(
    () =>
      filter === "all" ? skills : skills.filter((s) => s.status === filter),
    [skills, filter]
  );

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return statusFiltered.filter((skill) => {
      if (categoryFilter !== "All" && skill.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        skill.title,
        skill.description,
        skill.author_name ?? "",
        skill.category,
        skill.source_repo ?? "",
        ...(skill.tags ?? []),
        ...(skill.compatible_tools ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [statusFiltered, categoryFilter, searchQuery]);

  const groupedByCategory = useMemo(() => {
    const map = new Map<string, Skill[]>();
    for (const s of visible) {
      const key = s.category || "Uncategorized";
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    const orderedKeys = [
      ...SKILL_CATEGORIES.filter((c) => map.has(c)),
      ...Array.from(map.keys())
        .filter((k) => !SKILL_CATEGORIES.includes(k as (typeof SKILL_CATEGORIES)[number]))
        .sort(),
    ];
    return orderedKeys.map((cat) => ({
      category: cat,
      items: map.get(cat) ?? [],
    }));
  }, [visible]);

  function toggleCategory(cat: string) {
    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }

  function setAllCollapsed(collapsed: boolean) {
    const next: Record<string, boolean> = {};
    for (const g of groupedByCategory) next[g.category] = collapsed;
    setCollapsedCategories(next);
  }

  const anyExpanded = groupedByCategory.some(
    (g) => !collapsedCategories[g.category]
  );

  if (authLoading) {
    return <p className="text-[14px] text-muted">Checking permissions…</p>;
  }

  if (!user) {
    return (
      <div className="rounded-[12px] bg-surface px-6 py-14 text-center">
        <h2 className="text-[17px] font-medium text-foreground">
          Sign in required
        </h2>
        <p className="mt-1.5 text-[14px] text-muted">
          Only admins can review and approve submitted skills.
        </p>
        <button
          type="button"
          onClick={() => openAuthDialog("/admin")}
          className="btn-primary mt-5 inline-flex items-center px-5 py-2 text-[14px]"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="rounded-[12px] border border-border bg-surface/60 px-6 py-14 text-center">
        <ShieldAlert
          size={28}
          strokeWidth={1.75}
          className="mx-auto text-muted"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-[17px] font-medium text-foreground">
          Admin access required
        </h2>
        <p className="mt-1.5 text-[14px] text-muted">
          Your account does not have permission to access the review queue.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Status tabs + Admin badge */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(["pending", "approved", "rejected", "all"] as const).map((tab) => {
            const count =
              tab === "all"
                ? skills.length
                : skills.filter((s) => s.status === tab).length;
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`pressable inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium capitalize ${
                  active
                    ? "bg-chip-active-bg text-chip-active-fg"
                    : "bg-surface text-foreground/85 hover:bg-surface-hover"
                }`}
              >
                <span>{tab}</span>
                <span className="tabular-nums opacity-80">
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[12px] font-semibold text-primary">
          <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
          <span>Admin</span>
        </span>
      </div>

      {/* Search bar + Category filter + Collapse/Expand toggle */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, author, tag, agent, or repo…"
            aria-label="Search skills in review queue"
            className="min-h-[40px] w-full rounded-[10px] border border-input-border bg-background py-2 pr-9 pl-9 text-[13.5px] text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:flex-none">
            <Filter
              size={14}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="min-h-[40px] w-full appearance-none rounded-[10px] border border-input-border bg-background py-2 pr-8 pl-8 text-[13.5px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-[190px]"
            >
              <option value="All">All categories</option>
              {SKILL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
          </div>

          {groupedByCategory.length > 0 && (
            <button
              type="button"
              onClick={() => setAllCollapsed(anyExpanded)}
              className="btn-secondary min-h-[40px] shrink-0 px-3 text-[13px] font-medium"
            >
              {anyExpanded ? "Collapse all" : "Expand all"}
            </button>
          )}
        </div>
      </div>

      {/* Results count */}
      {!loading && (
        <p className="text-[12.5px] text-muted">
          Showing{" "}
          <span className="font-medium tabular-nums text-foreground">
            {visible.length.toLocaleString()}
          </span>{" "}
          {visible.length === 1 ? "skill" : "skills"} across{" "}
          <span className="font-medium tabular-nums text-foreground">
            {groupedByCategory.length}
          </span>{" "}
          {groupedByCategory.length === 1 ? "category" : "categories"}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[10px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-[13.5px] text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {loading ? (
        <ListPageSkeleton cards={6} />
      ) : groupedByCategory.length === 0 ? (
        <div className="rounded-[12px] bg-surface px-6 py-12 text-center text-[14px] text-muted">
          {searchQuery || categoryFilter !== "All"
            ? "No skills match your search or category filter."
            : `No ${filter === "all" ? "" : filter} skills in the queue.`}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByCategory.map(({ category, items }) => {
            const isCollapsed = Boolean(collapsedCategories[category]);
            const limit = expandedLimitByCat[category] ?? INITIAL_VISIBLE_PER_CAT;
            const shownItems = items.slice(0, limit);
            const remaining = items.length - shownItems.length;

            return (
              <section
                key={category}
                className="overflow-hidden rounded-[14px] border border-border bg-background"
              >
                <button
                  type="button"
                  onClick={() => toggleCategory(category)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center justify-between gap-3 bg-surface/55 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                >
                  <div className="flex items-center gap-2.5">
                    {isCollapsed ? (
                      <ChevronRight
                        size={16}
                        className="shrink-0 text-muted"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        size={16}
                        className="shrink-0 text-muted"
                        aria-hidden="true"
                      />
                    )}
                    <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
                      {category}
                    </h2>
                    <span className="rounded-full bg-background px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-muted ring-1 ring-border">
                      {items.length.toLocaleString()}
                    </span>
                  </div>
                  <span className="text-[12px] text-muted">
                    {isCollapsed ? "Expand" : "Collapse"}
                  </span>
                </button>

                {!isCollapsed && (
                  <ul className="divide-y divide-border">
                    {shownItems.map((skill) => {
                      const busy = busyId === skill.id;
                      return (
                        <li key={skill.id} className="p-4 sm:p-5">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/skills/${skill.slug}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-[15.5px] font-medium text-foreground transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                >
                                  <span>{skill.title}</span>
                                  <ExternalLink
                                    size={13}
                                    className="shrink-0 text-muted"
                                    aria-hidden="true"
                                  />
                                </Link>
                                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11.5px] font-medium capitalize text-foreground">
                                  {skill.status}
                                </span>
                              </div>
                              <p className="text-[13.5px] text-muted">
                                {skill.description}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                                {skill.author_name && (
                                  <span>Author: {skill.author_name}</span>
                                )}
                                {skill.license && (
                                  <span>License: {skill.license}</span>
                                )}
                                {skill.compatible_tools?.length > 0 && (
                                  <span>
                                    Agents: {skill.compatible_tools.join(", ")}
                                  </span>
                                )}
                                {skill.source_url && (
                                  <a
                                    href={skill.source_url}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    className="text-primary underline underline-offset-2"
                                  >
                                    Source
                                  </a>
                                )}
                              </div>
                              <details className="pt-1">
                                <summary className="cursor-pointer text-[12.5px] font-medium text-primary hover:underline">
                                  Preview SKILL.md instructions
                                </summary>
                                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-[10px] bg-surface p-3 font-mono text-[12px] text-foreground">
                                  {skill.instructions}
                                </pre>
                              </details>
                              {Array.isArray(skill.bundle_files) &&
                                skill.bundle_files.length > 0 && (
                                  <details className="pt-1">
                                    <summary className="cursor-pointer text-[12.5px] font-medium text-foreground hover:underline">
                                      Supporting files (
                                      {skill.bundle_files.length})
                                      {skill.bundle_files.some((f) =>
                                        f.path.startsWith("scripts/")
                                      ) && (
                                        <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                          Contains scripts — review carefully
                                        </span>
                                      )}
                                    </summary>
                                    <div className="mt-2 space-y-2">
                                      {skill.bundle_files.map((bf) => (
                                        <div
                                          key={bf.path}
                                          className="overflow-hidden rounded-[10px] border border-border bg-surface/50"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5 font-mono text-[11.5px]">
                                            <span className="font-medium text-foreground">
                                              {bf.path}
                                            </span>
                                            <span className="text-muted">
                                              {bf.type} ·{" "}
                                              {Math.max(
                                                1,
                                                Math.round(bf.size / 1024)
                                              )}{" "}
                                              KB
                                            </span>
                                          </div>
                                          {bf.kind === "text" ? (
                                            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words bg-background p-3 font-mono text-[12px] text-foreground">
                                              {bf.content ?? ""}
                                            </pre>
                                          ) : (
                                            <p className="p-3 text-[12px] text-muted">
                                              Binary asset stored privately in{" "}
                                              <code className="font-mono">
                                                skill-bundles
                                              </code>{" "}
                                              bucket.
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </details>
                                )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                              {skill.status !== "approved" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void updateStatus(skill.id, "approved")
                                  }
                                  className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] disabled:opacity-60"
                                >
                                  {busy ? (
                                    <Loader2
                                      size={14}
                                      className="animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Check
                                      size={14}
                                      strokeWidth={2}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Approve</span>
                                </button>
                              )}
                              {skill.status !== "rejected" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void updateStatus(skill.id, "rejected")
                                  }
                                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] disabled:opacity-60"
                                >
                                  <X
                                    size={14}
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                  <span>Reject</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removeSkill(skill.id)}
                                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] text-red-600 hover:text-red-700 disabled:opacity-60 dark:text-red-400"
                              >
                                <Trash2
                                  size={14}
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                                <span>Remove</span>
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {!isCollapsed && remaining > 0 && (
                  <div className="border-t border-border bg-surface/35 px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedLimitByCat((prev) => ({
                          ...prev,
                          [category]: limit + 60,
                        }))
                      }
                      className="btn-secondary inline-flex items-center px-4 py-1.5 text-[13px] font-medium"
                    >
                      Show {Math.min(60, remaining)} more in {category} (
                      {remaining.toLocaleString()} left)
                    </button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
