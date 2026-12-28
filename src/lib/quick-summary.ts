import { cacheLife } from "next/cache";
import { callAiWithFallback } from "@/lib/ai-fallback";

export interface QuickSummaryInput {
  skillId: string;
  title: string;
  repoAbout?: string | null;
  readmeText?: string | null;
  skillDocDescription?: string | null;
  skillMarkdown?: string | null;
  dbSummary?: string | null;
  dbDescription?: string | null;
}

export interface QuickSummaryResult {
  text: string;
  source: "ai" | "fallback";
}

function isPlaceholderText(text?: string | null): boolean {
  if (!text) return true;
  const trimmed = text.trim();
  if (!trimmed) return true;
  return /^Curated workflow skill for /i.test(trimmed);
}

/** Strips basic Markdown/HTML syntax into readable plain text. */
function stripMarkdown(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Pulls the first meaningful prose paragraph from a README markdown string. */
export function extractFirstReadmeParagraph(readme?: string | null): string | null {
  if (!readme) return null;
  const withoutFrontmatter = readme.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*/, "");
  const withoutCode = withoutFrontmatter.replace(/```[\s\S]*?```/g, "\n\n");
  const blocks = withoutCode.split(/\r?\n\s*\r?\n/);

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    // Skip headings, badges/images, tables, blockquotes, lists, HTML blocks
    if (
      /^#/.test(trimmed) ||
      /^\[!\[/.test(trimmed) ||
      /^!\[/.test(trimmed) ||
      /^</.test(trimmed) ||
      /^\|/.test(trimmed) ||
      /^[-*+]\s/.test(trimmed) ||
      /^>\s/.test(trimmed)
    ) {
      continue;
    }
    const clean = stripMarkdown(trimmed);
    if (clean.length >= 40) {
      return clean.length > 360 ? `${clean.slice(0, 357).trimEnd()}…` : clean;
    }
  }
  return null;
}

function cleanAiSummary(raw: string): string | null {
  const cleaned = raw
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/^quick summary:\s*/i, "")
    .replace(/^summary:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 25) return null;
  return cleaned.length > 420 ? `${cleaned.slice(0, 417).trimEnd()}…` : cleaned;
}

function buildFallbackSummary(input: QuickSummaryInput): string {
  const candidates = [
    !isPlaceholderText(input.dbSummary) ? input.dbSummary : null,
    !isPlaceholderText(input.dbDescription) ? input.dbDescription : null,
    input.skillDocDescription,
    extractFirstReadmeParagraph(input.readmeText),
    input.repoAbout,
  ];
  for (const c of candidates) {
    if (c && c.trim().length > 0) {
      const clean = stripMarkdown(c);
      if (clean.length > 0) {
        return clean.length > 360 ? `${clean.slice(0, 357).trimEnd()}…` : clean;
      }
    }
  }
  return `${input.title} is a reusable AI agent skill.`;
}

/**
 * Generates and caches a short, plain-English Quick Summary (max 3–4 lines)
 * by reading GitHub README, About, SKILL.md, and stored descriptions.
 * Cached for days so AI providers are never hit on repeated page views.
 */
export async function getQuickSummary(
  input: QuickSummaryInput
): Promise<QuickSummaryResult> {
  "use cache";
  cacheLife("days");

  const fallback = buildFallbackSummary(input);

  const sourceParts: string[] = [`Skill name: ${input.title}`];
  if (input.repoAbout?.trim()) {
    sourceParts.push(`GitHub About: ${input.repoAbout.trim().slice(0, 500)}`);
  }
  if (input.skillDocDescription?.trim()) {
    sourceParts.push(
      `SKILL.md description: ${input.skillDocDescription.trim().slice(0, 800)}`
    );
  }
  if (input.readmeText?.trim()) {
    sourceParts.push(`README excerpt:\n${input.readmeText.trim().slice(0, 2200)}`);
  }
  if (!isPlaceholderText(input.dbDescription)) {
    sourceParts.push(`Listing description: ${input.dbDescription!.trim().slice(0, 800)}`);
  } else if (!isPlaceholderText(input.dbSummary)) {
    sourceParts.push(`Listing summary: ${input.dbSummary!.trim().slice(0, 800)}`);
  }
  if (sourceParts.length <= 2 && input.skillMarkdown?.trim()) {
    sourceParts.push(
      `SKILL.md excerpt:\n${input.skillMarkdown.trim().slice(0, 1400)}`
    );
  }

  // If we barely have any context beyond the title, skip AI call to save quota
  if (sourceParts.length <= 1) {
    return { text: fallback, source: "fallback" };
  }

  const aiResult = await callAiWithFallback({
    messages: [
      {
        role: "system",
        content:
          "You write short, friendly Quick Summaries for a directory of AI agent skills. " +
          "Explain what the skill does and who it helps in plain, everyday English — like explaining it to a smart friend. " +
          "Rules: 2 to 3 short sentences max (under 55 words total). Plain text only — no markdown, no bullets, no headings, no quotes, no hype words like 'revolutionary' or 'powerful'. Always write in English.",
      },
      {
        role: "user",
        content: sourceParts.join("\n\n"),
      },
    ],
    temperature: 0.3,
    maxTokens: 120,
    timeoutMs: 5000,
  });

  if (aiResult?.text) {
    const cleaned = cleanAiSummary(aiResult.text);
    if (cleaned) {
      return { text: cleaned, source: "ai" };
    }
  }

  return { text: fallback, source: "fallback" };
}
