export interface TranslatableSection {
  heading: string;
  body: string;
}

// Matches major non-Latin writing systems (CJK, Hiragana/Katakana, Hangul,
// Cyrillic, Arabic, Devanagari, Bengali, Thai, Hebrew, Greek, Tamil, etc.)
const NON_LATIN_REGEX =
  /[\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u09FF\u0B80-\u0BFF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

/**
 * Fast, zero-cost check for whether text contains significant non-English
 * (non-Latin script) content that should be translated to English.
 */
export function detectNonEnglish(text: string): boolean {
  if (!text) return false;
  // Strip fenced code blocks and URLs so code identifiers don't skew detection
  const stripped = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const matches = stripped.match(NON_LATIN_REGEX);
  const nonLatinCount = matches ? matches.length : 0;
  if (nonLatinCount >= 12) return true;
  if (nonLatinCount === 0) return false;

  const latinMatches = stripped.match(/[A-Za-z]/g);
  const totalLetters = nonLatinCount + (latinMatches ? latinMatches.length : 0);
  return totalLetters > 0 && nonLatinCount / totalLetters >= 0.12;
}

export function hasNonEnglishSections(sections: TranslatableSection[]): boolean {
  if (!sections || sections.length === 0) return false;
  const combined = sections
    .map((s) => `${s.heading}\n${s.body}`)
    .join("\n")
    .slice(0, 6000);
  return detectNonEnglish(combined);
}

/**
 * Best-effort script detection returning a MyMemory-compatible ISO source
 * language code (e.g. "zh-CN", "ja", "ko", "ru", "ar", "hi").
 */
export function detectSourceLanguage(text: string): string {
  const sample = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ");

  if (/[\u3040-\u30FF]/.test(sample)) return "ja";
  if (/[\uAC00-\uD7AF]/.test(sample)) return "ko";
  if (/[\u3400-\u4DBF\u4E00-\u9FFF]/.test(sample)) return "zh-CN";
  if (/[\u0400-\u04FF]/.test(sample)) return "ru";
  if (/[\u0600-\u06FF]/.test(sample)) return "ar";
  if (/[\u0900-\u097F]/.test(sample)) return "hi";
  if (/[\u0E00-\u0E7F]/.test(sample)) return "th";
  if (/[\u0590-\u05FF]/.test(sample)) return "he";
  if (/[\u0370-\u03FF]/.test(sample)) return "el";
  if (/[\u0B80-\u0BFF]/.test(sample)) return "ta";
  return "zh-CN";
}
