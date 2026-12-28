"use client";

import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";

export interface TranslatedPageMeta {
  title?: string;
  summary?: string;
  whenToUse?: string[];
  whenNotToUse?: string[];
}

interface SkillTranslationContextValue {
  originalTitle: string;
  originalSummary: string;
  originalWhenToUse: string[];
  originalWhenNotToUse: string[];
  languageView: "original" | "translated";
  setLanguageView: (view: "original" | "translated") => void;
  translatedMeta: TranslatedPageMeta | null;
  setTranslatedMeta: (meta: TranslatedPageMeta) => void;
}

const SkillTranslationContext =
  createContext<SkillTranslationContextValue | null>(null);

export function SkillTranslationProvider({
  title,
  summary,
  whenToUse,
  whenNotToUse,
  children,
}: {
  title: string;
  summary: string;
  whenToUse: string[];
  whenNotToUse: string[];
  children: ReactNode;
}) {
  const [languageView, setLanguageView] = useState<"original" | "translated">(
    "original"
  );
  const [translatedMeta, setTranslatedMeta] =
    useState<TranslatedPageMeta | null>(null);

  return (
    <SkillTranslationContext.Provider
      value={{
        originalTitle: title,
        originalSummary: summary,
        originalWhenToUse: whenToUse,
        originalWhenNotToUse: whenNotToUse,
        languageView,
        setLanguageView,
        translatedMeta,
        setTranslatedMeta,
      }}
    >
      {children}
    </SkillTranslationContext.Provider>
  );
}

export function useSkillTranslation() {
  return useContext(SkillTranslationContext);
}

/**
 * Sidebar title & About text that automatically switch to English
 * when the user translates the skill detail page.
 */
export function TranslatableSkillHeader({
  title,
  summary,
  aboutLabel,
}: {
  title: string;
  summary: string;
  aboutLabel?: string;
}) {
  const ctx = useSkillTranslation();
  const showingTranslated =
    ctx?.languageView === "translated" && Boolean(ctx.translatedMeta);

  const displayTitle =
    showingTranslated && ctx?.translatedMeta?.title
      ? ctx.translatedMeta.title
      : title;
  const displaySummary =
    showingTranslated && ctx?.translatedMeta?.summary
      ? ctx.translatedMeta.summary
      : summary;

  return (
    <>
      <h1 className="mt-3 text-[24px] leading-tight font-semibold tracking-tight text-foreground sm:text-[26px]">
        {displayTitle}
      </h1>
      {aboutLabel && displaySummary && (
        <p className="mt-3 text-[11px] font-semibold tracking-[0.08em] text-muted uppercase">
          {aboutLabel}
        </p>
      )}
      {displaySummary && (
        <p
          className={`${aboutLabel ? "mt-1" : "mt-2"} text-[14.5px] leading-relaxed text-muted`}
        >
          {displaySummary}
        </p>
      )}
    </>
  );
}
