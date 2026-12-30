import {
  Building2,
  Calendar,
  ChevronLeft,
  ExternalLink,
  GitFork,
  Globe,
  Heart,
  Layers,
  MapPin,
  Star,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthorProfileClient } from "@/components/AuthorProfileClient";
import { FadeIn } from "@/components/FadeIn";
import { PageShell } from "@/components/PageShell";
import {
  fetchGithubAuthorProfile,
  fetchReposMetrics,
  getAuthorDisplayName,
  getAuthorSlug,
  getSkillsByAuthor,
  type RankedAuthorSkill,
} from "@/lib/authors";
import { parseGithubRepoParts } from "@/lib/github-media";

function formatCompact(n: number): string {
  if (n >= 1000) {
    const val = n / 1000;
    return `${val >= 10 ? val.toFixed(0) : val.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return n.toLocaleString();
}

function formatJoinedDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "SG";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ author: string }>;
}): Promise<Metadata> {
  const { author } = await params;
  const decoded = decodeURIComponent(author);
  return {
    title: `${decoded} — Author Profile | Skills Gallery`,
    description: `Browse every AI skill published by ${decoded}, ranked by GitHub stars and forks.`,
  };
}

export default async function AuthorPage({
  params,
}: {
  params: Promise<{ author: string }>;
}) {
  const { author } = await params;
  const authorSkills = await getSkillsByAuthor(author);
  if (authorSkills.length === 0) {
    notFound();
  }

  const canonicalSlug = getAuthorSlug(authorSkills[0]);
  const fallbackName = getAuthorDisplayName(authorSkills[0]);

  // Unique GitHub repos for live stars & forks lookup
  const repoSlugBySkillId = new Map<string, string>();
  const uniqueRepos: string[] = [];
  for (const s of authorSkills) {
    const gh = parseGithubRepoParts(s.source_repo, s.source_url);
    if (gh?.owner && gh?.repo) {
      const key = `${gh.owner}/${gh.repo}`.toLowerCase();
      repoSlugBySkillId.set(s.id, key);
      if (!uniqueRepos.includes(key)) uniqueRepos.push(key);
    }
  }

  const shouldFetchGithubProfile =
    uniqueRepos.length > 0 || canonicalSlug === "abhishek1734";

  const [ghProfile, repoMetrics] = await Promise.all([
    shouldFetchGithubProfile
      ? fetchGithubAuthorProfile(canonicalSlug)
      : Promise.resolve(null),
    fetchReposMetrics(uniqueRepos),
  ]);

  const rankedItems: RankedAuthorSkill[] = authorSkills.map((skill) => {
    const repoKey = repoSlugBySkillId.get(skill.id);
    const metrics = repoKey ? repoMetrics[repoKey] : undefined;
    const stars = Math.max(skill.stars ?? 0, metrics?.stars ?? 0);
    const forks = metrics?.forks ?? 0;
    return { skill, stars, forks };
  });

  // Deduplicate totals by unique GitHub repo so multi-skill repos aren't double-counted
  const seenReposForTotals = new Set<string>();
  let totalStars = 0;
  let totalForks = 0;
  for (const entry of rankedItems) {
    const repoKey = repoSlugBySkillId.get(entry.skill.id);
    if (repoKey) {
      if (seenReposForTotals.has(repoKey)) continue;
      seenReposForTotals.add(repoKey);
    }
    totalStars += entry.stars;
    totalForks += entry.forks;
  }

  const totalLikes = authorSkills.reduce(
    (sum, s) => sum + (s.like_count ?? 0),
    0
  );

  const authorDisplay = ghProfile?.name || fallbackName;
  const authorHandle = ghProfile?.login || canonicalSlug;
  const authorAvatar =
    ghProfile?.avatarUrl ||
    authorSkills.find((s) => s.author_avatar_url)?.author_avatar_url ||
    authorSkills.find((s) => s.author.avatar)?.author.avatar ||
    null;
  const githubProfileUrl =
    ghProfile?.htmlUrl ||
    (uniqueRepos.length > 0 ? `https://github.com/${canonicalSlug}` : null);

  return (
    <PageShell activePage="detail">
      <FadeIn>
        <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Link
            href="/"
            className="pressable inline-flex items-center gap-1 rounded-full text-[13px] font-medium text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to gallery</span>
          </Link>

          {/* Author Hero Card */}
          <header className="rounded-[18px] border border-border bg-background p-6 sm:p-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[16px] border border-border bg-surface text-[24px] font-semibold text-foreground">
                  {authorAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={authorAvatar}
                      alt={authorDisplay}
                      width={80}
                      height={80}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{getInitials(authorDisplay)}</span>
                  )}
                </div>

                <div className="min-w-0 space-y-2.5">
                  <div>
                    <h1 className="text-[24px] font-semibold tracking-tight text-foreground sm:text-[28px]">
                      {authorDisplay}
                    </h1>
                    <p className="text-[14px] text-muted">@{authorHandle}</p>
                  </div>

                  {ghProfile?.bio && (
                    <p className="max-w-[62ch] text-[14.5px] leading-relaxed text-foreground/85">
                      {ghProfile.bio}
                    </p>
                  )}

                  {/* Metadata chips */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-0.5 text-[13px] text-muted">
                    {ghProfile?.company && (
                      <span className="inline-flex items-center gap-1.5">
                        <Building2 size={14} aria-hidden="true" />
                        <span>{ghProfile.company}</span>
                      </span>
                    )}
                    {ghProfile?.location && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin size={14} aria-hidden="true" />
                        <span>{ghProfile.location}</span>
                      </span>
                    )}
                    {ghProfile?.blog && (
                      <a
                        href={ghProfile.blog}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 hover:text-foreground hover:underline"
                      >
                        <Globe size={14} aria-hidden="true" />
                        <span className="max-w-[200px] truncate">
                          {ghProfile.blog.replace(/^https?:\/\//i, "")}
                        </span>
                      </a>
                    )}
                    {ghProfile?.twitterUsername && (
                      <a
                        href={`https://x.com/${encodeURIComponent(ghProfile.twitterUsername)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                      >
                        <span>@{ghProfile.twitterUsername}</span>
                      </a>
                    )}
                    {ghProfile && ghProfile.followers > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <Users size={14} aria-hidden="true" />
                        <span>
                          <strong className="font-medium text-foreground">
                            {formatCompact(ghProfile.followers)}
                          </strong>{" "}
                          followers
                        </span>
                      </span>
                    )}
                    {ghProfile?.createdAt && (
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar size={14} aria-hidden="true" />
                        <span>Joined {formatJoinedDate(ghProfile.createdAt)}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {githubProfileUrl && (
                <a
                  href={githubProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span>GitHub profile</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
            </div>

            {/* Summary Stats Strip */}
            <dl className="mt-7 grid grid-cols-2 gap-3 border-t border-border pt-6 sm:grid-cols-4">
              <div className="rounded-[12px] bg-surface/70 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Layers size={13} aria-hidden="true" />
                  <span>Skills published</span>
                </dt>
                <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-foreground">
                  {authorSkills.length}
                </dd>
              </div>
              <div className="rounded-[12px] bg-surface/70 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Star
                    size={13}
                    className="text-amber-500"
                    fill="currentColor"
                    aria-hidden="true"
                  />
                  <span>Total GitHub stars</span>
                </dt>
                <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-foreground">
                  {formatCompact(totalStars)}
                </dd>
              </div>
              <div className="rounded-[12px] bg-surface/70 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <GitFork size={13} aria-hidden="true" />
                  <span>Total forks</span>
                </dt>
                <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-foreground">
                  {formatCompact(totalForks)}
                </dd>
              </div>
              <div className="rounded-[12px] bg-surface/70 px-4 py-3">
                <dt className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Heart size={13} aria-hidden="true" />
                  <span>Gallery likes</span>
                </dt>
                <dd className="mt-1 text-[22px] font-semibold tracking-tight tabular-nums text-foreground">
                  {formatCompact(totalLikes)}
                </dd>
              </div>
            </dl>
          </header>

          {/* Ranked Skills Grid */}
          <AuthorProfileClient
            items={rankedItems}
            authorDisplay={authorDisplay}
          />
        </div>
      </FadeIn>
    </PageShell>
  );
}
