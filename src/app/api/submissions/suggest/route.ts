import { NextResponse } from "next/server";
import { callAiWithFallback, hasAnyAiProvider } from "@/lib/ai-fallback";
import { createClient } from "@/lib/supabase/server";
import { SKILL_CATEGORIES, type SkillCategory } from "@/types/database";

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 12;
const userBuckets = new Map<string, number[]>();

type SuggestableField =
  | "title"
  | "category"
  | "description"
  | "exampleOutput"
  | "tags"
  | "instructions";

const ALLOWED_FIELDS = new Set<SuggestableField>([
  "title",
  "category",
  "description",
  "exampleOutput",
  "tags",
  "instructions",
]);

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const prev = (userBuckets.get(userId) ?? []).filter(
    (t) => now - t < RATE_WINDOW_MS
  );
  if (prev.length >= RATE_MAX_REQUESTS) {
    userBuckets.set(userId, prev);
    return false;
  }
  prev.push(now);
  userBuckets.set(userId, prev);
  return true;
}

function extractJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, error: "Please log in to use AI suggestions." },
        { status: 401 }
      );
    }

    if (!checkRateLimit(user.id)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "You've hit the suggestion limit for now. Try again in a few minutes.",
        },
        { status: 429 }
      );
    }

    if (!hasAnyAiProvider()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "AI suggestions are temporarily unavailable. Please fill the fields manually.",
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as {
      emptyFields?: string[];
      title?: string;
      category?: string;
      description?: string;
      instructions?: string;
      exampleOutput?: string;
      tagsText?: string;
      sourceUrl?: string;
      supportingFileNames?: string[];
    };

    const emptyFields = (
      Array.isArray(body.emptyFields) ? body.emptyFields : []
    ).filter((f): f is SuggestableField =>
      ALLOWED_FIELDS.has(f as SuggestableField)
    );

    if (emptyFields.length === 0) {
      return NextResponse.json({ ok: true, suggestions: {} });
    }

    const title = String(body.title ?? "").trim().slice(0, 120);
    const description = String(body.description ?? "").trim().slice(0, 350);
    const instructions = String(body.instructions ?? "").trim().slice(0, 6000);
    const exampleOutput = String(body.exampleOutput ?? "").trim().slice(0, 1500);
    const category = String(body.category ?? "").trim().slice(0, 60);
    const tagsText = String(body.tagsText ?? "").trim().slice(0, 200);
    const sourceUrl = String(body.sourceUrl ?? "").trim().slice(0, 240);
    const fileNames = (
      Array.isArray(body.supportingFileNames) ? body.supportingFileNames : []
    )
      .map((s) => String(s).slice(0, 80))
      .slice(0, 20);

    if (title.length < 3 && description.length < 10 && instructions.length < 20) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Add a title, summary, or instructions first so AI has context.",
        },
        { status: 400 }
      );
    }

    const systemPrompt = [
      "You help authors complete missing fields on an AI agent skill listing for Skills Gallery.",
      "Return ONLY valid JSON with keys limited strictly to the requested emptyFields.",
      "Field rules:",
      '- "title": crisp 2-6 word Title Case name (max 80 chars, no trailing period).',
      `- "category": MUST be exactly one of: ${SKILL_CATEGORIES.join(", ")}.`,
      '- "description": 1-2 plain, clear sentences saying what the skill does and when to use it (max 260 chars, no quotes).',
      '- "exampleOutput": a concise, realistic example output an AI agent would produce using this skill (3-8 lines, max 900 chars).',
      '- "tags": array of 3-5 short lowercase keyword tags (1-2 words each).',
      '- "instructions": concise, actionable Markdown SKILL.md body (120-350 words) matching the title and summary.',
      "Do not invent unrelated claims. Keep wording plain and human.",
    ].join("\n");

    const userPrompt = JSON.stringify(
      {
        emptyFields,
        context: {
          title: title || undefined,
          category: category || undefined,
          description: description || undefined,
          instructions: instructions || undefined,
          exampleOutput: exampleOutput || undefined,
          tags: tagsText || undefined,
          sourceUrl: sourceUrl || undefined,
          supportingFiles: fileNames.length > 0 ? fileNames : undefined,
        },
      },
      null,
      2
    );

    const aiRes = await callAiWithFallback({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.35,
      maxTokens: 1100,
      jsonMode: true,
      timeoutMs: 12000,
    });

    if (!aiRes?.text) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "AI suggestions are busy right now. Please try again in a moment.",
        },
        { status: 503 }
      );
    }

    const parsed = extractJson(aiRes.text);
    if (!parsed) {
      return NextResponse.json(
        {
          ok: false,
          error: "Could not read AI suggestions. Please try again.",
        },
        { status: 502 }
      );
    }

    const suggestions: Partial<{
      title: string;
      category: SkillCategory;
      description: string;
      exampleOutput: string;
      tags: string[];
      instructions: string;
    }> = {};

    for (const field of emptyFields) {
      const value = parsed[field];
      if (field === "title" && typeof value === "string") {
        const clean = value.trim().replace(/\s+/g, " ").slice(0, 100);
        if (clean.length >= 3) suggestions.title = clean;
      } else if (field === "category" && typeof value === "string") {
        const match = SKILL_CATEGORIES.find(
          (c) => c.toLowerCase() === value.trim().toLowerCase()
        );
        if (match) suggestions.category = match;
      } else if (field === "description" && typeof value === "string") {
        const clean = value.trim().replace(/\s+/g, " ").slice(0, 300);
        if (clean.length >= 10) suggestions.description = clean;
      } else if (field === "exampleOutput" && typeof value === "string") {
        const clean = value.trim().slice(0, 1500);
        if (clean) suggestions.exampleOutput = clean;
      } else if (field === "tags" && Array.isArray(value)) {
        const clean = Array.from(
          new Set(
            value
              .map((t) => String(t).trim().toLowerCase().slice(0, 28))
              .filter(Boolean)
          )
        ).slice(0, 6);
        if (clean.length > 0) suggestions.tags = clean;
      } else if (field === "instructions" && typeof value === "string") {
        const clean = value.trim().slice(0, 8000);
        if (clean.length >= 20) suggestions.instructions = clean;
      }
    }

    return NextResponse.json({
      ok: true,
      provider: aiRes.provider,
      suggestions,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not generate suggestions right now." },
      { status: 500 }
    );
  }
}
