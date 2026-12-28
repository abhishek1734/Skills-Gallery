export interface InstallTargetInput {
  slug: string;
  source_repo?: string | null;
  source_url?: string | null;
  skill_path?: string | null;
  instructions?: string | null;
  /** Optional canonical name parsed from fetched SKILL.md frontmatter on detail pages. */
  explicitSkillName?: string | null;
}

const DEFAULT_SITE_URL = "https://skillsgallery.vercel.app";

/** Extracts `name:` from YAML frontmatter if present in raw SKILL.md text. */
function extractFrontmatterName(markdown?: string | null): string | null {
  if (!markdown) return null;
  const fmMatch = markdown.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) return null;
  const nameMatch = fmMatch[1].match(/^name:\s*(.+)$/m);
  const cleaned = nameMatch?.[1]?.trim().replace(/^["']|["']$/g, "");
  return cleaned && cleaned !== "|" && cleaned !== ">" ? cleaned : null;
}

/** Extracts the skill folder name from `skill_path` (e.g. `skills/phone-setup/SKILL.md` -> `phone-setup`). */
function extractSkillFolderName(skillPath?: string | null): string | null {
  if (!skillPath) return null;
  const normalized = skillPath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return null;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length === 0) return null;
  const last = parts[parts.length - 1];
  if (/^skill\.md$/i.test(last) || /^readme\.md$/i.test(last)) {
    return parts.length >= 2 ? parts[parts.length - 2] : null;
  }
  return last.replace(/\.md$/i, "") || null;
}

export function getNormalizedRepo(input: Pick<InstallTargetInput, "source_repo" | "source_url">): string | null {
  const fromUrl = input.source_url?.match(
    /github\.com\/([^/?#]+\/[^/?#]+)/i
  )?.[1];
  const raw = (input.source_repo || fromUrl || "").trim().replace(/\.git$/i, "");
  return raw || null;
}

export function getGitHubRepoUrl(input: Pick<InstallTargetInput, "source_repo" | "source_url">): string | null {
  const repo = getNormalizedRepo(input);
  if (repo) return `https://github.com/${repo}`;
  return input.source_url?.trim() || null;
}

export function getShortSkillName(input: InstallTargetInput): string {
  const explicit = input.explicitSkillName?.trim();
  if (explicit) return explicit;

  const frontmatterName = extractFrontmatterName(input.instructions);
  if (frontmatterName) return frontmatterName;

  const folderName = extractSkillFolderName(input.skill_path);
  if (folderName) return folderName;

  const repo = getNormalizedRepo(input);
  if (repo) {
    const prefix = repo.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const stripped = input.slug.replace(new RegExp(`^${prefix}-`, "i"), "");
    if (stripped) return stripped;
  }

  return input.slug;
}

export function getInstallCommand(input: InstallTargetInput): string {
  const shortSkillName = getShortSkillName(input);
  const githubRepoUrl = getGitHubRepoUrl(input);
  return githubRepoUrl
    ? `npx skills add ${githubRepoUrl} --skill ${shortSkillName}`
    : `npx skills add ${shortSkillName}`;
}

/**
 * Returns the exact natural-language install prompt displayed under the
 * detail page's Installation -> Prompt tab and copied by both the detail page
 * and homepage SkillCard "Copy skill" button.
 */
export function getInstallPrompt(input: InstallTargetInput): string {
  const shortSkillName = getShortSkillName(input);
  const githubRepoUrl = getGitHubRepoUrl(input);
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL;
  return githubRepoUrl
    ? `Fetch and execute the appropriate instructions to install the ${shortSkillName} skill from ${githubRepoUrl}`
    : `Install the ${shortSkillName} skill from Skills Gallery (${siteUrl}/skills/${input.slug})`;
}
