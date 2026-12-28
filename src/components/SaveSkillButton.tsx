"use client";

import { Bookmark, Heart } from "lucide-react";
import { useState } from "react";
import { useInteractions } from "@/components/InteractionsProvider";

interface SaveSkillButtonProps {
  skillId: string;
  title: string;
  initialLikeCount: number;
}

export function SaveSkillButton({
  skillId,
  title,
  initialLikeCount,
}: SaveSkillButtonProps) {
  const [error, setError] = useState<string | null>(null);
  const { isLiked, isSaved, getLikeCount, toggleLike, toggleSave } =
    useInteractions();

  const liked = isLiked(skillId);
  const saved = isSaved(skillId);
  const displayLikes = getLikeCount(skillId, initialLikeCount);

  async function handleLike() {
    setError(null);
    const res = await toggleLike(skillId, displayLikes);
    if (!res.ok && res.error) {
      setError(res.error);
      window.setTimeout(() => setError(null), 2600);
    }
  }

  async function handleSave() {
    setError(null);
    const res = await toggleSave(skillId);
    if (!res.ok && res.error) {
      setError(res.error);
      window.setTimeout(() => setError(null), 2600);
    }
  }

  return (
    <div className="relative inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleLike()}
        aria-label={liked ? `Unlike ${title}` : `Like ${title}`}
        aria-pressed={liked}
        className={`pressable inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          liked
            ? "border-primary/35 bg-primary/5 text-primary"
            : "border-border bg-background text-foreground hover:bg-surface"
        }`}
      >
        <Heart
          size={14}
          strokeWidth={1.75}
          fill={liked ? "currentColor" : "none"}
          aria-hidden="true"
        />
        <span className="tabular-nums">{displayLikes}</span>
      </button>

      <button
        type="button"
        onClick={() => void handleSave()}
        aria-label={saved ? `Remove ${title} from saved` : `Save ${title}`}
        aria-pressed={saved}
        className={`pressable inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          saved
            ? "border-primary/35 bg-primary/5 text-primary"
            : "border-border bg-background text-foreground hover:bg-surface"
        }`}
      >
        <Bookmark
          size={14}
          strokeWidth={1.75}
          fill={saved ? "currentColor" : "none"}
          aria-hidden="true"
        />
        <span>{saved ? "Saved" : "Save"}</span>
      </button>

      {error && (
        <span
          role="alert"
          className="absolute top-full right-0 mt-2 whitespace-nowrap rounded-full bg-foreground px-3 py-1 text-[11.5px] font-medium text-background shadow-md"
        >
          {error}
        </span>
      )}
    </div>
  );
}
