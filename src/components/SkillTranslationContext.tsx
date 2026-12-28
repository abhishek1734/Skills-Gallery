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
 * Sidebar title & summary that automatically switch to English
 * when the user translates the skill detail page via Gemini.
 */
export function TranslatableSkillHeader({
  title,
  summary,
}: {
  title: string;
  summary: string;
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
      <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
        {displaySummary}
      </p>
    </>
  );
}
