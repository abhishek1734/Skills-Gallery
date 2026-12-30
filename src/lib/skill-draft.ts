/**
 * Shared types, builders, sample data, and localStorage draft helpers
 * for the /create skill builder. Zero AI calls, zero external deps.
 */

import {
  MAX_DESCRIPTION_LENGTH,
  normalizeSkillName,
  parseSkillFrontmatter,
  sanitizeRelativePath,
  type SkillFile,
} from "@/lib/skill-validator";

export type CreateMode = "ai" | "manual";
export type SupportingFolder = "references" | "scripts" | "assets";

export const MAX_BUNDLE_FILES = 16;
export const MAX_TEXT_FILE_BYTES = 120_000;
export const MAX_BINARY_FILE_BYTES = 1_500_000;
export const MAX_TOTAL_IMPORT_BYTES = 4_000_000;

export const DRAFT_STORAGE_KEY = "skills-gallery:create-draft:v1";

export interface SupportingFileItem {
  path: string; // e.g. references/checklist.md
  kind: "text" | "binary";
  size: number;
  mimeType: string;
  source?: "created" | "uploaded";
  content?: string; // present for text files
  dataBase64?: string; // present for binary assets (used for ZIP export & upload)
}

export interface BundleFileRecord {
  path: string;
  type: string; // MIME type or extension hint
  size: number;
  kind: "text" | "binary";
  content?: string;
  storage_path?: string;
}

export interface SampleSkillPreset {
  name: string;
  description: string;
  triggers: string;
  instructions: string;
  expectedOutput: string;
  includeYaml: boolean;
  supportingFiles: SupportingFileItem[];
}

export const SAMPLE_SKILL_PRESET: SampleSkillPreset = {
  name: "release-notes-writer",
  description:
    "Turns merged pull requests or a changelog list into crisp, user-facing release notes grouped by Added, Changed, and Fixed. Use when preparing a product release or announcing an update.",
  triggers: "write release notes, draft changelog, summarize what shipped",
  instructions: [
    "1. Read the list of merged pull requests, commit summaries, or bullet notes.",
    "2. Group user-facing changes under **Added**, **Changed**, and **Fixed**.",
    "3. Rewrite technical jargon into plain language describing the benefit to the user.",
    "4. Skip internal chores (refactors, dependency bumps, CI tweaks) unless they affect users.",
    "5. Flag any breaking change at the top with a short migration step.",
  ].join("\n"),
  expectedOutput: [
    "## v1.4.0 — Highlights",
    "- One-sentence summary of the biggest user-visible improvement.",
    "",
    "### Added",
    "- Live preview beside the editor so you can check formatting as you type.",
    "",
    "### Fixed",
    "- Multi-line descriptions no longer break YAML frontmatter parsing.",
  ].join("\n"),
  includeYaml: false,
  supportingFiles: [
    {
      path: "references/tone-guide.md",
      kind: "text",
      size: 212,
      mimeType: "text/markdown",
      content: [
        "# Release Notes Tone Guide",
        "",
        "- Use short, active sentences.",
        "- Lead with what changed for the reader, not how it was coded.",
        "- Avoid vague words like 'improved' or 'enhanced' without saying what got better.",
        "",
      ].join("\n"),
    },
  ],
};

export function collapseSingleLine(input: string): string {
  return input
    .replace(/[<>]/g, "")
    .replace(/"/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseTriggerList(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.replace(/[<>"]/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 10);
}

/**
 * Builds the final SKILL.md frontmatter `description` combining the main
 * description and any optional trigger phrases so both count toward the
 * 1,024-character limit accurately.
 */
export function computeCombinedDescription(
  rawDesc: string,
  rawTriggers: string
): {
  cleanDesc: string;
  triggers: string[];
  combined: string;
  length: number;
  overLimit: boolean;
} {
  const cleanDesc = collapseSingleLine(rawDesc);
  const triggers = parseTriggerList(rawTriggers);

  let combined = cleanDesc;
  if (cleanDesc && triggers.length > 0) {
    const base = cleanDesc.replace(/\.$/, "");
    combined = `${base}. Use when the user asks things like: ${triggers
      .map((t) => `'${t}'`)
      .join(", ")}.`;
  } else if (!cleanDesc && triggers.length > 0) {
    combined = `Use when the user asks things like: ${triggers
      .map((t) => `'${t}'`)
      .join(", ")}.`;
  }

  return {
    cleanDesc,
    triggers,
    combined,
    length: combined.length,
    overLimit: combined.length > MAX_DESCRIPTION_LENGTH,
  };
}

export function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 100);
}

export function buildSkillMarkdown(input: {
  name: string;
  description: string;
  triggers: string;
  instructions: string;
  expectedOutput: string;
}): string {
  const normalizedName = normalizeSkillName(input.name) || "your-skill-name";
  const { combined } = computeCombinedDescription(
    input.description,
    input.triggers
  );
  const desc = combined || "Describe what this skill does and when to use it.";
  const heading = titleFromSlug(normalizedName);
  const body = input.instructions.trim();
  const output = input.expectedOutput.trim();

  const sections: string[] = [
    "---",
    `name: ${normalizedName}`,
    `description: "${desc}"`,
    "---",
    "",
  ];

  if (body) {
    sections.push(body.startsWith("#") ? body : `# ${heading}\n\n${body}`);
  } else {
    sections.push(`# ${heading}`);
  }

  if (output) {
    sections.push("", "## Expected Output", "", output);
  }

  sections.push("");
  return sections.join("\n");
}

export function buildOpenAiYaml(name: string, description: string): string {
  const normalizedName = normalizeSkillName(name) || "your-skill-name";
  const heading = titleFromSlug(normalizedName);
  const shortDesc = collapseSingleLine(description).slice(0, 64).trim() || heading;
  return [
    "interface:",
    `  display_name: "${heading}"`,
    `  short_description: "${shortDesc}"`,
    `  default_prompt: "Use $${normalizedName} to help with this task."`,
    "",
  ].join("\n");
}

export function extractSupportingFilesForValidation(
  supporting: SupportingFileItem[],
  includeYaml: boolean,
  name: string,
  description: string,
  skillMd: string
): SkillFile[] {
  const files: SkillFile[] = [{ path: "SKILL.md", content: skillMd }];
  if (includeYaml) {
    files.push({
      path: "agents/openai.yaml",
      content: buildOpenAiYaml(name, description),
    });
  }
  for (const item of supporting) {
    if (item.kind === "text") {
      files.push({ path: item.path, content: item.content ?? "" });
    } else {
      // Validator expects text entries; represent binary assets safely as non-empty marker
      files.push({
        path: item.path,
        content: `[binary asset: ${item.mimeType}, ${item.size} bytes]`,
      });
    }
  }
  return files;
}

export function parseImportedSkillMd(rawContent: string): {
  name: string;
  description: string;
  triggers: string;
  instructions: string;
  expectedOutput: string;
} {
  const fm = parseSkillFrontmatter(rawContent);
  let name = fm.fields.name ?? "";
  let description = fm.fields.description ?? "";
  let triggers = "";

  const triggerMatch = description.match(
    /\.?\s*Use when the user asks things like:\s*(.+?)\.?$/i
  );
  if (triggerMatch?.[1]) {
    description = description.slice(0, triggerMatch.index).trim();
    triggers = triggerMatch[1]
      .split(",")
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
      .filter(Boolean)
      .join(", ");
  }

  let body = (fm.ok ? fm.body : rawContent).replace(/\r\n/g, "\n").trim();
  let expectedOutput = "";

  const outputMatch = body.match(/\n##\s+Expected Output\s*\n+([\s\S]*)$/i);
  if (outputMatch && outputMatch.index !== undefined) {
    expectedOutput = outputMatch[1].trim();
    body = body.slice(0, outputMatch.index).trim();
  }

  name = normalizeSkillName(name);

  return {
    name,
    description,
    triggers,
    instructions: body,
    expectedOutput,
  };
}

export function inferMimeType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "md":
      return "text/markdown";
    case "txt":
      return "text/plain";
    case "py":
      return "text/x-python";
    case "sh":
      return "text/x-shellscript";
    case "js":
    case "mjs":
      return "text/javascript";
    case "ts":
      return "text/typescript";
    case "json":
      return "application/json";
    case "yaml":
    case "yml":
      return "text/yaml";
    case "css":
      return "text/css";
    case "html":
      return "text/html";
    case "csv":
      return "text/csv";
    case "svg":
      return "image/svg+xml";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

export function isLikelyTextFile(path: string, bytes?: Uint8Array): boolean {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const textExts = new Set([
    "md",
    "txt",
    "py",
    "sh",
    "bash",
    "js",
    "mjs",
    "cjs",
    "ts",
    "tsx",
    "jsx",
    "json",
    "yaml",
    "yml",
    "toml",
    "ini",
    "cfg",
    "csv",
    "sql",
    "css",
    "html",
    "xml",
    "svg",
  ]);
  if (bytes) {
    // Reject obvious binary bytes (null byte in first 4KB)
    const sampleLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0) return false;
    }
  }
  return textExts.has(ext) || !bytes;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildSafeSupportingPath(
  folder: SupportingFolder,
  rawFileName: string
): string | null {
  const cleaned = rawFileName
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^(references|scripts|assets)\//i, "");
  return sanitizeRelativePath(`${folder}/${cleaned}`);
}

export interface CreateDraftState {
  version: 1;
  savedAt: number;
  createMode: CreateMode;
  idea: string;
  manualName: string;
  manualDesc: string;
  manualTriggers: string;
  manualBody: string;
  manualExpectedOutput: string;
  manualIncludeYaml: boolean;
  supportingFiles: SupportingFileItem[];
  hadUploadedFiles?: boolean;
  submitAuthor: string;
  submitTitle: string;
  submitSummary: string;
  submitCategory: string;
  submitTags: string;
  submitAgents: string[];
  submitLicense: string;
  submitSourceUrl: string;
}

export function loadCreateDraft(): CreateDraftState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CreateDraftState>;
    if (!parsed || parsed.version !== 1) return null;
    return parsed as CreateDraftState;
  } catch {
    return null;
  }
}

export function saveCreateDraft(draft: CreateDraftState): boolean {
  if (typeof window === "undefined") return false;
  const uploadedCount = draft.supportingFiles.filter(
    (f) => f.source === "uploaded" || f.kind === "binary"
  ).length;
  const persisted: CreateDraftState = {
    ...draft,
    hadUploadedFiles: Boolean(draft.hadUploadedFiles || uploadedCount > 0),
    // Never keep uploaded files or binary payloads in localStorage drafts
    supportingFiles: draft.supportingFiles.filter(
      (f) => f.source !== "uploaded" && f.kind !== "binary"
    ),
  };
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(persisted));
    return true;
  } catch {
    return false;
  }
}

export function clearCreateDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
