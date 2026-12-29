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
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wand2,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useToast } from "@/components/ToastProvider";
import {
  normalizeSkillName,
  validateSkillBundle,
  type SkillFile,
} from "@/lib/skill-validator";
import { triggerSkillZipDownload } from "@/lib/zip-builder";

type Step = "describe" | "questions" | "result";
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
    note: string;
  }
> = {
  claude: {
    label: "Claude Code",
    pathLabel: "~/.claude/skills/",
    command: (name) =>
      `mkdir -p ~/.claude/skills && unzip ${name}.zip -d ~/.claude/skills/`,
    note: "Restart or start a new Claude Code session. You can also unzip into .claude/skills/ inside a single repo.",
  },
  codex: {
    label: "Codex",
    pathLabel: "~/.codex/skills/",
    command: (name) =>
      `mkdir -p ~/.codex/skills && unzip ${name}.zip -d ~/.codex/skills/`,
    note: "Invoke it directly with $" + "<skill-name>" + " or let Codex match the description automatically.",
  },
  cursor: {
    label: "Cursor",
    pathLabel: ".cursor/skills/",
    command: (name) =>
      `mkdir -p .cursor/skills && unzip ${name}.zip -d .cursor/skills/`,
    note: "Keep skills inside the project's .cursor/skills/ folder so Cursor loads them for that workspace.",
  },
};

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
  const { showToast } = useToast();

  const [step, setStep] = useState<Step>("describe");
  const [idea, setIdea] = useState("");
  const [questions, setQuestions] = useState<ClarifyingQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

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
          idea: idea.trim(),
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

  function handleReset() {
    setStep("describe");
    setQuestions([]);
    setAnswers({});
    setFiles([]);
    setNotes([]);
    setSkillName("");
    setSkillSummary("");
    setRevisionText("");
    setError(null);
  }

  const isLoading = Boolean(loadingLabel);
  const currentInstall = AGENT_INSTALL_INFO[installAgent];
  const displayFolderName = validation?.name || skillName || "custom-skill";
  const installCommand = currentInstall.command(displayFolderName);

  return (
    <div className="space-y-6">
      {/* Stepper indicator */}
      <div
        aria-label="Skill creation steps"
        className="flex flex-wrap items-center gap-2 text-[13px]"
      >
        {(
          [
            { id: "describe", num: "1", label: "Describe" },
            { id: "questions", num: "2", label: "Clarify" },
            { id: "result", num: "3", label: "Edit & download" },
          ] as const
        ).map((item, idx) => {
          const active = step === item.id;
          const done =
            (item.id === "describe" && step !== "describe") ||
            (item.id === "questions" && step === "result");
          return (
            <div key={item.id} className="flex items-center gap-2">
              {idx > 0 && (
                <span aria-hidden="true" className="h-px w-4 bg-border" />
              )}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : done
                      ? "border-border bg-surface text-foreground"
                      : "border-border bg-background text-muted"
                }`}
              >
                {done ? (
                  <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                ) : (
                  <span className="font-mono text-[11.5px]">{item.num}</span>
                )}
                <span>{item.label}</span>
              </span>
            </div>
          );
        })}

        {providerUsed && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] text-muted">
            <Sparkles size={12} aria-hidden="true" />
            <span>via {providerUsed}</span>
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

      {/* ── Step 1: Describe ─────────────────────────────────────────── */}
      {step === "describe" && (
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

          {/* Starter idea pills */}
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

      {/* ── Step 3: Result, File Tree, Preview & Export ──────────────── */}
      {step === "result" && (
        <div className="space-y-6">
          {/* Header summary & primary actions */}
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySkillMd}
                className="btn-secondary pressable inline-flex h-10 items-center gap-1.5 px-3.5 text-[13.5px] font-medium"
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
                onClick={handleDownloadZip}
                disabled={!validation?.valid}
                className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={14} aria-hidden="true" />
                <span>Download ZIP</span>
              </button>
            </div>
          </div>

          {/* Script review warning */}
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
            {/* File tree */}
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

            {/* Editable preview (plain text textarea — safe from HTML injection) */}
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

          {/* Validation status */}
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

          {/* Optional generator notes */}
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

          {/* Request changes */}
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

          {/* Install instructions */}
          <div className="space-y-3 rounded-[14px] border border-border bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13.5px] font-medium text-foreground">
                How to install
              </p>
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
            <p className="text-[12.5px] text-muted">
              {currentInstall.note.replace("<skill-name>", displayFolderName)}
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-border pt-4 text-[12.5px] text-muted">
            <button
              type="button"
              onClick={handleReset}
              className="pressable inline-flex items-center gap-1.5 text-muted hover:text-foreground"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Start a new skill</span>
            </button>
            <span>Skills are not published to the gallery automatically.</span>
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
