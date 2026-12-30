export interface CreatorAboutSettings {
  visible: boolean;
  name: string;
  handle: string;
  bio: string;
  avatarUrl: string;
  githubUrl: string;
  websiteUrl: string;
  twitterHandle: string;
  authorSlug: string;
  skillsButtonLabel: string;
}

export const CREATOR_SETTINGS_KEY = "creator_about";

export const DEFAULT_CREATOR_SETTINGS: CreatorAboutSettings = {
  visible: true,
  name: "Abhishek Kumar",
  handle: "abhishek1734",
  bio: "Designer & builder creating practical tools for AI agents and the people who work with them. I built Skills Gallery so you can discover, preview, and install vetted skills without digging through scattered GitHub repos.",
  avatarUrl: "https://github.com/abhishek1734.png?size=160",
  githubUrl: "https://github.com/abhishek1734",
  websiteUrl: "",
  twitterHandle: "",
  authorSlug: "abhishek1734",
  skillsButtonLabel: "Creator's skills",
};

export function sanitizeCreatorSettings(
  input: Partial<CreatorAboutSettings> | null | undefined
): CreatorAboutSettings {
  if (!input || typeof input !== "object") return DEFAULT_CREATOR_SETTINGS;

  const cleanUrl = (val: unknown, fallback: string): string => {
    if (typeof val !== "string") return fallback;
    const trimmed = val.trim();
    if (!trimmed) return "";
    return /^https?:\/\//i.test(trimmed) ? trimmed.slice(0, 300) : fallback;
  };

  return {
    visible:
      typeof input.visible === "boolean"
        ? input.visible
        : DEFAULT_CREATOR_SETTINGS.visible,
    name:
      typeof input.name === "string" && input.name.trim()
        ? input.name.trim().slice(0, 80)
        : DEFAULT_CREATOR_SETTINGS.name,
    handle:
      typeof input.handle === "string" && input.handle.trim()
        ? input.handle.trim().replace(/^@+/, "").slice(0, 50)
        : DEFAULT_CREATOR_SETTINGS.handle,
    bio:
      typeof input.bio === "string"
        ? input.bio.trim().slice(0, 600)
        : DEFAULT_CREATOR_SETTINGS.bio,
    avatarUrl: cleanUrl(input.avatarUrl, DEFAULT_CREATOR_SETTINGS.avatarUrl),
    githubUrl: cleanUrl(input.githubUrl, DEFAULT_CREATOR_SETTINGS.githubUrl),
    websiteUrl: cleanUrl(input.websiteUrl, ""),
    twitterHandle:
      typeof input.twitterHandle === "string"
        ? input.twitterHandle.trim().replace(/^@+/, "").slice(0, 50)
        : "",
    authorSlug:
      typeof input.authorSlug === "string" && input.authorSlug.trim()
        ? input.authorSlug
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 60) || DEFAULT_CREATOR_SETTINGS.authorSlug
        : DEFAULT_CREATOR_SETTINGS.authorSlug,
    skillsButtonLabel:
      typeof input.skillsButtonLabel === "string" &&
      input.skillsButtonLabel.trim()
        ? input.skillsButtonLabel.trim().slice(0, 40)
        : DEFAULT_CREATOR_SETTINGS.skillsButtonLabel,
  };
}
