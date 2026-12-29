"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  Loader2,
  LogIn,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Wand2,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useToast } from "@/components/ToastProvider";
import {
  normalizeSkillName,
  validateSkillBundle,
  type SkillFile,
} from "@/lib/skill-validator";
import { triggerSkillZipDownload } from "@/lib/zip-builder";
import { SKILL_CATEGORIES, type SkillCategory } from "@/types/database";

type Step = "describe" | "questions" | "result" | "submit";
type InstallAgent = "claude" | "codex" | "cursor";

interface ClarifyingQuestion {
  id: string;
  label: string;
  question: string;
  placeholder?: string;
}

const STARTER_IDEAS = [
  {
    label: "Commit message writer",
    text: "Write clear Conventional Commits messages by reviewing staged git diff summaries and keeping the subject under 72 characters.",
  },
  {
    label: "CSV cleaner script",
    text: "Clean messy CSV exports by normalizing column headers, trimming whitespace, deduplicating rows, and flagging empty required fields with a Python script.",
  },
  {
    label: "Meeting notes recap",
    text: "Turn messy meeting transcripts into an executive summary, decisions made, and an action-item table with owners and due dates.",
  },
];

const AGENT_INSTALL_INFO: Record<
  InstallAgent,
  {
    label: string;
    pathLabel: string;
    command: (name: string) => string;
    steps: string[];
  }
> = {
  claude: {
    label: "Claude Code",
    pathLabel: "~/.claude/skills/",
    command: (name) =>
      `mkdir -p ~/.claude/skills && unzip ${name}.zip -d ~/.claude/skills/`,
    steps: [
      "Unzip the downloaded archive into ~/.claude/skills/ (or .claude/skills/ inside a single project).",
      "Start a new Claude Code session so it discovers the SKILL.md frontmatter.",
      "Ask normally — Claude Code triggers it when your request matches the description.",
    ],
  },
  codex: {
    label: "Codex",
    pathLabel: "~/.codex/skills/",
    command: (name) =>
      `mkdir -p ~/.codex/skills && unzip ${name}.zip -d ~/.codex/skills/`,
    steps: [
      "Unzip the downloaded archive into ~/.codex/skills/.",
      "Invoke it directly with $<skill-name> or let Codex match the description automatically.",
      "If agents/openai.yaml is included, Codex displays its UI title and starter prompt.",
    ],
  },
  cursor: {
    label: "Cursor",
    pathLabel: ".cursor/skills/",
    command: (name) =>
      `mkdir -p .cursor/skills && unzip ${name}.zip -d .cursor/skills/`,
    steps: [
      "Unzip the archive into your workspace's .cursor/skills/ folder.",
      "Keep the folder name matching the SKILL.md name field.",
      "Reference the skill in Agent chat or let Cursor pick it up from the description.",
    ],
  },
};

const DEFAULT_SUBMIT_AGENTS = ["Claude Code", "OpenAI Codex", "Cursor"];

function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 100);
}

function getFileIcon(path: string) {
  if (path.startsWith("scripts/")) return FileCode2;
  return FileText;
}

function groupFilesByFolder(files: SkillFile[]) {
  const root: SkillFile[] = [];
  const folders: Record<string, SkillFile[]> = {};

  for (const file of files) {
    const slash = file.path.indexOf("/");
    if (slash === -1) {
      root.push(file);
    } else {
      const folder = file.path.slice(0, slash);
      if (!folders[folder]) folders[folder] = [];
      folders[folder].push(file);
    }
  }

  return { root, folders };
}

export function SkillCreatorClient() {
  const { user, loading: authLoading, openAuthDialog } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<Step>("describe");
  const [createMode, setCreateMode] = useState<"ai" | "manual">("ai");
  const [idea, setIdea] = useState("");
  const [questions, setQuestions] = useState<ClarifyingQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  // Manual (no AI) builder state
  const [manualName, setManualName] = useState("");
  const [manualDesc, setManualDesc] = useState("");
  const [manualTriggers, setManualTriggers] = useState("");
  const [manualBody, setManualBody] = useState("");
  const [manualIncludeYaml, setManualIncludeYaml] = useState(true);

  const [skillName, setSkillName] = useState("");
  const [skillSummary, setSkillSummary] = useState("");
  const [files, setFiles] = useState<SkillFile[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string>("SKILL.md");

  const [revisionText, setRevisionText] = useState("");
  const [installAgent, setInstallAgent] = useState<InstallAgent>("claude");
  const [copiedSkillMd, setCopiedSkillMd] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Step 4: Submit to Skills Gallery
  const [submitTitle, setSubmitTitle] = useState("");
  const [submitSummary, setSubmitSummary] = useState("");
  const [submitCategory, setSubmitCategory] = useState<SkillCategory>("Coding");
  const [submitTags, setSubmitTags] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedSlug, setSubmittedSlug] = useState<string | null>(null);

  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => {
    if (files.length === 0) return null;
    return validateSkillBundle(files, skillName);
  }, [files, skillName]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const groupedFiles = useMemo(() => groupFilesByFolder(files), [files]);

  function seedSubmitFields(nextName: string, nextSummary: string, fallbackDesc?: string | null) {
    setSubmitTitle(titleFromSlug(nextName));
    const desc = (nextSummary || fallbackDesc || "").trim().slice(0, 300);
    setSubmitSummary(desc);
    setSubmittedSlug(null);
  }

  async function handleAskQuestions(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = idea.trim();
    if (trimmed.length < 6) {
      setError("Describe your skill in a short sentence or two first.");
      return;
    }

    setError(null);
    setLoadingLabel("Drafting up to 3 clarifying questions…");

    try {
      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "questions", idea: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not prepare clarifying questions.");
        return;
      }

      const nextQuestions = Array.isArray(data.questions) ? data.questions : [];
      setQuestions(nextQuestions);
      setAnswers({});
      setProviderUsed(typeof data.provider === "string" ? data.provider : null);
      setStep("questions");
    } catch {
      setError("Network error while reaching the server. Please try again.");
    } finally {
      setLoadingLabel(null);
    }
  }

  async function handleGenerate(skipAnswers = false) {
    const trimmed = idea.trim();
    if (trimmed.length < 6) {
      setError("Describe your skill first.");
      return;
    }

    setError(null);
    setLoadingLabel("Generating SKILL.md and supporting files…");

    try {
      const formattedAnswers = skipAnswers
        ? []
        : questions.map((q) => ({
            question: q.question,
            answer: (answers[q.id] ?? "").trim(),
          }));

      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate",
          idea: trimmed,
          answers: formattedAnswers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not generate the skill. Please try again.");
        return;
      }

      const skill = data.skill as {
        name: string;
        summary: string;
        files: SkillFile[];
        notes: string[];
      };

      const nextName = normalizeSkillName(skill.name) || "custom-skill";
      setSkillName(nextName);
      setSkillSummary(skill.summary || "");
      setFiles(skill.files);
      setNotes(Array.isArray(skill.notes) ? skill.notes : []);
      setProviderUsed(typeof data.provider === "string" ? data.provider : null);
      setSelectedPath(
        skill.files.some((f) => f.path === "SKILL.md")
          ? "SKILL.md"
          : skill.files[0]?.path ?? "SKILL.md"
      );
      seedSubmitFields(nextName, skill.summary || "", data.validation?.description);
      setStep("result");

      if (data.validation?.valid) {
        showToast("Skill generated and passed validation", "success");
      } else {
        showToast("Skill generated with issues to review", "info");
      }
    } catch {
      setError("Network error while generating your skill. Please try again.");
    } finally {
      setLoadingLabel(null);
    }
  }

  async function handleRevise(e: React.FormEvent) {
    e.preventDefault();
    const reqText = revisionText.trim();
    if (!reqText) {
      setError("Describe the change you want to make.");
      return;
    }

    setError(null);
    setLoadingLabel("Applying requested changes…");

    try {
      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "revise",
          idea: idea.trim() || skillSummary.trim() || skillName,
          files,
          revision: reqText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not revise the skill.");
        return;
      }

      const skill = data.skill as {
        name: string;
        summary: string;
        files: SkillFile[];
        notes: string[];
      };
      const nextName = normalizeSkillName(skill.name) || skillName || "custom-skill";
      setSkillName(nextName);
      if (skill.summary) setSkillSummary(skill.summary);
      setFiles(skill.files);
      setNotes(Array.isArray(skill.notes) ? skill.notes : []);
      setProviderUsed(typeof data.provider === "string" ? data.provider : null);
      setRevisionText("");
      seedSubmitFields(
        nextName,
        skill.summary || skillSummary,
        data.validation?.description
      );

      if (!skill.files.some((f) => f.path === selectedPath)) {
        setSelectedPath(skill.files[0]?.path ?? "SKILL.md");
      }

      if (data.validation?.valid) {
        showToast("Updated skill passed validation", "success");
      } else {
        showToast("Updated skill has issues to review", "info");
      }
    } catch {
      setError("Network error while revising your skill.");
    } finally {
      setLoadingLabel(null);
    }
  }

  function handleEditFileContent(nextContent: string) {
    if (!activeFile) return;
    setFiles((prev) =>
      prev.map((f) =>
        f.path === activeFile.path ? { ...f, content: nextContent } : f
      )
    );
  }

  async function handleCopySkillMd() {
    const skillMd = files.find((f) => f.path === "SKILL.md");
    if (!skillMd) return;
    try {
      await navigator.clipboard.writeText(skillMd.content);
      setCopiedSkillMd(true);
      showToast("Copied SKILL.md to clipboard", "success");
      window.setTimeout(() => setCopiedSkillMd(false), 1800);
    } catch {
      showToast("Could not access clipboard", "error");
    }
  }

  function handleDownloadZip() {
    if (!validation?.valid) {
      showToast("Fix validation errors before downloading ZIP", "error");
      return;
    }
    const folder = validation.name || skillName || "custom-skill";
    triggerSkillZipDownload(folder, files);
    showToast(`Downloaded ${folder}.zip`, "success");
  }

  async function handleCopyInstallCmd() {
    const folder = validation?.name || skillName || "custom-skill";
    const cmd = AGENT_INSTALL_INFO[installAgent].command(folder);
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      showToast("Install command copied", "success");
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      showToast("Could not access clipboard", "error");
    }
  }

  async function handleSubmitToGallery(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      openAuthDialog("/create");
      return;
    }
    if (!validation?.valid) {
      setError("Fix validation errors in Step 3 before submitting.");
      return;
    }

    const skillMd = files.find((f) => f.path === "SKILL.md");
    if (!skillMd) {
      setError("Missing SKILL.md file.");
      return;
    }

    const title = submitTitle.trim();
    const summary = submitSummary.trim();
    if (title.length < 3 || title.length > 100) {
      setError("Title must be between 3 and 100 characters.");
      return;
    }
    if (summary.length < 10 || summary.length > 300) {
      setError("Summary must be between 10 and 300 characters.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const parsedTags = submitTags
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 8);

      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: summary,
          category: submitCategory,
          instructions: skillMd.content,
          tags: parsedTags,
          compatible_tools: DEFAULT_SUBMIT_AGENTS,
          license: "MIT",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          openAuthDialog("/create");
        }
        setError(data?.error || "Could not submit your skill.");
        showToast(data?.error || "Submission failed", "error");
        return;
      }

      setSubmittedSlug(typeof data.skill?.slug === "string" ? data.skill.slug : "pending");
      showToast("Skill submitted for review!", "success");
    } catch {
      setError("Network error while submitting your skill. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleBuildManual(e: React.FormEvent) {
    e.preventDefault();
    const normalizedName = normalizeSkillName(manualName);
    if (!normalizedName) {
      setError("Enter a skill name (letters, numbers, or hyphens).");
      return;
    }

    const cleanDesc = manualDesc
      .replace(/[<>]/g, "")
      .replace(/"/g, "'")
      .replace(/\s+/g, " ")
      .trim();
    if (cleanDesc.length < 15) {
      setError("Write a short description (at least 15 characters) explaining what the skill does.");
      return;
    }

    const triggersList = manualTriggers
      .split(",")
      .map((t) => t.replace(/[<>"]/g, "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 8);

    const fullDescription = (
      triggersList.length > 0
        ? `${cleanDesc.replace(/\.$/, "")}. Use when the user asks things like: ${triggersList
            .map((t) => `'${t}'`)
            .join(", ")}.`
        : cleanDesc
    ).slice(0, 1024);

    const cleanBody = manualBody.trim();
    if (cleanBody.length < 10) {
      setError("Write the step-by-step instructions for your skill.");
      return;
    }

    const heading = titleFromSlug(normalizedName);
    const skillMdContent = [
      "---",
      `name: ${normalizedName}`,
      `description: "${fullDescription}"`,
      "---",
      "",
      cleanBody.startsWith("#") ? cleanBody : `# ${heading}\n\n${cleanBody}`,
      "",
    ].join("\n");

    const builtFiles: SkillFile[] = [{ path: "SKILL.md", content: skillMdContent }];

    if (manualIncludeYaml) {
      const shortDesc = cleanDesc.slice(0, 64).trim();
      const yamlContent = [
        "interface:",
        `  display_name: "${heading}"`,
        `  short_description: "${shortDesc}"`,
        `  default_prompt: "Use $${normalizedName} to help with this task."`,
        "",
      ].join("\n");
      builtFiles.push({ path: "agents/openai.yaml", content: yamlContent });
    }

    const result = validateSkillBundle(builtFiles, normalizedName);
    setError(null);
    setSkillName(normalizedName);
    setSkillSummary(cleanDesc.slice(0, 300));
    setFiles(builtFiles);
    setNotes([]);
    setProviderUsed("manual");
    setSelectedPath("SKILL.md");
    seedSubmitFields(normalizedName, cleanDesc.slice(0, 300), fullDescription);
    setStep("result");

    if (result.valid) {
      showToast("Skill built without AI and passed validation", "success");
    } else {
      showToast("Skill built — check validation notes", "info");
    }
  }

  function handleReset(clearIdea = false) {
    setStep("describe");
    if (clearIdea === true) {
      setIdea("");
      setManualName("");
      setManualDesc("");
      setManualTriggers("");
      setManualBody("");
    }
    setQuestions([]);
    setAnswers({});
    setFiles([]);
    setNotes([]);
    setSkillName("");
    setSkillSummary("");
    setRevisionText("");
    setSubmitTitle("");
    setSubmitSummary("");
    setSubmitTags("");
    setSubmittedSlug(null);
    setError(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const isLoading = Boolean(loadingLabel);
  const currentInstall = AGENT_INSTALL_INFO[installAgent];
  const displayFolderName = validation?.name || skillName || "custom-skill";
  const installCommand = currentInstall.command(displayFolderName);

  const stepOrder: Step[] = ["describe", "questions", "result", "submit"];
  const activeStepIdx = stepOrder.indexOf(step);

  if (authLoading) {
    return (
      <div className="space-y-4 rounded-[14px] border border-border bg-surface/40 p-6">
        <div className="h-5 w-40 animate-pulse rounded-[8px] bg-surface-hover" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded-[8px] bg-surface-hover" />
        <div className="h-10 w-44 animate-pulse rounded-[10px] bg-surface-hover" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-[16px] border border-border bg-surface/40 p-6 sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-border bg-background text-foreground">
          <Wand2 size={20} strokeWidth={1.8} aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-[18px] font-medium tracking-tight text-foreground">
          Sign in to create a skill
        </h2>
        <p className="mt-1.5 max-w-[60ch] text-[14px] leading-relaxed text-muted">
          Create an account or sign in to describe your skill, refine it with
          AI, validate every file, download a ZIP bundle, or submit it to
          Skills Gallery.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => openAuthDialog("/create")}
            className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90"
          >
            <LogIn size={15} aria-hidden="true" />
            <span>Sign in / Create account</span>
          </button>
          <Link
            href="/"
            className="btn-secondary pressable inline-flex h-10 items-center justify-center px-4 text-[14px] font-medium"
          >
            Browse gallery
          </Link>
        </div>
        <p className="mt-5 text-[12px] text-muted">
          Skill structure and validation rules adapted from{" "}
          <a
            href="https://github.com/openai/skills/tree/main/skills/.system/skill-creator"
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-border underline-offset-2 hover:text-foreground"
          >
            OpenAI&apos;s skill-creator
          </a>{" "}
          (Apache-2.0).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-step stepper indicator */}
      <div
        aria-label="Skill creation steps"
        className="flex flex-wrap items-center gap-2 text-[13px]"
      >
        {(
          [
            { id: "describe", num: "1", label: "Describe" },
            { id: "questions", num: "2", label: "Clarify" },
            { id: "result", num: "3", label: "Edit & validate" },
            { id: "submit", num: "4", label: "Submit" },
          ] as const
        ).map((item, idx) => {
          const active = step === item.id;
          const done = activeStepIdx > idx;
          const canJump =
            (item.id === "describe") ||
            (item.id === "questions" && questions.length > 0) ||
            (item.id === "result" && files.length > 0) ||
            (item.id === "submit" && files.length > 0);
          return (
            <div key={item.id} className="flex items-center gap-2">
              {idx > 0 && (
                <span aria-hidden="true" className="h-px w-4 bg-border" />
              )}
              <button
                type="button"
                disabled={!canJump || isLoading}
                onClick={() => {
                  if (canJump) {
                    setError(null);
                    setStep(item.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : done
                      ? "border-border bg-surface text-foreground hover:bg-surface-hover"
                      : canJump
                        ? "border-border bg-background text-muted hover:text-foreground"
                        : "cursor-default border-border bg-background text-muted/75"
                }`}
              >
                {done ? (
                  <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <span className="font-mono text-[11.5px]">{item.num}</span>
                )}
                <span>{item.label}</span>
              </button>
            </div>
          );
        })}

        {providerUsed && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] text-muted">
            <Sparkles size={12} aria-hidden="true" />
            <span>{providerUsed === "manual" ? "Manual (no AI)" : `via ${providerUsed}`}</span>
          </span>
        )}
      </div>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-red-500/30 bg-red-500/8 px-4 py-3 text-[13.5px] text-red-600 dark:text-red-400"
        >
          <XCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">{error}</p>
        </div>
      )}

      {/* ── Step 1: Describe (AI or Manual) ─────────────────────────── */}
      {step === "describe" && (
        <div className="space-y-5">
          {/* Mode switcher */}
          <div
            role="tablist"
            aria-label="Creation method"
            className="inline-flex items-center gap-1 rounded-[12px] border border-border bg-surface p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={createMode === "ai"}
              onClick={() => {
                setCreateMode("ai");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[9px] px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                createMode === "ai"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Use AI</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={createMode === "manual"}
              onClick={() => {
                setCreateMode("manual");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[9px] px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                createMode === "manual"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <FileText size={13} aria-hidden="true" />
              <span>Build manually (no AI)</span>
            </button>
          </div>

          {createMode === "ai" ? (
            <form onSubmit={handleAskQuestions} className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="skill-idea"
                  className="block text-[14px] font-medium text-foreground"
                >
                  What should this skill do?
                </label>
                <textarea
                  id="skill-idea"
                  value={idea}
                  onChange={(e) => {
                    setIdea(e.target.value);
                    if (error) setError(null);
                  }}
                  maxLength={2000}
                  rows={5}
                  disabled={isLoading}
                  placeholder="Example: A skill that reads a React component and generates thorough Playwright tests covering happy path, empty states, and keyboard accessibility."
                  className="w-full resize-y rounded-[14px] border border-border bg-surface/60 px-4 py-3 text-[14.5px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none disabled:opacity-60"
                />
                <div className="flex items-center justify-between text-[12px] text-muted">
                  <span>Describe the workflow, inputs, and expected output.</span>
                  <span className="font-mono">{idea.length}/2000</span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] font-medium text-muted">
                  Try an example
                </p>
                <div className="flex flex-wrap gap-2">
                  {STARTER_IDEAS.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      disabled={isLoading}
                      onClick={() => {
                        setIdea(starter.text);
                        setError(null);
                      }}
                      className="pressable rounded-full border border-border bg-surface px-3 py-1.5 text-[12.5px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                    >
                      {starter.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isLoading || idea.trim().length < 6}
                  className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLoading ? (
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight size={15} aria-hidden="true" />
                  )}
                  <span>{isLoading ? loadingLabel : "Continue"}</span>
                </button>

                <button
                  type="button"
                  disabled={isLoading || idea.trim().length < 6}
                  onClick={() => handleGenerate(true)}
                  className="btn-secondary pressable inline-flex h-10 items-center justify-center gap-2 px-4 text-[14px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wand2 size={14} aria-hidden="true" />
                  <span>Skip questions &amp; generate</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleBuildManual} className="space-y-4">
              <p className="text-[13px] text-muted">
                Uses <strong className="font-medium text-foreground">0 AI credits</strong> — instant, private, and formatted automatically to pass validation.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-name"
                  className="block text-[14px] font-medium text-foreground"
                >
                  Skill name
                </label>
                <input
                  id="manual-name"
                  type="text"
                  required
                  maxLength={64}
                  value={manualName}
                  onChange={(e) => {
                    setManualName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g., meeting-notes-recap"
                  className="h-10 w-full rounded-[10px] border border-border bg-surface/60 px-3.5 font-mono text-[13.5px] text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                />
                {manualName.trim() && (
                  <p className="text-[12px] text-muted">
                    Folder name:{" "}
                    <code className="font-mono text-foreground">
                      {normalizeSkillName(manualName) || "invalid-name"}/
                    </code>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-desc"
                  className="block text-[14px] font-medium text-foreground"
                >
                  What does this skill do?
                </label>
                <textarea
                  id="manual-desc"
                  required
                  maxLength={800}
                  rows={2}
                  value={manualDesc}
                  onChange={(e) => {
                    setManualDesc(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Short description of what it does and when an AI agent should use it."
                  className="w-full resize-y rounded-[10px] border border-border bg-surface/60 px-3.5 py-2.5 text-[14px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                />
                <div className="text-right font-mono text-[11.5px] text-muted">
                  {manualDesc.length}/800
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-triggers"
                  className="block text-[14px] font-medium text-foreground"
                >
                  Which phrases should trigger the skill?{" "}
                  <span className="font-normal text-muted">(optional, comma-separated)</span>
                </label>
                <input
                  id="manual-triggers"
                  type="text"
                  maxLength={300}
                  value={manualTriggers}
                  onChange={(e) => setManualTriggers(e.target.value)}
                  placeholder='e.g., Summarize meeting, Turn transcript into summary'
                  className="h-10 w-full rounded-[10px] border border-border bg-surface/60 px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-body"
                  className="block text-[14px] font-medium text-foreground"
                >
                  Step-by-step instructions
                </label>
                <textarea
                  id="manual-body"
                  required
                  rows={7}
                  value={manualBody}
                  onChange={(e) => {
                    setManualBody(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder={"1. Read the input carefully.\n2. Write a short summary at the top.\n3. List key decisions and next steps in plain bullet points."}
                  className="w-full resize-y rounded-[12px] border border-border bg-surface/60 px-3.5 py-3 font-mono text-[13px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-[13px] text-muted">
                <input
                  type="checkbox"
                  checked={manualIncludeYaml}
                  onChange={(e) => setManualIncludeYaml(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-foreground"
                />
                <span>
                  Also include{" "}
                  <code className="font-mono text-[12px] text-foreground">
                    agents/openai.yaml
                  </code>{" "}
                  metadata
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90"
                >
                  <ArrowRight size={15} aria-hidden="true" />
                  <span>Build &amp; preview skill</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ── Step 2: Clarifying Questions ─────────────────────────────── */}
      {step === "questions" && (
        <div className="space-y-5">
          <div className="rounded-[12px] border border-border bg-surface/50 px-4 py-3 text-[13.5px]">
            <p className="text-[12px] font-medium text-muted">Your skill idea</p>
            <p className="mt-1 leading-relaxed text-foreground">{idea}</p>
          </div>

          <div className="space-y-4">
            {questions.map((q, idx) => (
              <div key={q.id} className="space-y-1.5">
                <label
                  htmlFor={`q-${q.id}`}
                  className="block text-[14px] font-medium text-foreground"
                >
                  <span className="mr-2 font-mono text-[12px] text-muted">
                    {idx + 1}.
                  </span>
                  {q.question}
                </label>
                <input
                  id={`q-${q.id}`}
                  type="text"
                  maxLength={500}
                  disabled={isLoading}
                  value={answers[q.id] ?? ""}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                  }
                  placeholder={q.placeholder || "Optional answer…"}
                  className="h-10 w-full rounded-[10px] border border-border bg-surface/60 px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none disabled:opacity-60"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => handleGenerate(false)}
              className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isLoading ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles size={15} aria-hidden="true" />
              )}
              <span>{isLoading ? loadingLabel : "Generate skill"}</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => handleGenerate(true)}
              className="btn-secondary pressable inline-flex h-10 items-center justify-center px-4 text-[14px] font-medium disabled:opacity-50"
            >
              Skip &amp; generate
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => setStep("describe")}
              className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] text-muted hover:text-foreground disabled:opacity-50"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Edit idea</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3: Edit & Validate ──────────────────────────────────── */}
      {step === "result" && (
        <div className="space-y-6">
          <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-[18px] font-semibold tracking-tight text-foreground">
                  {displayFolderName}/
                </h2>
                {validation?.valid ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Valid
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-500/12 px-2.5 py-0.5 text-[12px] font-medium text-red-700 dark:text-red-400">
                    <XCircle size={12} aria-hidden="true" />
                    {validation?.errors.length ?? 0} issue
                    {validation?.errors.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              {skillSummary && (
                <p className="max-w-[66ch] text-[14px] leading-relaxed text-muted">
                  {skillSummary}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 sm:w-[196px] sm:flex-col sm:items-stretch">
              <button
                type="button"
                onClick={handleCopySkillMd}
                className="btn-secondary pressable inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-[13.5px] font-medium sm:w-full sm:flex-none"
              >
                {copiedSkillMd ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                <span>{copiedSkillMd ? "Copied" : "Copy SKILL.md"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep("submit");
                }}
                className="pressable inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 sm:w-full sm:flex-none"
              >
                <span>Continue to Submit</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {validation?.hasScripts && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-[13.5px] text-amber-800 dark:text-amber-300">
              <ShieldAlert
                size={16}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                This skill includes files under{" "}
                <code className="font-mono text-[12.5px]">scripts/</code>.
                Generated scripts are never executed here — always review every
                line before running them on your machine.
              </p>
            </div>
          )}

          {/* File tree + Editable preview */}
          <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
            <aside className="rounded-[14px] border border-border bg-surface/40 p-3">
              <div className="mb-2 flex items-center gap-1.5 px-2 text-[12px] font-medium text-muted">
                <FolderOpen size={13} aria-hidden="true" />
                <span className="truncate font-mono">{displayFolderName}</span>
              </div>

              <div className="space-y-0.5">
                {groupedFiles.root.map((file) => {
                  const Icon = getFileIcon(file.path);
                  const active = activeFile?.path === file.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors ${
                        active
                          ? "bg-background font-medium text-foreground shadow-xs"
                          : "text-muted hover:bg-surface hover:text-foreground"
                      }`}
                    >
                      <Icon size={13} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{file.path}</span>
                    </button>
                  );
                })}

                {Object.entries(groupedFiles.folders).map(([folder, items]) => (
                  <div key={folder} className="pt-2">
                    <p className="px-2 pb-1 font-mono text-[11.5px] text-muted">
                      {folder}/
                    </p>
                    <div className="space-y-0.5 pl-2">
                      {items.map((file) => {
                        const Icon = getFileIcon(file.path);
                        const active = activeFile?.path === file.path;
                        const shortName = file.path.slice(folder.length + 1);
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => setSelectedPath(file.path)}
                            className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors ${
                              active
                                ? "bg-background font-medium text-foreground shadow-xs"
                                : "text-muted hover:bg-surface hover:text-foreground"
                            }`}
                          >
                            <Icon
                              size={13}
                              className="shrink-0"
                              aria-hidden="true"
                            />
                            <span className="truncate">{shortName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </aside>

            <div className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-border bg-background">
              <div className="flex items-center justify-between border-b border-border bg-surface/50 px-4 py-2.5 text-[12.5px]">
                <span className="truncate font-mono font-medium text-foreground">
                  {activeFile?.path || "SKILL.md"}
                </span>
                <span className="shrink-0 font-mono text-[11.5px] text-muted">
                  {(activeFile?.content.split("\n").length ?? 0)} lines · editable
                </span>
              </div>
              <textarea
                aria-label={`Edit ${activeFile?.path ?? "file"}`}
                value={activeFile?.content ?? ""}
                onChange={(e) => handleEditFileContent(e.target.value)}
                spellCheck={false}
                className="min-h-[360px] w-full flex-1 resize-y bg-background p-4 font-mono text-[13px] leading-[1.6] text-foreground focus:outline-none"
              />
            </div>
          </div>

          {validation && (
            <div className="space-y-2 rounded-[14px] border border-border bg-surface/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] font-medium text-foreground">
                  Validation checklist
                </p>
                <span className="font-mono text-[12px] text-muted">
                  Body: {validation.bodyLineCount} / 500 lines
                </span>
              </div>

              {validation.issues.length === 0 ? (
                <p className="flex items-center gap-2 text-[13px] text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Passed all naming, frontmatter, path, placeholder, and line-count checks.
                </p>
              ) : (
                <ul className="space-y-1.5 text-[13px]">
                  {validation.issues.map((issue, idx) => (
                    <li
                      key={`${issue.code}-${idx}`}
                      className={`flex items-start gap-2 ${
                        issue.level === "error"
                          ? "text-red-600 dark:text-red-400"
                          : "text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {issue.level === "error" ? (
                        <XCircle
                          size={14}
                          className="mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          size={14}
                          className="mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {issue.file && (
                          <code className="mr-1.5 font-mono text-[12px] underline decoration-border underline-offset-2">
                            {issue.file}
                          </code>
                        )}
                        {issue.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {notes.length > 0 && (
            <div className="space-y-1.5 text-[13px] text-muted">
              <p className="font-medium text-foreground">Notes</p>
              <ul className="list-disc space-y-1 pl-5">
                {notes.map((n, idx) => (
                  <li key={idx}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          <form
            onSubmit={handleRevise}
            className="space-y-2.5 rounded-[14px] border border-border bg-surface/40 p-4"
          >
            <label
              htmlFor="revision-input"
              className="block text-[13.5px] font-medium text-foreground"
            >
              Request changes
            </label>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                id="revision-input"
                type="text"
                maxLength={1200}
                disabled={isLoading}
                value={revisionText}
                onChange={(e) => setRevisionText(e.target.value)}
                placeholder="e.g., Add a reference table for HTTP status codes, or make instructions shorter"
                className="h-10 flex-1 rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isLoading || !revisionText.trim()}
                className="btn-secondary pressable inline-flex h-10 shrink-0 items-center justify-center gap-1.5 px-4 text-[13.5px] font-medium disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw size={14} aria-hidden="true" />
                )}
                <span>{isLoading ? "Updating…" : "Apply changes"}</span>
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => handleReset(false)}
              className="pressable inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Start a new skill</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep("submit");
              }}
              className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90"
            >
              <span>Next: Submit, copy or download</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 4: Submit / Copy / Download + Agent Install Steps ──── */}
      {step === "submit" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="font-mono text-[18px] font-semibold tracking-tight text-foreground">
                {displayFolderName}/
              </h2>
              <p className="mt-0.5 text-[13.5px] text-muted">
                Submit your skill for review on Skills Gallery, or copy / download it for local use.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep("result")}
              className="btn-secondary pressable inline-flex h-9 items-center gap-1.5 px-3 text-[13px] font-medium"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Back to edit</span>
            </button>
          </div>

          {!validation?.valid && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-red-500/30 bg-red-500/8 px-4 py-3 text-[13.5px] text-red-600 dark:text-red-400">
              <XCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                This skill still has {validation?.errors.length ?? 1} validation issue
                {validation?.errors.length === 1 ? "" : "s"}. Go back to Step 3 to fix it before downloading ZIP or submitting.
              </p>
            </div>
          )}

          {validation?.hasScripts && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-[13.5px] text-amber-800 dark:text-amber-300">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                Includes <code className="font-mono text-[12.5px]">scripts/</code> — always review every line before running generated scripts locally.
              </p>
            </div>
          )}

          {/* Option A: Copy or Download */}
          <div className="rounded-[14px] border border-border bg-surface/40 p-5">
            <h3 className="text-[15px] font-medium text-foreground">
              Use it right away
            </h3>
            <p className="mt-1 text-[13.5px] text-muted">
              No sign-in required. Copy <code className="font-mono text-[12.5px]">SKILL.md</code> or download the full ZIP bundle.
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleCopySkillMd}
                className="btn-secondary pressable inline-flex h-10 items-center gap-1.5 px-4 text-[13.5px] font-medium"
              >
                {copiedSkillMd ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                <span>{copiedSkillMd ? "Copied SKILL.md" : "Copy SKILL.md"}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={!validation?.valid}
                className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={14} aria-hidden="true" />
                <span>Download ZIP</span>
              </button>
            </div>
          </div>

          {/* Agent install instructions */}
          <div className="space-y-3 rounded-[14px] border border-border bg-background p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-medium text-foreground">
                Install instructions
              </h3>
              <div className="flex items-center gap-1 rounded-[10px] bg-surface p-1">
                {(["claude", "codex", "cursor"] as InstallAgent[]).map((agent) => (
                  <button
                    key={agent}
                    type="button"
                    onClick={() => setInstallAgent(agent)}
                    className={`rounded-[7px] px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                      installAgent === agent
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    {AGENT_INSTALL_INFO[agent].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-surface/60 px-3.5 py-2.5">
              <code className="overflow-x-auto whitespace-nowrap font-mono text-[12.5px] text-foreground">
                {installCommand}
              </code>
              <button
                type="button"
                onClick={handleCopyInstallCmd}
                aria-label="Copy install command"
                className="pressable inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-border bg-background px-2.5 text-[12px] font-medium text-foreground hover:bg-surface-hover"
              >
                {copiedCmd ? (
                  <Check size={12} aria-hidden="true" />
                ) : (
                  <Copy size={12} aria-hidden="true" />
                )}
                <span>{copiedCmd ? "Copied" : "Copy"}</span>
              </button>
            </div>

            <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-muted">
              {currentInstall.steps.map((s, idx) => (
                <li key={idx}>{s.replace("<skill-name>", displayFolderName)}</li>
              ))}
            </ol>
          </div>

          {/* Option B: Submit to Skills Gallery (requires login) */}
          <div className="rounded-[14px] border border-border bg-surface/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-medium text-foreground">
                  Submit to Skills Gallery
                </h3>
                <p className="mt-0.5 text-[13.5px] text-muted">
                  Share this skill with the community. Submissions are reviewed before going live.
                </p>
              </div>
              {!user && (
                <button
                  type="button"
                  onClick={() => openAuthDialog("/create")}
                  className="pressable inline-flex h-10 items-center gap-2 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90"
                >
                  <LogIn size={14} aria-hidden="true" />
                  <span>Sign in to submit</span>
                </button>
              )}
            </div>

            {submittedSlug ? (
              <div className="mt-4 flex flex-col gap-3 rounded-[12px] border border-emerald-500/30 bg-emerald-500/10 p-4 text-[13.5px] text-emerald-800 dark:text-emerald-300 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Submitted for review</p>
                    <p className="mt-0.5 opacity-90">
                      Your skill is queued as pending and will appear in Skills Gallery once approved.
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReset(true)}
                    className="pressable inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-foreground px-3.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90"
                  >
                    <Wand2 size={14} aria-hidden="true" />
                    <span>Create New Skill</span>
                  </button>
                  <Link
                    href="/"
                    className="btn-secondary inline-flex h-9 shrink-0 items-center justify-center px-3 text-[13px] font-medium text-foreground"
                  >
                    Browse gallery
                  </Link>
                </div>
              </div>
            ) : user ? (
              <form onSubmit={handleSubmitToGallery} className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="submit-title"
                      className="block text-[13px] font-medium text-foreground"
                    >
                      Title
                    </label>
                    <input
                      id="submit-title"
                      type="text"
                      required
                      minLength={3}
                      maxLength={100}
                      value={submitTitle}
                      onChange={(e) => setSubmitTitle(e.target.value)}
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="submit-category"
                      className="block text-[13px] font-medium text-foreground"
                    >
                      Category
                    </label>
                    <select
                      id="submit-category"
                      value={submitCategory}
                      onChange={(e) =>
                        setSubmitCategory(e.target.value as SkillCategory)
                      }
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3 text-[14px] text-foreground focus:border-primary focus:outline-none"
                    >
                      {SKILL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="submit-summary"
                    className="block text-[13px] font-medium text-foreground"
                  >
                    Summary
                  </label>
                  <textarea
                    id="submit-summary"
                    required
                    minLength={10}
                    maxLength={300}
                    rows={2}
                    value={submitSummary}
                    onChange={(e) => setSubmitSummary(e.target.value)}
                    className="w-full resize-y rounded-[10px] border border-border bg-background px-3.5 py-2.5 text-[14px] text-foreground focus:border-primary focus:outline-none"
                  />
                  <div className="text-right font-mono text-[11.5px] text-muted">
                    {submitSummary.length}/300
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="submit-tags"
                    className="block text-[13px] font-medium text-foreground"
                  >
                    Tags <span className="font-normal text-muted">(optional, comma-separated)</span>
                  </label>
                  <input
                    id="submit-tags"
                    type="text"
                    value={submitTags}
                    onChange={(e) => setSubmitTags(e.target.value)}
                    placeholder="e.g., meetings, summary, productivity"
                    className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-[12.5px] text-muted">
                    Submits <code className="font-mono text-[12px]">SKILL.md</code> under your account for admin review.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !validation?.valid}
                    className="pressable inline-flex h-10 items-center gap-2 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Send size={14} aria-hidden="true" />
                    )}
                    <span>{submitting ? "Submitting…" : "Submit for review"}</span>
                  </button>
                </div>
              </form>
            ) : (
              <p className="mt-3 text-[13px] text-muted">
                Sign in to submit this skill to the public gallery queue. Your draft stays right here in this tab.
              </p>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border pt-4 text-[12.5px] text-muted">
            <button
              type="button"
              onClick={() => handleReset(false)}
              className="pressable inline-flex items-center gap-1.5 text-muted hover:text-foreground"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Start a new skill</span>
            </button>
            <span>Skills are never published without your submission and review.</span>
          </div>
        </div>
      )}

      {/* Attribution notice */}
      <p className="pt-2 text-[12px] text-muted">
        Skill structure and validation rules adapted from{" "}
        <a
          href="https://github.com/openai/skills/tree/main/skills/.system/skill-creator"
          target="_blank"
          rel="noreferrer noopener"
          className="underline decoration-border underline-offset-2 hover:text-foreground"
        >
          OpenAI&apos;s skill-creator
        </a>{" "}
        (Apache-2.0).
      </p>
    </div>
  );
}
