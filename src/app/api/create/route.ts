import { NextRequest, NextResponse } from "next/server";
import {
  callAiWithFallback,
  getNextCooldownRemainingMs,
  hasAnyAiProvider,
} from "@/lib/ai-fallback";
import {
  normalizeSkillName,
  sanitizeRelativePath,
  validateSkillBundle,
  type GeneratedSkillPayload,
  type SkillFile,
} from "@/lib/skill-validator";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

// Input length limits
const MAX_IDEA_CHARS = 2000;
const MAX_ANSWER_CHARS = 500;
const MAX_REVISION_CHARS = 1200;
const MAX_EXISTING_FILES_CHARS = 80_000;

// Lightweight per-IP sliding window rate limiter
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 12;
const ipBuckets = new Map<string, number[]>();

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = (ipBuckets.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_REQUESTS) {
    const oldest = prev[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    ipBuckets.set(ip, prev);
    return { allowed: false, retryAfterSec };
  }
  prev.push(now);
  ipBuckets.set(ip, prev);
  // Periodically prune old entries
  if (ipBuckets.size > 500) {
    for (const [k, v] of ipBuckets.entries()) {
      const fresh = v.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (fresh.length === 0) ipBuckets.delete(k);
      else ipBuckets.set(k, fresh);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return req.headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

function escapeRawControlCharsInJsonStrings(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function tryParseJsonObject(candidate: string): Record<string, unknown> | null {
  if (!candidate) return null;
  const attempts = [
    candidate,
    // Remove trailing commas before } or ]
    candidate.replace(/,\s*([}\]])/g, "$1"),
    // Escape literal newlines/tabs inside JSON strings + strip trailing commas
    escapeRawControlCharsInJsonStrings(candidate).replace(/,\s*([}\]])/g, "$1"),
  ];

  for (const text of attempts) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue to next repair strategy
    }
  }
  return null;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle complete fenced block, or opening fence without closing backticks
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced
    ? fenced[1].trim()
    : trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

  const direct = tryParseJsonObject(candidate);
  if (direct) return direct;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end > start) {
    return tryParseJsonObject(candidate.slice(start, end + 1));
  }
  return null;
}

const QUESTIONS_SYSTEM_PROMPT = `You help everyday users define a reusable AI skill following OpenAI's skill-creator guidelines.
Given the user's idea, return up to 3 short, friendly clarifying questions covering:
1. An example of what they might type when using the skill
2. Exact question: "Which phrases should trigger the skill?" (with a placeholder showing 2 short quoted phrases relevant to the idea, e.g. "\\"Summarize meeting\\" or \\"Turn transcript into summary\\"")
3. How the final result should look (e.g., short bullet points, a simple table, a step-by-step checklist, or a ready-to-paste message)

Writing rules (important):
- Keep question 2 EXACTLY as: "Which phrases should trigger the skill?"
- Use simple, everyday words anyone can understand.
- Do NOT use technical jargon like "JSON", "schema", "array", "object", "regex", or "payload" in questions or placeholders unless the user specifically asked for code or structured data.
- For question 3's placeholder, show ordinary readable examples (like "Bullet points with a short summary at the top" or "A simple table with Task, Owner, and Due date"), NOT code syntax.
- Keep every question under 100 characters. If the idea is already clear, return fewer questions (1 or 2).

Respond strictly with valid JSON:
{
  "questions": [
    { "id": "examples", "label": "Example request", "question": "...", "placeholder": "..." },
    { "id": "triggers", "label": "When to trigger", "question": "Which phrases should trigger the skill?", "placeholder": "..." },
    { "id": "output", "label": "Final result", "question": "...", "placeholder": "..." }
  ]
}`;

const GENERATE_SYSTEM_PROMPT = `You are an expert AI skill author following OpenAI's skill-creator methodology (Apache-2.0), adapted to work across Claude Code, OpenAI Codex, Cursor, and other coding/AI agents.

STRICT RULES — VIOLATIONS FAIL AUTOMATED VALIDATION:
1. Return ONLY valid JSON with this exact shape:
   {
     "name": "lowercase-hyphen-case-name",
     "summary": "One crisp sentence explaining what this skill does.",
     "files": [
       { "path": "SKILL.md", "content": "..." }
     ],
     "notes": ["Optional short note for the user, e.g. review scripts before running"]
   }
2. Skill "name": lowercase letters, digits, and hyphens ONLY (^[a-z0-9-]+$), no leading/trailing hyphen, no consecutive "--", under 64 chars. Prefer short verb-led phrases.
3. SKILL.md YAML frontmatter:
   - MUST start at line 1 with --- and close with ---.
   - MUST contain ONLY TWO keys: "name" and "description". NO other keys (no license, metadata, tags, version, allowed-tools).
   - "name" MUST exactly match the top-level JSON "name".
   - "description" MUST be <= 1024 characters, MUST NOT contain < or >, and MUST explain BOTH what the skill does AND when/what prompts should trigger it. Do NOT repeat a "When to Use This Skill" section in the body.
   - Wrap "description" in double quotes if it contains colons or special punctuation.
4. SKILL.md body:
   - Concise, imperative/infinitive instructions (e.g., "Read...", "Validate...", "Generate...").
   - Strictly under 500 lines. Move detailed docs, schemas, or long examples into references/<topic>.md (one level deep, linked directly from SKILL.md).
   - Use neutral multi-agent wording ("the agent", "the assistant") instead of Codex-only or Claude-only wording so the skill works across Claude Code, Codex, and Cursor.
5. Supporting files (include ONLY when genuinely useful for repeated work):
   - scripts/<name>.py or scripts/<name>.sh — ONLY when deterministic code is genuinely needed. Never include destructive/network-exfiltrating code. Keep clean, safe, documented, and self-contained.
   - references/<topic>.md — detailed specs/guides loaded on demand.
   - assets/<file> — reusable template files copied into output.
   - agents/openai.yaml — OPTIONAL UI metadata with quoted string values, unquoted keys:
     interface:
       display_name: "..."
       short_description: "... (25-64 chars)"
       default_prompt: "Use $<skill-name> to ..."
6. NEVER include README.md, CHANGELOG.md, INSTALLATION_GUIDE.md, QUICK_REFERENCE.md, LICENSE, or any other extraneous files.
7. NEVER include TODO, TBD, FIXME, [INSERT...], [YOUR_...], or <placeholder> text anywhere. Every file must be complete, usable, and production-ready.
8. File paths must be safe relative paths (no leading slash, no "..", no dotfiles, no backslashes).`;

function normalizeEscapedNewlines(path: string, content: string): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const realNewlines = (normalized.match(/\n/g) ?? []).length;
  const literalNewlines = (normalized.match(/\\n/g) ?? []).length;

  const looksDoubleEscapedSkill =
    path === "SKILL.md" && /^---\\n/.test(normalized);
  const looksDoubleEscapedGeneral =
    realNewlines === 0 && literalNewlines >= 2;

  if (looksDoubleEscapedSkill || looksDoubleEscapedGeneral) {
    return normalized
      .replace(/\\r\\n/g, "\n")
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"');
  }

  return normalized;
}

function parseGeneratedPayload(
  raw: string
): { payload: GeneratedSkillPayload | null; parseError?: string } {
  const obj = extractJsonObject(raw);
  if (!obj) {
    return { payload: null, parseError: "Model did not return valid JSON." };
  }

  const rawName = typeof obj.name === "string" ? obj.name : "";
  const name = normalizeSkillName(rawName);
  const summary =
    typeof obj.summary === "string" ? obj.summary.trim().slice(0, 300) : "";
  const rawNotes = Array.isArray(obj.notes) ? obj.notes : [];
  const notes = rawNotes
    .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
    .map((n) => n.trim().slice(0, 240))
    .slice(0, 6);

  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    return {
      payload: null,
      parseError: 'JSON must include a non-empty "files" array.',
    };
  }

  const files: SkillFile[] = [];
  for (const item of obj.files) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.path !== "string" || typeof rec.content !== "string") continue;
    const safePath = sanitizeRelativePath(rec.path);
    if (!safePath) {
      return {
        payload: null,
        parseError: `Unsafe file path returned: "${rec.path}".`,
      };
    }
    files.push({
      path: safePath,
      content: normalizeEscapedNewlines(safePath, rec.content),
    });
  }

  if (files.length === 0) {
    return { payload: null, parseError: "No valid files found in JSON output." };
  }

  return {
    payload: {
      name: name || "custom-skill",
      summary,
      files,
      notes,
    },
  };
}

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in to create a skill." },
      { status: 401 }
    );
  }

  const rateKey = user.id || getClientIp(req);
  const rl = checkRateLimit(rateKey);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${rl.retryAfterSec}s before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
      }
    );
  }

  if (!hasAnyAiProvider()) {
    const cooldownMs = getNextCooldownRemainingMs();
    if (cooldownMs > 0) {
      const secs = Math.ceil(cooldownMs / 1000);
      return NextResponse.json(
        {
          error: `AI providers are cooling down after rate limits. Try again in ${secs}s.`,
          retryAfterSec: secs,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        error:
          "No AI provider is currently available. Configure GROQ_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY.",
      },
      { status: 503 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const mode = body.mode;
  const idea = typeof body.idea === "string" ? body.idea.trim() : "";

  if (!idea || idea.length < 6) {
    return NextResponse.json(
      { error: "Please describe your skill in at least a few words." },
      { status: 400 }
    );
  }
  if (idea.length > MAX_IDEA_CHARS) {
    return NextResponse.json(
      { error: `Description is too long (max ${MAX_IDEA_CHARS} characters).` },
      { status: 400 }
    );
  }

  // ── Mode 0: enhance plain-language idea into a structured prompt ──────
  if (mode === "enhance") {
    const res = await callAiWithFallback({
      messages: [
        {
          role: "system",
          content: [
            "You are a prompt engineer helping a user write a clear, well-structured description for an AI agent skill.",
            "Rewrite the user's plain-language idea into a clean, well-formatted prompt that keeps their exact intent without inventing unrelated features.",
            "Use this compact structure with short, direct bullet points:",
            "Goal: <1-2 clear sentences>",
            "When to use: <specific triggers/situations>",
            "Workflow:",
            "- <step 1>",
            "- <step 2>",
            "- <step 3>",
            "Expected output: <what the agent should deliver>",
            "Constraints:",
            "- <key rules / things to avoid>",
            "Return ONLY the rewritten prompt text (no markdown code fences, no preamble, no explanations). Keep it under 1,600 characters.",
          ].join("\n"),
        },
        { role: "user", content: `Original skill idea:\n${idea}` },
      ],
      temperature: 0.35,
      maxTokens: 900,
      jsonMode: false,
      timeoutMs: 12_000,
    });

    if (!res?.text?.trim()) {
      return NextResponse.json(
        { error: "Could not reach AI providers right now. Please try again in a moment." },
        { status: 502 }
      );
    }

    const enhanced = res.text
      .trim()
      .replace(/^```(?:\w+)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim()
      .slice(0, MAX_IDEA_CHARS);

    if (enhanced.length < 10) {
      return NextResponse.json(
        { error: "Could not enhance that prompt. Please try adding a bit more detail." },
        { status: 502 }
      );
    }

    return NextResponse.json({ provider: res.provider, enhanced });
  }

  // ── Mode 1: clarifying questions ──────────────────────────────────────
  if (mode === "questions") {
    const res = await callAiWithFallback({
      messages: [
        { role: "system", content: QUESTIONS_SYSTEM_PROMPT },
        { role: "user", content: `Skill idea:\n${idea}` },
      ],
      temperature: 0.3,
      maxTokens: 600,
      jsonMode: true,
      timeoutMs: 12_000,
    });

    if (!res) {
      return NextResponse.json(
        { error: "Could not reach AI providers right now. You can skip questions and generate directly." },
        { status: 502 }
      );
    }

    const parsed = extractJsonObject(res.text);
    const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const questions = rawQuestions
      .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === "object"))
      .slice(0, 3)
      .map((q, idx) => {
        const id = typeof q.id === "string" ? q.id.slice(0, 32) : `q${idx + 1}`;
        const isTrigger = id === "triggers" || idx === 1;
        return {
          id,
          label: isTrigger
            ? "When to trigger"
            : typeof q.label === "string" && q.label.trim()
              ? q.label.trim().slice(0, 48)
              : `Question ${idx + 1}`,
          question: isTrigger
            ? "Which phrases should trigger the skill?"
            : typeof q.question === "string" && q.question.trim()
              ? q.question.trim().slice(0, 180)
              : "Can you share an example request?",
          placeholder:
            typeof q.placeholder === "string"
              ? q.placeholder.trim().slice(0, 140)
              : "",
        };
      });

    if (questions.length === 0) {
      return NextResponse.json({
        provider: res.provider,
        questions: [
          {
            id: "examples",
            label: "Example request",
            question: "What might someone type when using this skill?",
            placeholder: "e.g., Turn these meeting notes into a quick summary",
          },
          {
            id: "triggers",
            label: "When to trigger",
            question: "Which phrases should trigger the skill?",
            placeholder: '"Summarize meeting" or "Turn transcript into summary"',
          },
          {
            id: "output",
            label: "Final result",
            question: "How should the final result look?",
            placeholder: "e.g., Short bullet points, a simple table, or a checklist",
          },
        ],
      });
    }

    return NextResponse.json({ provider: res.provider, questions });
  }

  // ── Mode 2 & 3: generate or revise ────────────────────────────────────
  if (mode !== "generate" && mode !== "revise") {
    return NextResponse.json(
      { error: 'Invalid mode. Use "questions", "generate", or "revise".' },
      { status: 400 }
    );
  }

  const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
  const answersText = rawAnswers
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
    .slice(0, 3)
    .map((a) => {
      const q = typeof a.question === "string" ? a.question.trim().slice(0, 200) : "";
      const ans = typeof a.answer === "string" ? a.answer.trim().slice(0, MAX_ANSWER_CHARS) : "";
      return ans ? `- ${q}\n  Answer: ${ans}` : "";
    })
    .filter(Boolean)
    .join("\n");

  let userPrompt = `Create a complete, validated AI skill for this request:\n\n${idea}`;
  if (answersText) {
    userPrompt += `\n\nClarifying details:\n${answersText}`;
  } else {
    userPrompt += `\n\n(The user skipped clarifying questions. Make sensible, concrete assumptions and avoid any placeholders or TODOs.)`;
  }

  if (mode === "revise") {
    const revision = typeof body.revision === "string" ? body.revision.trim() : "";
    if (!revision) {
      return NextResponse.json(
        { error: "Please describe the changes you want." },
        { status: 400 }
      );
    }
    if (revision.length > MAX_REVISION_CHARS) {
      return NextResponse.json(
        { error: `Revision request is too long (max ${MAX_REVISION_CHARS} characters).` },
        { status: 400 }
      );
    }

    const existingFilesRaw = Array.isArray(body.files) ? body.files : [];
    const safeExisting: SkillFile[] = [];
    let totalChars = 0;
    for (const item of existingFilesRaw) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.path !== "string" || typeof rec.content !== "string") continue;
      const safePath = sanitizeRelativePath(rec.path);
      if (!safePath) continue;
      totalChars += rec.content.length;
      if (totalChars > MAX_EXISTING_FILES_CHARS) break;
      safeExisting.push({ path: safePath, content: rec.content });
    }

    userPrompt =
      `Revise the existing skill below according to the user's change request.\n` +
      `Return the COMPLETE updated skill JSON (including unchanged files that should remain).\n\n` +
      `Original skill idea:\n${idea}\n\n` +
      `Current skill JSON:\n${JSON.stringify({ files: safeExisting })}\n\n` +
      `Requested changes:\n${revision}`;
  }

  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: GENERATE_SYSTEM_PROMPT },
    { role: "user", content: userPrompt },
  ];

  // Attempt 1 + up to 1 automatic retry (switching providers if JSON fails to parse)
  let lastProvider: string = "unknown";
  let failedJsonProviders: Array<"groq" | "gemini" | "openrouter"> = [];
  let lastValidationErrors: string[] = [];
  let lastPayload: GeneratedSkillPayload | null = null;
  let lastValidation = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const aiRes = await callAiWithFallback({
      messages,
      temperature: attempt === 0 ? 0.25 : 0.1,
      maxTokens: 8192,
      jsonMode: true,
      timeoutMs: 28_000,
      excludeProviders: failedJsonProviders.length > 0 ? failedJsonProviders : undefined,
    });

    if (!aiRes) {
      return NextResponse.json(
        {
          error:
            "All configured AI providers are temporarily unavailable or rate-limited. Please try again shortly.",
        },
        { status: 502 }
      );
    }

    lastProvider = aiRes.provider;
    const { payload, parseError } = parseGeneratedPayload(aiRes.text);

    if (!payload) {
      if (!failedJsonProviders.includes(aiRes.provider)) {
        failedJsonProviders = [...failedJsonProviders, aiRes.provider];
      }
      lastValidationErrors = [parseError || "Invalid JSON structure."];
      messages.push({ role: "assistant", content: aiRes.text.slice(0, 6000) });
      messages.push({
        role: "user",
        content: `Your output failed validation: ${lastValidationErrors.join("; ")}. Return strictly valid JSON matching the schema with properly escaped \\n and \\" inside strings and no trailing commas.`,
      });
      continue;
    }

    const validation = validateSkillBundle(payload.files, payload.name);
    lastPayload = payload;
    lastValidation = validation;

    if (validation.valid) {
      return NextResponse.json({
        provider: aiRes.provider,
        retried: attempt > 0,
        skill: payload,
        validation,
      });
    }

    lastValidationErrors = validation.errors.map((e) =>
      e.file ? `[${e.file}] ${e.message}` : e.message
    );

    if (attempt === 0) {
      messages.push({ role: "assistant", content: aiRes.text.slice(0, 6000) });
      messages.push({
        role: "user",
        content:
          `Your generated skill failed validation with these errors:\n` +
          lastValidationErrors.map((e) => `- ${e}`).join("\n") +
          `\n\nFix ALL errors and return the complete corrected JSON bundle.`,
      });
    }
  }

  // Return best-effort payload with validation errors so the user can edit & fix in preview
  if (lastPayload && lastValidation) {
    return NextResponse.json({
      provider: lastProvider,
      retried: true,
      skill: lastPayload,
      validation: lastValidation,
    });
  }

  return NextResponse.json(
    {
      error: `Generated output could not be validated: ${lastValidationErrors.join(" ")}`,
    },
    { status: 422 }
  );
}
