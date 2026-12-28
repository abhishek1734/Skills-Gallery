"use client";

import { ArrowRight, X } from "lucide-react";
import { useSkillTranslation } from "@/components/SkillTranslationContext";

interface WhenToUsePanelProps {
  whenToUse: string[];
  whenNotToUse: string[];
}

export function WhenToUsePanel({
  whenToUse,
  whenNotToUse,
}: WhenToUsePanelProps) {
  const ctx = useSkillTranslation();
  const showingTranslated =
    ctx?.languageView === "translated" && Boolean(ctx.translatedMeta);

  const displayedWhenToUse =
    showingTranslated &&
    ctx?.translatedMeta?.whenToUse &&
    ctx.translatedMeta.whenToUse.length > 0
      ? ctx.translatedMeta.whenToUse
      : whenToUse;

  const displayedWhenNotToUse =
    showingTranslated &&
    ctx?.translatedMeta?.whenNotToUse &&
    ctx.translatedMeta.whenNotToUse.length > 0
      ? ctx.translatedMeta.whenNotToUse
      : whenNotToUse;

  if (displayedWhenToUse.length === 0 && displayedWhenNotToUse.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="When to use this skill"
      className={`border-t border-border/70 pt-6 ${
        displayedWhenToUse.length > 0 && displayedWhenNotToUse.length > 0
          ? "grid grid-cols-1 gap-8 md:grid-cols-2"
          : "block"
      }`}
    >
      {displayedWhenToUse.length > 0 && (
        <div>
          <h3 className="text-[15.5px] font-semibold tracking-tight text-foreground">
            When to use this skill
          </h3>
          <ul className="mt-3 max-w-[66ch] space-y-2.5">
            {displayedWhenToUse.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-[15px] leading-[1.5] text-foreground/85 md:text-[16px]"
              >
                <ArrowRight
                  size={15}
                  strokeWidth={1.85}
                  aria-hidden="true"
                  className="mt-[5px] shrink-0 text-primary"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {displayedWhenNotToUse.length > 0 && (
        <div>
          <h3 className="text-[15.5px] font-semibold tracking-tight text-foreground">
            When not to use
          </h3>
          <ul className="mt-3 max-w-[66ch] space-y-2.5">
            {displayedWhenNotToUse.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 text-[15px] leading-[1.5] text-muted md:text-[16px]"
              >
                <X
                  size={15}
                  strokeWidth={1.85}
                  aria-hidden="true"
                  className="mt-[5px] shrink-0 text-muted/80"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
