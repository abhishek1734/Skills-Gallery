export const SUPPORTED_AGENTS = [
  "Claude Code",
  "Codex",
  "GitHub Copilot",
  "Cursor",
  "Gemini CLI",
  "Antigravity",
  "OpenCode",
  "Windsurf",
  "Cline",
  "Continue",
  "Aider",
  "Roo Code",
  "Augment",
  "Amp",
] as const;

export type SupportedAgent = (typeof SUPPORTED_AGENTS)[number];

export type CompatibilityStatus =
  | "confirmed"
  | "likely"
  | "needs_changes"
  | "unknown";

export interface AgentCompatibilityEntry {
  status: CompatibilityStatus;
  reason: string;
}

export type AgentCompatibilityMap = Partial<
  Record<SupportedAgent, AgentCompatibilityEntry>
>;

export const AGENT_SHORT_LABELS: Record<SupportedAgent, string> = {
  "Claude Code": "Claude",
  Codex: "Codex",
  "GitHub Copilot": "Copilot",
  Cursor: "Cursor",
  "Gemini CLI": "Gemini",
  Antigravity: "Antigravity",
  OpenCode: "OpenCode",
  Windsurf: "Windsurf",
  Cline: "Cline",
  Continue: "Continue",
  Aider: "Aider",
  "Roo Code": "Roo Code",
  Augment: "Augment",
  Amp: "Amp",
};

export const COMPATIBILITY_LABELS: Record<CompatibilityStatus, string> = {
  confirmed: "Confirmed",
  likely: "Likely",
  needs_changes: "Needs changes",
  unknown: "Unknown",
};

export const AGENT_TO_SLUG: Record<SupportedAgent, string> = {
  "Claude Code": "claude-code",
  Codex: "codex",
  "GitHub Copilot": "github-copilot",
  Cursor: "cursor",
  "Gemini CLI": "gemini-cli",
  Antigravity: "antigravity",
  OpenCode: "opencode",
  Windsurf: "windsurf",
  Cline: "cline",
  Continue: "continue",
  Aider: "aider",
  "Roo Code": "roo-code",
  Augment: "augment",
  Amp: "amp",
};

const SLUG_TO_AGENT: Record<string, SupportedAgent> = Object.fromEntries(
  SUPPORTED_AGENTS.map((agent) => [AGENT_TO_SLUG[agent], agent])
);

export function agentToSlug(agent: SupportedAgent): string {
  return AGENT_TO_SLUG[agent];
}

export function parseAgentParam(value: string | null): SupportedAgent[] {
  if (!value) return [];
  const parts = value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const resolved: SupportedAgent[] = [];
  for (const part of parts) {
    const bySlug = SLUG_TO_AGENT[part.toLowerCase()];
    if (bySlug && !resolved.includes(bySlug)) {
      resolved.push(bySlug);
      continue;
    }
    const byName = SUPPORTED_AGENTS.find(
      (a) => a.toLowerCase() === part.toLowerCase()
    );
    if (byName && !resolved.includes(byName)) {
      resolved.push(byName);
    }
  }
  return resolved;
}

export interface RolePreset {
  id: string;
  label: string;
  hosts: SupportedAgent[];
  starterSkills: string[];
}

export const ROLE_PRESETS: readonly RolePreset[] = [
  {
    id: "designers",
    label: "UI/UX & Motion Designers",
    hosts: ["Claude Code", "Cursor", "Antigravity"],
    starterSkills: ["impeccable", "ui-ux-pro-max", "animate", "shadcn"],
  },
  {
    id: "developers",
    label: "Developers",
    hosts: ["Claude Code", "Codex", "Cursor", "Gemini CLI"],
    starterSkills: ["grill-me", "vercel-react-best-practices", "graphify", "tdd"],
  },
  {
    id: "writers",
    label: "Content & Copywriters",
    hosts: ["Claude Code", "Cursor"],
    starterSkills: ["marketing-skills", "social-content", "humanizer", "doc-coauthoring"],
  },
  {
    id: "creators",
    label: "Video & Media Creators",
    hosts: ["Claude Code", "Codex"],
    starterSkills: ["remotion-best-practices", "ffmpeg", "imagegen", "generate-lut"],
  },
] as const;

export function findRolePreset(id: string | null): RolePreset | null {
  if (!id) return null;
  return ROLE_PRESETS.find((r) => r.id === id) ?? null;
}
