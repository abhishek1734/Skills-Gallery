/**
 * Pure TypeScript validator & path sanitizer for AI-generated skills.
 *
 * Validation rules adapted from OpenAI's `skill-creator`
 * (https://github.com/openai/skills — skills/.system/skill-creator),
 * licensed under the Apache License, Version 2.0.
 *
 * Notice: No remote or generated scripts are ever executed.
 */

export const MAX_SKILL_NAME_LENGTH = 64;
export const MAX_DESCRIPTION_LENGTH = 1024;
export const MAX_SKILL_BODY_LINES = 500;
export const MAX_FILES_PER_SKILL = 16;
export const MAX_FILE_BYTES = 120_000;

const ALLOWED_FRONTMATTER_KEYS = new Set(["name", "description"]);

const DISALLOWED_FILE_PATTERNS = [
  /^readme(\.[^/]+)?$/i,
  /^changelog(\.[^/]+)?$/i,
  /^installation_guide(\.[^/]+)?$/i,
  /^quick_reference(\.[^/]+)?$/i,
  /^contributing(\.[^/]+)?$/i,
  /^todo(\.[^/]+)?$/i,
  /^history(\.[^/]+)?$/i,
  /^license(\.[^/]+)?$/i,
];

const PLACEHOLDER_PATTERNS = [
  /\bTODO\b/,
  /\bTBD\b/,
  /\bFIXME\b/,
  /\[(?:TODO|INSERT|REPLACE|YOUR_[A-Z_]+)[^\]]*\]/i,
  /<(?:placeholder|your[-_][^>]+)>/i,
];

export interface SkillFile {
  path: string;
  content: string;
}

export interface GeneratedSkillPayload {
  name: string;
  summary: string;
  files: SkillFile[];
  notes: string[];
}

export interface ValidationIssue {
  level: "error" | "warning";
  file?: string;
  code: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  name: string | null;
  description: string | null;
  bodyLineCount: number;
  hasScripts: boolean;
  issues: ValidationIssue[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

/**
 * Normalize a freeform label into valid hyphen-case skill name.
 */
export function normalizeSkillName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SKILL_NAME_LENGTH)
    .replace(/-+$/g, "");
}

/**
 * Validate a skill name against OpenAI skill-creator rules.
 */
export function validateSkillName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Skill name is required.";
  if (trimmed.length > MAX_SKILL_NAME_LENGTH) {
    return `Name is too long (${trimmed.length} chars). Max is ${MAX_SKILL_NAME_LENGTH}.`;
  }
  if (!/^[a-z0-9-]+$/.test(trimmed)) {
    return `Name "${trimmed}" must use lowercase letters, digits, and hyphens only.`;
  }
  if (trimmed.startsWith("-") || trimmed.endsWith("-") || trimmed.includes("--")) {
    return `Name "${trimmed}" cannot start/end with a hyphen or contain consecutive hyphens.`;
  }
  return null;
}

/**
 * Sanitize a relative file path inside a skill directory.
 * Returns null if the path is unsafe or invalid.
 */
export function sanitizeRelativePath(rawPath: string): string | null {
  if (typeof rawPath !== "string") return null;
  const normalized = rawPath.replace(/\\/g, "/").trim().replace(/^\.\/+/, "");
  if (!normalized || normalized.length > 180) return null;
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return null;
  if (normalized.includes("\0") || normalized.includes("//")) return null;

  const segments = normalized.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") return null;
    if (seg.startsWith(".")) return null; // block dotfiles
    if (!/^[a-zA-Z0-9._-]+$/.test(seg)) return null;
  }

  return segments.join("/");
}

/**
 * Check whether a sanitized path is allowed by skill-creator structure rules.
 */
export function isAllowedSkillPath(path: string): { ok: boolean; reason?: string } {
  const parts = path.split("/");
  const base = parts[parts.length - 1];

  for (const rx of DISALLOWED_FILE_PATTERNS) {
    if (rx.test(base)) {
      return {
        ok: false,
        reason: `Extraneous file "${path}" is not allowed (no README, changelog, or auxiliary docs).`,
      };
    }
  }

  if (parts.length === 1) {
    if (path === "SKILL.md") return { ok: true };
    return {
      ok: false,
      reason: `Only SKILL.md may live at the skill root (found "${path}"). Put supporting files in scripts/, references/, assets/, or agents/.`,
    };
  }

  const top = parts[0];
  if (top === "agents") {
    if (path === "agents/openai.yaml") return { ok: true };
    return {
      ok: false,
      reason: `Only agents/openai.yaml is allowed inside agents/ (found "${path}").`,
    };
  }

  if (top === "scripts" || top === "references" || top === "assets") {
    if (parts.length > 3) {
      return {
        ok: false,
        reason: `Keep "${top}/" shallow (avoid deeply nested path "${path}").`,
      };
    }
    return { ok: true };
  }

  return {
    ok: false,
    reason: `Unexpected folder "${top}/" in "${path}". Use scripts/, references/, assets/, or agents/.`,
  };
}

/**
 * Minimal, strict YAML frontmatter parser tailored for SKILL.md.
 * Handles single-line quoted/unquoted values and folded/literal multiline blocks (`>`, `|`, `>-`, `|-`).
 */
export function parseSkillFrontmatter(content: string): {
  ok: boolean;
  error?: string;
  fields: Record<string, string>;
  body: string;
} {
  const normalized = content.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return {
      ok: false,
      error: "SKILL.md must start with YAML frontmatter (---).",
      fields: {},
      body: normalized,
    };
  }

  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return {
      ok: false,
      error: "YAML frontmatter is missing a closing --- delimiter.",
      fields: {},
      body: normalized,
    };
  }

  const rawFrontmatter = normalized.slice(4, endIdx);
  const afterClose = normalized.slice(endIdx + 4);
  const body = afterClose.replace(/^\n+/, "");

  const lines = rawFrontmatter.split("\n");
  const fields: Record<string, string> = {};

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i += 1;
      continue;
    }

    const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      return {
        ok: false,
        error: `Invalid YAML line in frontmatter: "${line.trim().slice(0, 60)}".`,
        fields,
        body,
      };
    }

    const key = match[1];
    let val = match[2].trim();

    if (key in fields) {
      return {
        ok: false,
        error: `Duplicate frontmatter key "${key}".`,
        fields,
        body,
      };
    }

    if (val === "|" || val === ">" || val === "|-" || val === ">-") {
      const blockLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push("");
          i += 1;
          continue;
        }
        if (!/^[ \t]+/.test(nextLine)) break;
        blockLines.push(nextLine.trim());
        i += 1;
      }
      val = val.startsWith(">")
        ? blockLines.filter(Boolean).join(" ").trim()
        : blockLines.join("\n").trim();
      fields[key] = val;
      continue;
    }

    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      const inner = val.slice(1, -1);
      val = val.startsWith('"')
        ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\")
        : inner.replace(/''/g, "'");
    }

    fields[key] = val;
    i += 1;
  }

  return { ok: true, fields, body };
}

/**
 * Validate a complete skill file bundle (for both server retry checks and live client UI).
 */
export function validateSkillBundle(
  files: SkillFile[],
  expectedName?: string
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const seenPaths = new Set<string>();

  if (!Array.isArray(files) || files.length === 0) {
    issues.push({
      level: "error",
      code: "NO_FILES",
      message: "Skill bundle must contain at least SKILL.md.",
    });
  }

  if (files.length > MAX_FILES_PER_SKILL) {
    issues.push({
      level: "error",
      code: "TOO_MANY_FILES",
      message: `Too many files (${files.length}). Keep skills lean (max ${MAX_FILES_PER_SKILL} files).`,
    });
  }

  let hasScripts = false;
  let skillMdContent: string | null = null;

  for (const file of files) {
    const safe = sanitizeRelativePath(file.path);
    if (!safe) {
      issues.push({
        level: "error",
        file: String(file.path),
        code: "UNSAFE_PATH",
        message: `Unsafe or invalid file path "${file.path}".`,
      });
      continue;
    }

    if (safe !== file.path) {
      issues.push({
        level: "warning",
        file: safe,
        code: "PATH_NORMALIZED",
        message: `Path "${file.path}" was normalized to "${safe}".`,
      });
    }

    if (seenPaths.has(safe)) {
      issues.push({
        level: "error",
        file: safe,
        code: "DUPLICATE_PATH",
        message: `Duplicate file path "${safe}".`,
      });
      continue;
    }
    seenPaths.add(safe);

    const allowed = isAllowedSkillPath(safe);
    if (!allowed.ok) {
      issues.push({
        level: "error",
        file: safe,
        code: "DISALLOWED_PATH",
        message: allowed.reason || `Disallowed path "${safe}".`,
      });
    }

    if (safe.startsWith("scripts/")) {
      hasScripts = true;
    }

    if (typeof file.content !== "string") {
      issues.push({
        level: "error",
        file: safe,
        code: "INVALID_CONTENT",
        message: `File "${safe}" content must be text.`,
      });
      continue;
    }

    if (file.content.length > MAX_FILE_BYTES) {
      issues.push({
        level: "error",
        file: safe,
        code: "FILE_TOO_LARGE",
        message: `File "${safe}" exceeds the ${Math.round(MAX_FILE_BYTES / 1000)} KB limit.`,
      });
    }

    if (!file.content.trim()) {
      issues.push({
        level: "error",
        file: safe,
        code: "EMPTY_FILE",
        message: `File "${safe}" is empty.`,
      });
    }

    // Check for placeholders / TODOs
    for (const rx of PLACEHOLDER_PATTERNS) {
      if (rx.test(file.content)) {
        issues.push({
          level: "error",
          file: safe,
          code: "PLACEHOLDER_FOUND",
          message: `Remove placeholder/TODO text in "${safe}".`,
        });
        break;
      }
    }

    if (safe === "SKILL.md") {
      skillMdContent = file.content;
    }

    if (safe === "agents/openai.yaml") {
      if (!/^interface:/m.test(file.content)) {
        issues.push({
          level: "error",
          file: safe,
          code: "INVALID_OPENAI_YAML",
          message: 'agents/openai.yaml must include an "interface:" block.',
        });
      }
    }
  }

  let parsedName: string | null = null;
  let parsedDescription: string | null = null;
  let bodyLineCount = 0;

  if (skillMdContent === null) {
    issues.push({
      level: "error",
      file: "SKILL.md",
      code: "MISSING_SKILL_MD",
      message: "Missing required SKILL.md at the skill root.",
    });
  } else {
    const fm = parseSkillFrontmatter(skillMdContent);
    if (!fm.ok) {
      issues.push({
        level: "error",
        file: "SKILL.md",
        code: "INVALID_FRONTMATTER",
        message: fm.error || "Invalid YAML frontmatter in SKILL.md.",
      });
    } else {
      const keys = Object.keys(fm.fields);
      const unexpected = keys.filter((k) => !ALLOWED_FRONTMATTER_KEYS.has(k));
      if (unexpected.length > 0) {
        issues.push({
          level: "error",
          file: "SKILL.md",
          code: "UNEXPECTED_FRONTMATTER_KEYS",
          message: `Frontmatter may only contain "name" and "description" (found: ${unexpected.join(", ")}).`,
        });
      }

      if (!("name" in fm.fields) || !fm.fields.name.trim()) {
        issues.push({
          level: "error",
          file: "SKILL.md",
          code: "MISSING_NAME",
          message: 'Frontmatter is missing required "name".',
        });
      } else {
        parsedName = fm.fields.name.trim();
        const nameErr = validateSkillName(parsedName);
        if (nameErr) {
          issues.push({
            level: "error",
            file: "SKILL.md",
            code: "INVALID_NAME",
            message: nameErr,
          });
        }
        if (expectedName && expectedName.trim() && parsedName !== expectedName.trim()) {
          issues.push({
            level: "error",
            file: "SKILL.md",
            code: "NAME_MISMATCH",
            message: `Folder name "${expectedName}" must match frontmatter name "${parsedName}".`,
          });
        }
      }

      if (!("description" in fm.fields) || !fm.fields.description.trim()) {
        issues.push({
          level: "error",
          file: "SKILL.md",
          code: "MISSING_DESCRIPTION",
          message: 'Frontmatter is missing required "description".',
        });
      } else {
        parsedDescription = fm.fields.description.trim();
        if (parsedDescription.includes("<") || parsedDescription.includes(">")) {
          issues.push({
            level: "error",
            file: "SKILL.md",
            code: "DESCRIPTION_ANGLE_BRACKETS",
            message: "Description cannot contain angle brackets (< or >).",
          });
        }
        if (parsedDescription.length > MAX_DESCRIPTION_LENGTH) {
          issues.push({
            level: "error",
            file: "SKILL.md",
            code: "DESCRIPTION_TOO_LONG",
            message: `Description is too long (${parsedDescription.length} chars). Max is ${MAX_DESCRIPTION_LENGTH}.`,
          });
        }
        if (parsedDescription.length < 30) {
          issues.push({
            level: "warning",
            file: "SKILL.md",
            code: "DESCRIPTION_SHORT",
            message: "Description is very short. Say both what the skill does and when to trigger it.",
          });
        }
      }

      const body = fm.body.trim();
      bodyLineCount = body ? body.split("\n").length : 0;

      if (bodyLineCount === 0) {
        issues.push({
          level: "error",
          file: "SKILL.md",
          code: "EMPTY_BODY",
          message: "SKILL.md body instructions cannot be empty.",
        });
      } else if (bodyLineCount >= MAX_SKILL_BODY_LINES) {
        issues.push({
          level: "error",
          file: "SKILL.md",
          code: "BODY_TOO_LONG",
          message: `SKILL.md body has ${bodyLineCount} lines. Keep it under ${MAX_SKILL_BODY_LINES} lines and move detail into references/.`,
        });
      }

      // Check openai.yaml default_prompt references $skill-name
      const openaiYaml = files.find((f) => sanitizeRelativePath(f.path) === "agents/openai.yaml");
      if (openaiYaml && parsedName && !openaiYaml.content.includes(`$${parsedName}`)) {
        issues.push({
          level: "warning",
          file: "agents/openai.yaml",
          code: "DEFAULT_PROMPT_MISSING_SKILL",
          message: `Consider referencing $${parsedName} inside agents/openai.yaml interface.default_prompt.`,
        });
      }
    }
  }

  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");

  return {
    valid: errors.length === 0,
    name: parsedName,
    description: parsedDescription,
    bodyLineCount,
    hasScripts,
    issues,
    errors,
    warnings,
  };
}
