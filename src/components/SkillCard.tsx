"use client";

import {
  Bookmark,
  Check,
  Code2,
  Copy,
  Feather,
  Film,
  Heart,
  Image as ImageIcon,
  Megaphone,
  PenTool,
  Search,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useState, type ComponentType } from "react";
import type { SkillWithAuthor } from "@/lib/skills";
import type { SkillCategory } from "@/types/database";
import { useInteractions } from "@/components/InteractionsProvider";
import { AgentIcon } from "@/components/AgentIcon";
import { SUPPORTED_AGENTS, type SupportedAgent } from "@/lib/agents";
import { getInstallPrompt } from "@/lib/install-prompt";
import { playCopySound, playSaveSound, playUnsaveSound } from "@/lib/sound";

interface SkillCardProps {
  skill: SkillWithAuthor;
  index?: number;
  onNotice?: (message: string) => void;
}

interface CategoryVisual {
  bgVar: string;
  accentVar: string;
  Icon: ComponentType<{ size?: number; strokeWidth?: number; className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}

const CATEGORY_VISUALS: Record<SkillCategory, CategoryVisual> = {
  Design: {
    bgVar: "var(--cat-design)",
    accentVar: "var(--cat-accent-design)",
    Icon: PenTool,
  },
  Coding: {
    bgVar: "var(--cat-coding)",
    accentVar: "var(--cat-accent-coding)",
    Icon: Code2,
  },
  Writing: {
    bgVar: "var(--cat-writing)",
    accentVar: "var(--cat-accent-writing)",
    Icon: Feather,
  },
  "Video Editing": {
    bgVar: "var(--cat-video)",
    accentVar: "var(--cat-accent-video)",
    Icon: Film,
  },
  "Image Editing": {
    bgVar: "var(--cat-image)",
    accentVar: "var(--cat-accent-image)",
    Icon: ImageIcon,
  },
  Research: {
    bgVar: "var(--cat-research)",
    accentVar: "var(--cat-accent-research)",
    Icon: Search,
  },
  Marketing: {
    bgVar: "var(--cat-marketing)",
    accentVar: "var(--cat-accent-marketing)",
    Icon: Megaphone,
  },
  Productivity: {
    bgVar: "var(--cat-productivity)",
    accentVar: "var(--cat-accent-productivity)",
    Icon: Zap,
  },
};

function getCategoryVisual(category: string): CategoryVisual {
  return (
    CATEGORY_VISUALS[category as SkillCategory] ?? CATEGORY_VISUALS.Productivity
  );
}

function getCreatorMeta(skill: SkillWithAuthor): {
  avatarUrl: string | null;
  label: string;
  initial: string;
} {
  if (skill.source_url) {
    const match = skill.source_url.match(/github\.com\/([^/?#]+)/i);
    if (match?.[1]) {
      const owner = match[1];
      return {
        avatarUrl: `https://github.com/${owner}.png?size=56`,
        label: owner,
        initial: owner.charAt(0).toUpperCase(),
      };
    }
  }

  const label = skill.author.name || "Skills Gallery";
  return {
    avatarUrl: skill.author.avatar,
    label,
    initial: label.charAt(0).toUpperCase(),
  };
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function SkillCard({ skill, index = 0, onNotice }: SkillCardProps) {
  const [copied, setCopied] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const { isLiked, isSaved, getLikeCount, toggleLike, toggleSave } =
    useInteractions();

  const liked = isLiked(skill.id);
  const saved = isSaved(skill.id);
  const displayLikes = getLikeCount(skill.id, skill.like_count);
  const creator = getCreatorMeta(skill);
  const visual = getCategoryVisual(skill.category);
  const HeroIcon = visual.Icon;

  const summaryText =
    skill.summary?.trim() ||
    skill.description?.trim() ||
    "Reusable AI agent skill instructions.";

  const cardAgents: SupportedAgent[] = (() => {
    const compat = skill.agent_compatibility;
    if (compat && Object.keys(compat).length > 0) {
      return SUPPORTED_AGENTS.filter(
        (a) => compat[a]?.status === "confirmed" || compat[a]?.status === "likely"
      );
    }
    const lowerTools = skill.compatible_tools.map((t) => t.toLowerCase());
    if (lowerTools.some((t) => t === "all ai agents" || t === "all")) {
      return ["Claude Code", "Codex", "Cursor", "GitHub Copilot"];
    }
    return SUPPORTED_AGENTS.filter((a) =>
      lowerTools.includes(a.toLowerCase())
    );
  })();

  async function handleCopy() {
    const prompt = getInstallPrompt(skill);
    const ok = await copyText(prompt);
    if (ok) {
      setCopied(true);
      playCopySound();
      onNotice?.(`Copied install prompt for "${skill.title}".`);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      onNotice?.("Copy failed. Open the skill to copy manually.");
    }
  }

  async function handleLike() {
    const wasLiked = liked;
    const res = await toggleLike(skill.id, displayLikes);
    if (res.ok) {
      if (wasLiked) playUnsaveSound();
      else playSaveSound();
    } else if (res.error) {
      onNotice?.(res.error);
    }
  }

  async function handleSave() {
    const res = await toggleSave(skill.id);
    if (res.ok) {
      if (res.saved) playSaveSound();
      else playUnsaveSound();
      onNotice?.(
        res.saved
          ? `Saved "${skill.title}".`
          : `Removed "${skill.title}" from Saved.`
      );
    } else if (res.error) {
      onNotice?.(res.error);
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: "some" }}
      transition={{
        duration: 0.45,
        delay: Math.min((index % 4) * 0.04, 0.14),
        ease: [0.23, 1, 0.32, 1],
      }}
      className="skill-card group mb-3.5 break-inside-avoid"
    >
      <div className="skill-card-shell flex flex-col rounded-[24px] p-[9px]">
        {/* Top rounded hero block (matches 382×210 proportion with rx=16) */}
        <Link
          href={`/skills/${skill.slug}`}
          prefetch={false}
          aria-label={`View ${skill.title}`}
          style={
            skill.preview_url ? undefined : { backgroundColor: visual.bgVar }
          }
          className="relative block aspect-[382/210] w-full overflow-hidden rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        >
          {skill.preview_type === "video" && skill.preview_url ? (
            <>
              <video
                src={skill.preview_url}
                muted
                loop
                playsInline
                preload="metadata"
                className="skill-preview absolute inset-0 h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-black/25"
              />
            </>
          ) : skill.preview_url ? (
            <>
              <img
                src={skill.preview_url}
                alt={skill.title}
                className="skill-preview absolute inset-0 h-full w-full object-cover"
                loading="lazy"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-black/25"
              />
            </>
          ) : (
            <>
              {/* Decorative line-art category icon at top-right */}
              <div
                aria-hidden="true"
                className="skill-card-hero-icon pointer-events-none absolute top-5 right-5 text-white/[0.22]"
              >
                <HeroIcon size={64} strokeWidth={1.35} />
              </div>
            </>
          )}

          {/* Subtle diagonal sheen sweeping across the hero on hover */}
          <div
            aria-hidden="true"
            className="skill-card-sheen absolute inset-0"
          />

          {/* Top-left category label + Bottom-left bold white skill title */}
          <div className="relative z-10 flex h-full flex-col justify-between p-[18px]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-medium tracking-[-0.01em] text-white/95">
                {skill.category}
              </span>
              {skill.is_sample && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-xs">
                  Sample
                </span>
              )}
            </div>

            <div className="flex items-end justify-between gap-3">
              <h3 className="line-clamp-2 max-w-[82%] text-[21px] font-semibold leading-[1.08] tracking-[-0.025em] text-white sm:text-[22px]">
                {skill.title}
              </h3>

              {cardAgents.length > 0 && (
                <div
                  aria-label={`Compatible agents: ${cardAgents.join(", ")}`}
                  className="pointer-events-none flex shrink-0 items-center gap-1 rounded-full bg-black/20 px-2 py-1 text-white backdrop-blur-xs"
                >
                  {cardAgents.slice(0, 3).map((agent) => (
                    <span
                      key={agent}
                      title={agent}
                      className="inline-flex rounded-full bg-white/90 p-0.5 text-[#14161c]"
                    >
                      <AgentIcon agent={agent} size={12} />
                    </span>
                  ))}
                  {cardAgents.length > 3 && (
                    <span className="px-0.5 text-[10.5px] font-medium tabular-nums text-white/95">
                      +{cardAgents.length - 3}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </Link>

        {/* Bottom description + author + existing Like / Save / Copy skill buttons */}
        <div className="flex flex-1 flex-col justify-between gap-3.5 px-2 pt-3.5 pb-2">
          <Link
            href={`/skills/${skill.slug}`}
            prefetch={false}
            className="line-clamp-2 text-[13px] leading-[1.45] text-[var(--card-desc)] transition-colors hover:text-[var(--card-title)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {summaryText}
          </Link>

          <div className="flex items-center justify-between gap-2">
            {/* Author avatar + name */}
            <div
              title={creator.label}
              className="flex min-w-0 items-center gap-2"
            >
              <div
                style={
                  creator.avatarUrl && !avatarFailed
                    ? undefined
                    : { backgroundColor: visual.accentVar }
                }
                className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11.5px] font-semibold text-white"
              >
                {creator.avatarUrl && !avatarFailed ? (
                  <img
                    src={creator.avatarUrl}
                    alt={creator.label}
                    width={28}
                    height={28}
                    loading="lazy"
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span aria-hidden="true">{creator.initial}</span>
                )}
              </div>
              <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--card-title)]">
                {creator.label}
              </span>
            </div>

            {/* Existing Like, Save, and Copy skill actions */}
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-no-sound
                onClick={() => void handleLike()}
                aria-label={
                  liked ? `Unlike ${skill.title}` : `Like ${skill.title}`
                }
                aria-pressed={liked}
                title={liked ? "Unlike" : "Like"}
                className={`pressable inline-flex h-8 items-center gap-1 rounded-[10px] border px-2 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  liked
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border bg-background text-foreground hover:bg-surface"
                }`}
              >
                <Heart
                  size={13.5}
                  strokeWidth={1.85}
                  fill={liked ? "currentColor" : "none"}
                  aria-hidden="true"
                />
                <span className="tabular-nums">{displayLikes}</span>
              </button>

              <button
                type="button"
                data-no-sound
                onClick={() => void handleSave()}
                aria-label={
                  saved
                    ? `Remove ${skill.title} from saved`
                    : `Save ${skill.title}`
                }
                aria-pressed={saved}
                title={saved ? "Saved" : "Save"}
                className={`pressable inline-flex h-8 w-8 items-center justify-center rounded-[10px] border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  saved
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border bg-background text-foreground hover:bg-surface"
                }`}
              >
                <Bookmark
                  size={13.5}
                  strokeWidth={1.85}
                  fill={saved ? "currentColor" : "none"}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                data-no-sound
                onClick={handleCopy}
                aria-label={`Copy ${skill.title} skill`}
                title={copied ? "Copied" : "Copy skill"}
                className="btn-primary inline-flex h-8 items-center gap-1.5 px-2.5 text-[12px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {copied ? (
                  <Check size={12.5} strokeWidth={2.25} aria-hidden="true" />
                ) : (
                  <Copy size={12} strokeWidth={1.9} aria-hidden="true" />
                )}
                <span>{copied ? "Copied" : "Copy skill"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </motion.article>
  );
}
