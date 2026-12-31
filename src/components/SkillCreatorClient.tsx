"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { SupportingFilesManager } from "@/components/SupportingFilesManager";
import { useToast } from "@/components/ToastProvider";
import { SUPPORTED_AGENTS } from "@/lib/agents";
import {
  MAX_BUNDLE_FILES,
  MAX_TOTAL_IMPORT_BYTES,
  SAMPLE_SKILL_PRESET,
  base64ToUint8,
  buildOpenAiYaml,
  buildSkillMarkdown,
  clearCreateDraft,
  computeCombinedDescription,
  extractSupportingFilesForValidation,
  formatBytes,
  loadCreateDraft,
  parseImportedSkillMd,
  saveCreateDraft,
  titleFromSlug,
  type CreateDraftState,
  type CreateMode,
  type SupportingFileItem,
} from "@/lib/skill-draft";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_SKILL_NAME_LENGTH,
  normalizeSkillName,
  validateSkillBundle,
  validateSkillName,
  type SkillFile,
} from "@/lib/skill-validator";
import { triggerSkillZipDownload, type ZipEntryInput } from "@/lib/zip-builder";
import { readSkillZipBytes } from "@/lib/zip-reader";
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
    label: "Release notes writer",
    text: "Turn merged pull requests or a changelog list into crisp, user-facing release notes grouped by Added, Changed, and Fixed.",
  },
  {
    label: "Commit message writer",
    text: "Write clear Conventional Commits messages by reviewing staged git diff summaries and keeping the subject under 72 characters.",
  },
  {
    label: "CSV cleaner script",
    text: "Clean messy CSV exports by normalizing column headers, trimming whitespace, deduplicating rows, and flagging empty required fields with a Python script.",
  },
];

const LICENSE_SUGGESTIONS = ["MIT", "Apache-2.0", "ISC", "CC-BY-4.0", "BSD-3-Clause"];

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

function getFileIcon(path: string, isBinary = false) {
  if (path.startsWith("scripts/")) return FileCode2;
  if (isBinary) return ImageIcon;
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

function FieldLabel({
  htmlFor,
  label,
  requirement,
  helper,
}: {
  htmlFor: string;
  label: string;
  requirement: "Required" | "Optional";
  helper?: string;
}) {
  return (
    <div className="space-y-0.5">
      <label
        htmlFor={htmlFor}
        className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-foreground"
      >
        <span>{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
            requirement === "Required"
              ? "bg-foreground/10 text-foreground"
              : "bg-surface text-muted"
          }`}
        >
          {requirement}
        </span>
      </label>
      {helper && <p className="text-[12.5px] text-muted">{helper}</p>}
    </div>
  );
}

export function SkillCreatorClient() {
  const router = useRouter();
  const { user, profile, loading: authLoading, openAuthDialog } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<Step>("describe");
  const [createMode, setCreateMode] = useState<CreateMode>("ai");
  const [idea, setIdea] = useState("");
  const [enhancingIdea, setEnhancingIdea] = useState(false);
  const [ideaUndo, setIdeaUndo] = useState<string | null>(null);
  const [ideaFlashing, setIdeaFlashing] = useState(false);
  const [questions, setQuestions] = useState<ClarifyingQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  // Manual (no AI) builder state
  const [manualName, setManualName] = useState("");
  const [manualDesc, setManualDesc] = useState("");
  const [manualTriggers, setManualTriggers] = useState("");
  const [manualBody, setManualBody] = useState("");
  const [manualExpectedOutput, setManualExpectedOutput] = useState("");
  const [manualIncludeYaml, setManualIncludeYaml] = useState(false);
  const [supportingFiles, setSupportingFiles] = useState<SupportingFileItem[]>([]);
  const [livePreviewPath, setLivePreviewPath] = useState<string>("SKILL.md");

  // In-app confirmation modal state (no browser confirm() popup)
  const [confirmAction, setConfirmAction] = useState<
    "example" | "discard" | "startNew" | null
  >(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<CreateDraftState | null>(null);
  const [showReuploadNote, setShowReuploadNote] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Generated / active bundle state (Step 3+)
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
  const [submitAuthor, setSubmitAuthor] = useState("");
  const [submitTitle, setSubmitTitle] = useState("");
  const [submitSummary, setSubmitSummary] = useState("");
  const [submitCategory, setSubmitCategory] = useState<SkillCategory>("Coding");
  const [submitTags, setSubmitTags] = useState("");
  const [submitAgents, setSubmitAgents] = useState<string[]>([]); // empty by default
  const [submitLicense, setSubmitLicense] = useState("MIT");
  const [submitSourceUrl, setSubmitSourceUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedSlug, setSubmittedSlug] = useState<string | null>(null);

  const [loadingLabel, setLoadingLabel] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Detect saved draft on mount and offer Continue draft / Start new
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = loadCreateDraft();
      if (saved) {
        const hasMeaningful = Boolean(
          saved.idea?.trim() ||
            saved.manualName?.trim() ||
            saved.manualDesc?.trim() ||
            saved.manualBody?.trim() ||
            saved.supportingFiles?.length
        );
        if (hasMeaningful) {
          setPendingDraft(saved);
          setDraftSavedAt(saved.savedAt ?? null);
        }
      }
      setDraftHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Close confirmation modal on Escape
  useEffect(() => {
    if (!confirmAction) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setConfirmAction(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction]);

  function applyDraftToForm(saved: CreateDraftState) {
    if (saved.createMode === "ai" || saved.createMode === "manual") {
      setCreateMode(saved.createMode);
    }
    setIdea(saved.idea ?? "");
    setManualName(saved.manualName ?? "");
    setManualDesc(saved.manualDesc ?? "");
    setManualTriggers(saved.manualTriggers ?? "");
    setManualBody(saved.manualBody ?? "");
    setManualExpectedOutput(saved.manualExpectedOutput ?? "");
    setManualIncludeYaml(Boolean(saved.manualIncludeYaml));
    setSupportingFiles(
      Array.isArray(saved.supportingFiles) ? saved.supportingFiles : []
    );
    setShowReuploadNote(Boolean(saved.hadUploadedFiles));
    setSubmitAuthor(saved.submitAuthor ?? "");
    setSubmitTitle(saved.submitTitle ?? "");
    setSubmitSummary(saved.submitSummary ?? "");
    if (
      saved.submitCategory &&
      SKILL_CATEGORIES.includes(saved.submitCategory as SkillCategory)
    ) {
      setSubmitCategory(saved.submitCategory as SkillCategory);
    }
    setSubmitTags(saved.submitTags ?? "");
    setSubmitAgents(Array.isArray(saved.submitAgents) ? saved.submitAgents : []);
    setSubmitLicense(saved.submitLicense ?? "MIT");
    setSubmitSourceUrl(saved.submitSourceUrl ?? "");
    setDraftSavedAt(saved.savedAt ?? null);
    setPendingDraft(null);
    showToast("Draft restored", "info");
  }

  const inferredAuthor =
    profile?.name?.trim() ||
    (user?.user_metadata?.full_name as string | undefined)?.trim() ||
    (user?.user_metadata?.name as string | undefined)?.trim() ||
    "";

  const hasDraftContent = Boolean(
    idea.trim() ||
      manualName.trim() ||
      manualDesc.trim() ||
      manualTriggers.trim() ||
      manualBody.trim() ||
      manualExpectedOutput.trim() ||
      supportingFiles.length > 0
  );

  // Debounced autosave to localStorage (paused while user decides to Continue/Start new)
  useEffect(() => {
    if (!draftHydrated || pendingDraft) return;
    const timer = window.setTimeout(() => {
      if (!hasDraftContent) return;
      const savedAt = Date.now();
      const ok = saveCreateDraft({
        version: 1,
        savedAt,
        createMode,
        idea,
        manualName,
        manualDesc,
        manualTriggers,
        manualBody,
        manualExpectedOutput,
        manualIncludeYaml,
        supportingFiles,
        hadUploadedFiles:
          showReuploadNote ||
          supportingFiles.some((f) => f.source === "uploaded" || f.kind === "binary"),
        submitAuthor,
        submitTitle,
        submitSummary,
        submitCategory,
        submitTags,
        submitAgents,
        submitLicense,
        submitSourceUrl,
      });
      if (ok) setDraftSavedAt(savedAt);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    draftHydrated,
    pendingDraft,
    hasDraftContent,
    showReuploadNote,
    createMode,
    idea,
    manualName,
    manualDesc,
    manualTriggers,
    manualBody,
    manualExpectedOutput,
    manualIncludeYaml,
    supportingFiles,
    submitAuthor,
    submitTitle,
    submitSummary,
    submitCategory,
    submitTags,
    submitAgents,
    submitLicense,
    submitSourceUrl,
  ]);

  function handleSaveAndExit() {
    if (hasDraftContent) {
      const savedAt = Date.now();
      const hadUploads =
        showReuploadNote ||
        supportingFiles.some((f) => f.source === "uploaded" || f.kind === "binary");
      saveCreateDraft({
        version: 1,
        savedAt,
        createMode,
        idea,
        manualName,
        manualDesc,
        manualTriggers,
        manualBody,
        manualExpectedOutput,
        manualIncludeYaml,
        supportingFiles,
        hadUploadedFiles: hadUploads,
        submitAuthor,
        submitTitle,
        submitSummary,
        submitCategory,
        submitTags,
        submitAgents,
        submitLicense,
        submitSourceUrl,
      });
      setDraftSavedAt(savedAt);
      showToast(
        hadUploads
          ? "Draft saved (uploaded files need re-adding on return)"
          : "Draft saved",
        "success"
      );
    }
    router.push("/");
  }

  // Live validation for manual name while typing
  const manualNameError = useMemo(() => {
    if (!manualName) return null;
    if (manualName.trim().length === 0) return "Name cannot be blank.";
    return validateSkillName(manualName);
  }, [manualName]);

  // Combined description + trigger phrases character counter
  const descriptionStats = useMemo(
    () => computeCombinedDescription(manualDesc, manualTriggers),
    [manualDesc, manualTriggers]
  );

  // Live generated SKILL.md preview for Step 1 manual mode
  const liveSkillMd = useMemo(
    () =>
      buildSkillMarkdown({
        name: manualName,
        description: manualDesc,
        triggers: manualTriggers,
        instructions: manualBody,
        expectedOutput: manualExpectedOutput,
      }),
    [manualName, manualDesc, manualTriggers, manualBody, manualExpectedOutput]
  );

  const livePreviewValidation = useMemo(() => {
    const previewBundle = extractSupportingFilesForValidation(
      supportingFiles,
      manualIncludeYaml,
      manualName,
      manualDesc,
      liveSkillMd
    );
    return validateSkillBundle(
      previewBundle,
      manualName.trim() ? manualName.trim() : undefined
    );
  }, [supportingFiles, manualIncludeYaml, manualName, manualDesc, liveSkillMd]);

  const livePreviewContent = useMemo(() => {
    if (livePreviewPath === "SKILL.md") return { text: liveSkillMd, isBinary: false };
    if (livePreviewPath === "agents/openai.yaml" && manualIncludeYaml) {
      return { text: buildOpenAiYaml(manualName, manualDesc), isBinary: false };
    }
    const sup = supportingFiles.find((f) => f.path === livePreviewPath);
    if (sup) {
      if (sup.kind === "binary") {
        return {
          text: `Binary asset: ${sup.path}\nType: ${sup.mimeType}\nSize: ${formatBytes(sup.size)}\n\n(Binary contents are preserved for ZIP download and stored privately on submission.)`,
          isBinary: true,
        };
      }
      return { text: sup.content ?? "", isBinary: false };
    }
    return { text: liveSkillMd, isBinary: false };
  }, [livePreviewPath, liveSkillMd, manualIncludeYaml, manualName, manualDesc, supportingFiles]);

  const validation = useMemo(() => {
    if (files.length === 0) return null;
    return validateSkillBundle(files, skillName);
  }, [files, skillName]);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0] ?? null,
    [files, selectedPath]
  );

  const activeBinaryMeta = useMemo(() => {
    if (!activeFile) return null;
    return supportingFiles.find(
      (f) => f.path === activeFile.path && f.kind === "binary"
    ) ?? null;
  }, [activeFile, supportingFiles]);

  const groupedFiles = useMemo(() => groupFilesByFolder(files), [files]);

  function seedSubmitFields(
    nextName: string,
    nextSummary: string,
    fallbackDesc?: string | null
  ) {
    setSubmitTitle(titleFromSlug(nextName));
    const desc = (nextSummary || fallbackDesc || "").trim().slice(0, 300);
    setSubmitSummary(desc);
    setSubmittedSlug(null);
  }

  function applyExamplePreset() {
    setManualName(SAMPLE_SKILL_PRESET.name);
    setManualDesc(SAMPLE_SKILL_PRESET.description);
    setManualTriggers(SAMPLE_SKILL_PRESET.triggers);
    setManualBody(SAMPLE_SKILL_PRESET.instructions);
    setManualExpectedOutput(SAMPLE_SKILL_PRESET.expectedOutput);
    setManualIncludeYaml(SAMPLE_SKILL_PRESET.includeYaml);
    setSupportingFiles(SAMPLE_SKILL_PRESET.supportingFiles);
    setLivePreviewPath("SKILL.md");
    setConfirmAction(null);
    setError(null);
    showToast("Sample skill inserted", "info");
  }

  function handleInsertExampleClick() {
    const hasManualText = Boolean(
      manualName.trim() ||
        manualDesc.trim() ||
        manualTriggers.trim() ||
        manualBody.trim() ||
        manualExpectedOutput.trim() ||
        supportingFiles.length > 0
    );
    if (hasManualText) {
      setConfirmAction("example");
    } else {
      applyExamplePreset();
    }
  }

  function handleClearDraftConfirmed() {
    clearCreateDraft();
    setIdea("");
    setManualName("");
    setManualDesc("");
    setManualTriggers("");
    setManualBody("");
    setManualExpectedOutput("");
    setManualIncludeYaml(false);
    setSupportingFiles([]);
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
    setSubmitAgents([]);
    setSubmitLicense("MIT");
    setSubmitSourceUrl("");
    setSubmittedSlug(null);
    setProviderUsed(null);
    setDraftSavedAt(null);
    setLivePreviewPath("SKILL.md");
    setConfirmAction(null);
    setError(null);
    setStep("describe");
    showToast("Draft cleared", "info");
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setImporting(true);
    try {
      if (file.size > MAX_TOTAL_IMPORT_BYTES) {
        throw new Error(
          `File is too large (max ${(MAX_TOTAL_IMPORT_BYTES / (1024 * 1024)).toFixed(1)} MB).`
        );
      }

      const lower = file.name.toLowerCase();
      if (lower.endsWith(".zip")) {
        const buffer = await file.arrayBuffer();
        const bundle = await readSkillZipBytes(buffer);
        const parsed = parseImportedSkillMd(bundle.skillMd);
        setCreateMode("manual");
        setManualName(parsed.name || (bundle.folderName ? normalizeSkillName(bundle.folderName) : ""));
        setManualDesc(parsed.description);
        setManualTriggers(parsed.triggers);
        setManualBody(parsed.instructions);
        setManualExpectedOutput(parsed.expectedOutput);
        setManualIncludeYaml(bundle.includeYaml);
        setSupportingFiles(bundle.supportingFiles);
        setLivePreviewPath("SKILL.md");
        setStep("describe");
        showToast(
          `Imported ${bundle.supportingFiles.length + 1} file${bundle.supportingFiles.length === 0 ? "" : "s"} from ZIP`,
          "success"
        );
        if (bundle.skippedFiles.length > 0) {
          setError(
            `Skipped disallowed or unsafe files: ${bundle.skippedFiles.slice(0, 4).join(", ")}.`
          );
        }
      } else if (lower.endsWith(".md") || lower.endsWith(".txt")) {
        const text = (await file.text()).replace(/\r\n/g, "\n");
        const parsed = parseImportedSkillMd(text);
        setCreateMode("manual");
        setManualName(parsed.name);
        setManualDesc(parsed.description);
        setManualTriggers(parsed.triggers);
        setManualBody(parsed.instructions);
        setManualExpectedOutput(parsed.expectedOutput);
        setLivePreviewPath("SKILL.md");
        setStep("describe");
        showToast(`Imported ${file.name}`, "success");
      } else {
        throw new Error("Please choose a SKILL.md (.md) or .zip archive.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import file.");
      showToast("Import failed", "error");
    } finally {
      setImporting(false);
    }
  }

  async function handleEnhanceIdea() {
    const trimmed = idea.trim();
    if (trimmed.length < 6 || enhancingIdea || isLoading) {
      if (trimmed.length < 6) {
        setError("Write a short sentence describing your skill before enhancing it.");
      }
      return;
    }

    setError(null);
    setEnhancingIdea(true);

    try {
      const res = await fetch("/api/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "enhance", idea: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) openAuthDialog("/create");
        setError(data?.error || "Could not enhance your prompt right now.");
        return;
      }

      if (typeof data?.enhanced === "string" && data.enhanced.trim()) {
        setIdeaUndo(idea);
        setIdea(data.enhanced.trim());
        setIdeaFlashing(true);
        window.setTimeout(() => setIdeaFlashing(false), 1200);
        showToast("Prompt enhanced with AI. Review or click Undo to revert.", "success");
      }
    } catch {
      setError("Network error while reaching the server. Please try again.");
    } finally {
      setEnhancingIdea(false);
    }
  }

  function handleUndoIdea() {
    if (ideaUndo === null) return;
    setIdea(ideaUndo);
    setIdeaUndo(null);
    setError(null);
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
        if (res.status === 401) openAuthDialog("/create");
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
        if (res.status === 401) openAuthDialog("/create");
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
      const aiSupporting: SupportingFileItem[] = skill.files
        .filter((f) => f.path !== "SKILL.md" && f.path !== "agents/openai.yaml")
        .map((f) => ({
          path: f.path,
          kind: "text",
          size: new TextEncoder().encode(f.content).byteLength,
          mimeType: "text/plain",
          content: f.content,
        }));

      setSkillName(nextName);
      setSkillSummary(skill.summary || "");
      setFiles(skill.files);
      setSupportingFiles(aiSupporting);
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
        showToast("Skill generated and checked", "success");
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
        if (res.status === 401) openAuthDialog("/create");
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

      showToast(
        data.validation?.valid
          ? "Updated skill passed checks"
          : "Updated skill has issues to review",
        data.validation?.valid ? "success" : "info"
      );
    } catch {
      setError("Network error while revising your skill.");
    } finally {
      setLoadingLabel(null);
    }
  }

  function handleBuildManual(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = manualName.trim();
    const nameErr = validateSkillName(trimmedName);
    if (nameErr) {
      setError(nameErr);
      return;
    }

    if (descriptionStats.cleanDesc.length < 15) {
      setError(
        "Write a short description (at least 15 characters) explaining what the skill does and when to use it."
      );
      return;
    }

    if (descriptionStats.overLimit) {
      setError(
        `Description + trigger phrases are ${descriptionStats.length} chars (max ${MAX_DESCRIPTION_LENGTH}). Shorten one of them.`
      );
      return;
    }

    if (manualBody.trim().length < 10) {
      setError("Write the step-by-step instructions for your skill.");
      return;
    }

    const builtFiles = extractSupportingFilesForValidation(
      supportingFiles,
      manualIncludeYaml,
      trimmedName,
      manualDesc,
      liveSkillMd
    );

    const result = validateSkillBundle(builtFiles, trimmedName);
    setError(null);
    setSkillName(trimmedName);
    setSkillSummary(descriptionStats.cleanDesc.slice(0, 300));
    setFiles(builtFiles);
    setNotes([]);
    setProviderUsed("manual");
    setSelectedPath("SKILL.md");
    seedSubmitFields(
      trimmedName,
      descriptionStats.cleanDesc.slice(0, 300),
      descriptionStats.combined
    );
    setStep("result");

    if (result.valid) {
      showToast("Skill built and checked automatically", "success");
    } else {
      showToast("Skill built — check validation notes", "info");
    }
  }

  function handleEditFileContent(nextContent: string) {
    if (!activeFile || activeBinaryMeta) return;
    setFiles((prev) =>
      prev.map((f) =>
        f.path === activeFile.path ? { ...f, content: nextContent } : f
      )
    );
    // Keep supportingFiles in sync for text files
    setSupportingFiles((prev) =>
      prev.map((f) =>
        f.path === activeFile.path && f.kind === "text"
          ? {
              ...f,
              content: nextContent,
              size: new TextEncoder().encode(nextContent).byteLength,
            }
          : f
      )
    );
  }

  function handleSupportingFilesChangeInResult(next: SupportingFileItem[]) {
    setSupportingFiles(next);
    const keepRoot = files.filter(
      (f) => f.path === "SKILL.md" || f.path === "agents/openai.yaml"
    );
    const rebuilt = [
      ...keepRoot,
      ...next.map((item) =>
        item.kind === "text"
          ? { path: item.path, content: item.content ?? "" }
          : {
              path: item.path,
              content: `[binary asset: ${item.mimeType}, ${item.size} bytes]`,
            }
      ),
    ];
    setFiles(rebuilt);
    if (!rebuilt.some((f) => f.path === selectedPath)) {
      setSelectedPath("SKILL.md");
    }
  }

  async function handleCopySkillMd(customText?: string) {
    const text =
      customText ?? files.find((f) => f.path === "SKILL.md")?.content ?? liveSkillMd;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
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
    const zipEntries: ZipEntryInput[] = files.map((f) => {
      const bin = supportingFiles.find(
        (s) => s.path === f.path && s.kind === "binary" && s.dataBase64
      );
      if (bin?.dataBase64) {
        return { path: f.path, content: base64ToUint8(bin.dataBase64) };
      }
      return { path: f.path, content: f.content };
    });
    triggerSkillZipDownload(folder, zipEntries);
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

  function toggleSubmitAgent(agent: string) {
    setSubmitAgents((prev) =>
      prev.includes(agent) ? prev.filter((a) => a !== agent) : [...prev, agent]
    );
  }

  async function handleSubmitToGallery(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      openAuthDialog("/create");
      return;
    }
    if (!validation?.valid) {
      setError("Fix validation errors before submitting.");
      return;
    }

    const skillMd = files.find((f) => f.path === "SKILL.md");
    if (!skillMd) {
      setError("Missing SKILL.md file.");
      return;
    }

    const title = submitTitle.trim();
    const summary = submitSummary.trim();
    const sourceUrl = submitSourceUrl.trim();

    if (title.length < 3 || title.length > 100) {
      setError("Title must be between 3 and 100 characters.");
      return;
    }
    if (summary.length < 10 || summary.length > 300) {
      setError("Summary must be between 10 and 300 characters.");
      return;
    }
    if (sourceUrl && !sourceUrl.startsWith("https://")) {
      setError("Source link must start with https://.");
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

      const bundlePayload = supportingFiles
        .filter((f) => f.path !== "SKILL.md")
        .slice(0, MAX_BUNDLE_FILES)
        .map((f) => ({
          path: f.path,
          kind: f.kind,
          mimeType: f.mimeType,
          size: f.size,
          ...(f.kind === "text" ? { content: f.content ?? "" } : { dataBase64: f.dataBase64 }),
        }));

      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: summary,
          category: submitCategory,
          instructions: skillMd.content,
          example_output: manualExpectedOutput.trim() || undefined,
          author_name: submitAuthor.trim() || inferredAuthor || undefined,
          tags: parsedTags,
          compatible_tools: submitAgents,
          license: submitLicense.trim() || "MIT",
          source_url: sourceUrl || undefined,
          bundle_files: bundlePayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) openAuthDialog("/create");
        setError(data?.error || "Could not submit your skill.");
        showToast(data?.error || "Submission failed", "error");
        return;
      }

      setSubmittedSlug(
        typeof data.skill?.slug === "string" ? data.skill.slug : "pending"
      );
      clearCreateDraft();
      setDraftSavedAt(null);
      showToast("Skill submitted for admin review!", "success");
    } catch {
      setError("Network error while submitting your skill. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset(clearIdea = false) {
    setStep("describe");
    if (clearIdea === true) {
      clearCreateDraft();
      setIdea("");
      setManualName("");
      setManualDesc("");
      setManualTriggers("");
      setManualBody("");
      setManualExpectedOutput("");
      setManualIncludeYaml(false);
      setSupportingFiles([]);
      setDraftSavedAt(null);
      setSubmitTitle("");
      setSubmitSummary("");
      setSubmitTags("");
      setSubmitAgents([]);
      setSubmitLicense("MIT");
      setSubmitSourceUrl("");
    }
    setQuestions([]);
    setAnswers({});
    setFiles([]);
    setNotes([]);
    setSkillName("");
    setSkillSummary("");
    setRevisionText("");
    setSubmittedSlug(null);
    setConfirmAction(null);
    setError(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const isLoading = Boolean(loadingLabel);
  const currentInstall = AGENT_INSTALL_INFO[installAgent];
  const displayFolderName = validation?.name || skillName || "custom-skill";
  const installCommand = currentInstall.command(displayFolderName);

  // Manual mode has 3 steps (no Clarify); AI mode has 4 steps
  const visibleSteps =
    createMode === "manual"
      ? ([
          { id: "describe", num: "1", label: "Describe" },
          { id: "result", num: "2", label: "Edit & validate" },
          { id: "submit", num: "3", label: "Submit" },
        ] as const)
      : ([
          { id: "describe", num: "1", label: "Describe" },
          { id: "questions", num: "2", label: "Clarify" },
          { id: "result", num: "3", label: "Edit & validate" },
          { id: "submit", num: "4", label: "Submit" },
        ] as const);

  const activeStepIdx = visibleSteps.findIndex((s) => s.id === step);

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
          Create an account or sign in to build a skill with AI or manually,
          preview and validate every file, download a ZIP bundle, or submit it
          for review.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => openAuthDialog("/create")}
            className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <LogIn size={15} aria-hidden="true" />
            <span>Sign in / Create account</span>
          </button>
          <Link
            href="/"
            className="btn-secondary pressable inline-flex h-10 items-center justify-center px-4 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
      {/* Stepper + draft status */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <ol
          aria-label="Skill creation steps"
          className="flex flex-wrap items-center gap-2 sm:gap-3"
        >
          {visibleSteps.map((item, idx) => {
            const active = step === item.id;
            const done = activeStepIdx > idx;
            const canJump =
              item.id === "describe" ||
              (item.id === "questions" && questions.length > 0) ||
              (item.id === "result" && files.length > 0) ||
              (item.id === "submit" && files.length > 0);
            return (
              <li key={item.id} className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  disabled={!canJump || isLoading}
                  onClick={() => {
                    if (canJump) {
                      setError(null);
                      setStep(item.id);
                    }
                  }}
                  aria-current={active ? "step" : undefined}
                  className={`inline-flex min-h-[36px] items-center gap-2 rounded-full px-2.5 py-1 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    active
                      ? "bg-surface font-semibold text-foreground"
                      : done
                        ? "font-medium text-muted hover:text-foreground"
                        : canJump
                          ? "font-medium text-muted hover:text-foreground"
                          : "cursor-default text-muted"
                  }`}
                >
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      active
                        ? "bg-foreground text-background"
                        : done
                          ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300"
                          : "border border-input-border text-muted"
                    }`}
                  >
                    {done && !active ? (
                      <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                    ) : (
                      item.num
                    )}
                  </span>
                  <span>{item.label}</span>
                </button>
                {idx < visibleSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="h-px w-4 bg-border sm:w-6"
                  />
                )}
              </li>
            );
          })}
        </ol>

        <div className="flex flex-wrap items-center gap-2">
          {draftSavedAt && hasDraftContent && !pendingDraft && (
            <span className="inline-flex items-center gap-1 text-[12px] text-muted">
              <Check size={12} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Draft saved</span>
            </span>
          )}
          {hasDraftContent && !pendingDraft && (
            <>
              <button
                type="button"
                onClick={handleSaveAndExit}
                className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium text-foreground hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <LogOut size={11.5} aria-hidden="true" />
                <span>Save and exit</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmAction("discard")}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[12px] font-medium text-muted hover:border-red-500/40 hover:bg-red-500/8 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:text-red-400"
              >
                <Trash2 size={11.5} aria-hidden="true" />
                <span>Discard</span>
              </button>
            </>
          )}
          {providerUsed && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] text-muted">
              <Sparkles size={12} aria-hidden="true" />
              <span>
                {providerUsed === "manual" ? "Manual (no AI)" : `via ${providerUsed}`}
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Resume saved draft banner on return */}
      {pendingDraft && (
        <div
          role="region"
          aria-label="Saved draft available"
          className="flex flex-col gap-4 rounded-[14px] border border-border bg-surface/60 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <p className="text-[14px] font-medium text-foreground">
              You have a saved draft
              {pendingDraft.manualName?.trim()
                ? `: ${pendingDraft.manualName.trim()}`
                : ""}
            </p>
            <p className="text-[12.5px] text-muted">
              Continue where you left off, or start a new skill.
              {pendingDraft.hadUploadedFiles
                ? " Uploaded files aren't kept in the draft and need re-adding."
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => applyDraftToForm(pendingDraft)}
              className="pressable inline-flex h-9 items-center justify-center rounded-[10px] bg-foreground px-3.5 text-[13px] font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Continue draft
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction("startNew")}
              className="btn-secondary pressable inline-flex h-9 items-center justify-center rounded-[10px] px-3.5 text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Start new
            </button>
          </div>
        </div>
      )}

      {/* Reminder after resuming a draft that previously had uploaded files */}
      {showReuploadNote && !pendingDraft && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-[12px] border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-[13px] text-amber-900 dark:text-amber-200"
        >
          <p>
            Uploaded files aren&apos;t kept in saved drafts — please re-add any uploaded files before downloading or submitting.
          </p>
          <button
            type="button"
            onClick={() => setShowReuploadNote(false)}
            className="shrink-0 text-[12px] font-medium underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Accessible in-app confirmation modal */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setConfirmAction(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
            className="w-full max-w-md space-y-4 rounded-[16px] border border-border bg-background p-5 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.45)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="confirm-modal-title"
                className="text-[16px] font-semibold tracking-tight text-foreground"
              >
                {confirmAction === "example"
                  ? "Replace with sample skill?"
                  : confirmAction === "startNew"
                    ? "Replace saved draft?"
                    : "Discard this draft?"}
              </h2>
              <p className="text-[13.5px] leading-relaxed text-muted">
                {confirmAction === "example"
                  ? "Inserting the example will overwrite your current manual fields and supporting files."
                  : confirmAction === "startNew"
                    ? "Starting a new skill will permanently delete your saved draft from this browser."
                    : "Discarding will clear your autosaved draft and reset all fields. Uploaded files are not saved in drafts either."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="btn-secondary pressable inline-flex h-9 items-center justify-center rounded-[10px] px-3.5 text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  confirmAction === "example"
                    ? applyExamplePreset()
                    : handleClearDraftConfirmed()
                }
                className={`pressable inline-flex h-9 items-center justify-center rounded-[10px] px-3.5 text-[13px] font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  confirmAction === "example"
                    ? "bg-foreground text-background"
                    : "bg-red-600 text-white"
                }`}
              >
                {confirmAction === "example"
                  ? "Replace with example"
                  : confirmAction === "startNew"
                    ? "Replace draft"
                    : "Discard draft"}
              </button>
            </div>
          </div>
        </div>
      )}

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
          {/* Stronger mode switcher + Import action */}
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                className={`inline-flex items-center gap-1.5 rounded-[9px] px-4 py-2 text-[13px] font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  createMode === "ai"
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted hover:bg-background/60 hover:text-foreground"
                }`}
              >
                <Sparkles size={13.5} aria-hidden="true" />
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
                className={`inline-flex items-center gap-1.5 rounded-[9px] px-4 py-2 text-[13px] font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  createMode === "manual"
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted hover:bg-background/60 hover:text-foreground"
                }`}
              >
                <FileText size={13.5} aria-hidden="true" />
                <span>Build manually</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={importInputRef}
                type="file"
                accept=".md,.txt,.zip"
                className="hidden"
                onChange={(e) => void handleImportFile(e)}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="btn-secondary pressable inline-flex h-9 items-center gap-1.5 px-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
              >
                {importing ? (
                  <Loader2 size={13.5} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Upload size={13.5} aria-hidden="true" />
                )}
                <span>Import SKILL.md or ZIP</span>
              </button>
            </div>
          </div>

          {createMode === "ai" ? (
            <form onSubmit={handleAskQuestions} className="max-w-3xl space-y-5">
              <div className="space-y-2">
                <FieldLabel
                  htmlFor="skill-idea"
                  label="What should this skill do?"
                  requirement="Required"
                  helper="Say what it does and when to use it."
                />
                <div className="relative">
                  <textarea
                    id="skill-idea"
                    value={idea}
                    onChange={(e) => {
                      setIdea(e.target.value);
                      if (error) setError(null);
                    }}
                    maxLength={2000}
                    rows={5}
                    disabled={isLoading || enhancingIdea}
                    placeholder="Describe the workflow, inputs, and expected result in plain language."
                    className={`block w-full resize-y rounded-[14px] border border-border bg-surface/60 px-4 pt-3 pb-14 text-[14.5px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none disabled:opacity-60 ${
                      ideaFlashing ? "autofill-flash" : ""
                    }`}
                  />
                  <div className="pointer-events-none absolute right-5 bottom-3 flex items-center gap-1.5">
                    {ideaUndo !== null && (
                      <button
                        type="button"
                        disabled={isLoading || enhancingIdea}
                        onClick={handleUndoIdea}
                        className="pointer-events-auto pressable inline-flex h-8 items-center gap-1 rounded-[8px] border border-border bg-background/95 px-2.5 text-[12px] font-medium text-muted shadow-xs backdrop-blur-xs transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                      >
                        <Undo2 size={12.5} aria-hidden="true" />
                        <span>Undo</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isLoading || enhancingIdea || idea.trim().length < 6}
                      onClick={() => void handleEnhanceIdea()}
                      title="Turn your plain-language idea into a structured, well-formatted prompt"
                      className="pointer-events-auto pressable inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-background/95 px-3 text-[12px] font-medium text-foreground shadow-xs backdrop-blur-xs transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {enhancingIdea ? (
                        <Loader2 size={12.5} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles size={12.5} aria-hidden="true" />
                      )}
                      <span>{enhancingIdea ? "Enhancing…" : "Enhance with AI"}</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[12px] text-muted">
                  <span>We&apos;ll ask up to 3 quick questions, or you can skip straight to generating.</span>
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
                      className="pressable rounded-full border border-border bg-surface px-3 py-1.5 text-[12.5px] font-medium text-foreground hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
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
                  className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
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
                  className="btn-secondary pressable inline-flex h-10 items-center justify-center gap-2 px-4 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wand2 size={14} aria-hidden="true" />
                  <span>Skip questions &amp; generate</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
              {/* Left: Manual form */}
              <form onSubmit={handleBuildManual} className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] text-muted">
                    Uses <strong className="font-medium text-foreground">0 AI credits</strong> — instant, private, and formatted and checked automatically.
                  </p>
                  <button
                    type="button"
                    onClick={handleInsertExampleClick}
                    className="btn-secondary pressable inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Sparkles size={12.5} aria-hidden="true" />
                    <span>Insert example</span>
                  </button>
                </div>

                {/* Skill name with live validation */}
                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="manual-name"
                    label="Skill name"
                    requirement="Required"
                    helper="Lowercase letters, numbers, and hyphens only (max 64 characters). No leading, trailing, or double hyphens."
                  />
                  <input
                    id="manual-name"
                    type="text"
                    required
                    maxLength={MAX_SKILL_NAME_LENGTH}
                    value={manualName}
                    onChange={(e) => {
                      setManualName(e.target.value);
                      if (error) setError(null);
                    }}
                    aria-invalid={Boolean(manualNameError)}
                    placeholder="e.g., my-skill-name"
                    className={`h-10 w-full rounded-[10px] border bg-surface/60 px-3.5 font-mono text-[13.5px] text-foreground placeholder:text-muted/80 focus:bg-background focus:outline-none ${
                      manualNameError
                        ? "border-red-500/70 focus:border-red-500"
                        : "border-border focus:border-primary"
                    }`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    {manualNameError ? (
                      <span role="alert" className="text-red-600 dark:text-red-400">
                        {manualNameError}
                      </span>
                    ) : manualName.trim() ? (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Folder: <code className="font-mono">{manualName.trim()}/</code>
                      </span>
                    ) : (
                      <span className="text-muted">Matches the folder name in the ZIP.</span>
                    )}
                    <span className="font-mono text-muted">
                      {manualName.length}/{MAX_SKILL_NAME_LENGTH}
                    </span>
                  </div>
                </div>

                {/* Description */}
                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="manual-desc"
                    label="Description"
                    requirement="Required"
                    helper="Say what it does and when to use it."
                  />
                  <textarea
                    id="manual-desc"
                    required
                    rows={3}
                    value={manualDesc}
                    onChange={(e) => {
                      setManualDesc(e.target.value);
                      if (error) setError(null);
                    }}
                    aria-invalid={descriptionStats.overLimit}
                    placeholder="Describe the job this skill performs and when an agent should pick it up."
                    className={`w-full resize-y rounded-[10px] border bg-surface/60 px-3.5 py-2.5 text-[14px] leading-relaxed text-foreground placeholder:text-muted/80 focus:bg-background focus:outline-none ${
                      descriptionStats.overLimit
                        ? "border-red-500/70 focus:border-red-500"
                        : "border-border focus:border-primary"
                    }`}
                  />
                </div>

                {/* Trigger phrases (counted toward description 1024-char limit) */}
                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="manual-triggers"
                    label="Trigger phrases"
                    requirement="Optional"
                    helper="Comma-separated phrases written into the SKILL.md description and counted toward its 1,024-character limit."
                  />
                  <input
                    id="manual-triggers"
                    type="text"
                    value={manualTriggers}
                    onChange={(e) => {
                      setManualTriggers(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="e.g., phrase one, phrase two"
                    className="h-10 w-full rounded-[10px] border border-border bg-surface/60 px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    {descriptionStats.overLimit ? (
                      <span role="alert" className="text-red-600 dark:text-red-400">
                        Combined description + trigger phrases exceed {MAX_DESCRIPTION_LENGTH} characters.
                      </span>
                    ) : (
                      <span className="text-muted">
                        Combined length in <code className="font-mono">SKILL.md</code> description
                      </span>
                    )}
                    <span
                      className={`font-mono ${
                        descriptionStats.overLimit
                          ? "font-medium text-red-600 dark:text-red-400"
                          : "text-muted"
                      }`}
                    >
                      {descriptionStats.length}/{MAX_DESCRIPTION_LENGTH}
                    </span>
                  </div>
                </div>

                {/* Instructions */}
                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="manual-body"
                    label="Step-by-step instructions"
                    requirement="Required"
                    helper="Write clear, imperative steps in Markdown (under 500 lines). Move long reference details into references/."
                  />
                  <textarea
                    id="manual-body"
                    required
                    rows={7}
                    value={manualBody}
                    onChange={(e) => {
                      setManualBody(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={"1. Read the input.\n2. Follow the rules.\n3. Return the result."}
                    className="w-full resize-y rounded-[12px] border border-border bg-surface/60 px-3.5 py-3 font-mono text-[13px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                  />
                </div>

                {/* Expected output or example */}
                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="manual-output"
                    label="Expected output or example"
                    requirement="Optional"
                    helper="Included in SKILL.md under ## Expected Output so agents know what good output looks like."
                  />
                  <textarea
                    id="manual-output"
                    rows={4}
                    value={manualExpectedOutput}
                    onChange={(e) => setManualExpectedOutput(e.target.value)}
                    placeholder="Show an example output or describe the structure you expect."
                    className="w-full resize-y rounded-[12px] border border-border bg-surface/60 px-3.5 py-2.5 font-mono text-[13px] leading-relaxed text-foreground placeholder:text-muted/80 focus:border-primary focus:bg-background focus:outline-none"
                  />
                </div>

                {/* Supporting files CRUD */}
                <SupportingFilesManager
                  files={supportingFiles}
                  onChange={(next) => {
                    setSupportingFiles(next);
                    if (
                      livePreviewPath !== "SKILL.md" &&
                      livePreviewPath !== "agents/openai.yaml" &&
                      !next.some((f) => f.path === livePreviewPath)
                    ) {
                      setLivePreviewPath("SKILL.md");
                    }
                  }}
                  onSelectPreview={(path) => setLivePreviewPath(path)}
                />

                {/* Advanced options (agents/openai.yaml moved here) */}
                <div className="rounded-[12px] border border-border bg-background">
                  <button
                    type="button"
                    aria-expanded={advancedOpen}
                    onClick={() => setAdvancedOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-[13.5px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <span>
                      Advanced options{" "}
                      <span className="font-normal text-muted">(Optional)</span>
                    </span>
                    <ChevronDown
                      size={15}
                      className={`text-muted transition-transform ${
                        advancedOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {advancedOpen && (
                    <div className="border-t border-border px-4 py-3.5">
                      <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                        <input
                          type="checkbox"
                          checked={manualIncludeYaml}
                          onChange={(e) => setManualIncludeYaml(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-border accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        />
                        <span className="space-y-0.5">
                          <span className="block font-medium text-foreground">
                            Include{" "}
                            <code className="font-mono text-[12px]">
                              agents/openai.yaml
                            </code>
                          </span>
                          <span className="block text-[12.5px] text-muted">
                            Adds optional display metadata (title, short description, and default prompt) for OpenAI&apos;s agents such as Codex.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={Boolean(manualNameError) || descriptionStats.overLimit}
                    className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ArrowRight size={15} aria-hidden="true" />
                    <span>Continue to Edit &amp; validate</span>
                  </button>
                </div>
              </form>

              {/* Right: Live SKILL.md preview (stacks below form on mobile) */}
              <aside
                aria-label="Live SKILL.md preview"
                className="flex flex-col overflow-hidden rounded-[14px] border border-border bg-background lg:sticky lg:top-6"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border bg-surface/60 px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-[12px] font-medium text-foreground">
                      Live preview
                    </span>
                    {livePreviewValidation.valid ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 size={11} aria-hidden="true" />
                        Valid
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        {livePreviewValidation.errors.length} check
                        {livePreviewValidation.errors.length === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopySkillMd(liveSkillMd)}
                    className="inline-flex items-center gap-1 rounded-[7px] border border-border bg-background px-2 py-1 text-[11.5px] font-medium text-foreground hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {copiedSkillMd ? (
                      <Check size={11.5} aria-hidden="true" />
                    ) : (
                      <Copy size={11.5} aria-hidden="true" />
                    )}
                    <span>{copiedSkillMd ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                {/* File switcher pills */}
                <div className="flex flex-wrap gap-1 border-b border-border bg-surface/30 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => setLivePreviewPath("SKILL.md")}
                    className={`rounded-[7px] px-2 py-1 font-mono text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      livePreviewPath === "SKILL.md"
                        ? "bg-background font-medium text-foreground shadow-xs"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    SKILL.md
                  </button>
                  {manualIncludeYaml && (
                    <button
                      type="button"
                      onClick={() => setLivePreviewPath("agents/openai.yaml")}
                      className={`rounded-[7px] px-2 py-1 font-mono text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                        livePreviewPath === "agents/openai.yaml"
                          ? "bg-background font-medium text-foreground shadow-xs"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      agents/openai.yaml
                    </button>
                  )}
                  {supportingFiles.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setLivePreviewPath(f.path)}
                      className={`max-w-[180px] truncate rounded-[7px] px-2 py-1 font-mono text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                        livePreviewPath === f.path
                          ? "bg-background font-medium text-foreground shadow-xs"
                          : "text-muted hover:text-foreground"
                      }`}
                    >
                      {f.path}
                    </button>
                  ))}
                </div>

                {/* Safe plain-text escaped preview */}
                <pre className="max-h-[460px] min-h-[260px] overflow-auto whitespace-pre-wrap break-words bg-background p-4 font-mono text-[12px] leading-[1.6] text-foreground">
                  {livePreviewContent.text}
                </pre>

                <div className="flex items-center justify-between border-t border-border bg-surface/40 px-3.5 py-2 font-mono text-[11px] text-muted">
                  <span>{livePreviewPath}</span>
                  <span>{livePreviewContent.text.split("\n").length} lines</span>
                </div>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* ── Step 2 (AI mode only): Clarifying Questions ──────────────── */}
      {step === "questions" && createMode === "ai" && (
        <div className="max-w-3xl space-y-5">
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
                  {q.question}{" "}
                  <span className="text-[11px] font-medium text-muted">(Optional)</span>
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
              className="pressable inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-foreground px-4 text-[14px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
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
              className="btn-secondary pressable inline-flex h-10 items-center justify-center px-4 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
            >
              Skip &amp; generate
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => setStep("describe")}
              className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-[13.5px] text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Edit idea</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Edit & Validate step ─────────────────────────────────────── */}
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
                onClick={() => void handleCopySkillMd()}
                className="btn-secondary pressable inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-full sm:flex-none"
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
                className="pressable inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-full sm:flex-none"
              >
                <span>Continue to Submit</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          {validation?.hasScripts && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-[13.5px] text-amber-800 dark:text-amber-300">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                This skill includes files under{" "}
                <code className="font-mono text-[12.5px]">scripts/</code>.
                Scripts are never executed here — always review every line before running them locally, and reviewers will see their plain-text contents before approval.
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
                      className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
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
                        const isBin = supportingFiles.some(
                          (s) => s.path === file.path && s.kind === "binary"
                        );
                        const Icon = getFileIcon(file.path, isBin);
                        const active = activeFile?.path === file.path;
                        const shortName = file.path.slice(folder.length + 1);
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => setSelectedPath(file.path)}
                            className={`flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                              active
                                ? "bg-background font-medium text-foreground shadow-xs"
                                : "text-muted hover:bg-surface hover:text-foreground"
                            }`}
                          >
                            <Icon size={13} className="shrink-0" aria-hidden="true" />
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
                  {activeBinaryMeta
                    ? `${activeBinaryMeta.mimeType} · ${formatBytes(activeBinaryMeta.size)} · binary`
                    : `${activeFile?.content.split("\n").length ?? 0} lines · editable`}
                </span>
              </div>
              {activeBinaryMeta ? (
                <div className="p-6 text-[13.5px] text-muted">
                  Binary asset <code className="font-mono text-foreground">{activeBinaryMeta.path}</code> (
                  {formatBytes(activeBinaryMeta.size)}). Binary assets are included in the downloaded ZIP and stored privately in Supabase Storage on submission.
                </div>
              ) : (
                <textarea
                  aria-label={`Edit ${activeFile?.path ?? "file"}`}
                  value={activeFile?.content ?? ""}
                  onChange={(e) => handleEditFileContent(e.target.value)}
                  spellCheck={false}
                  className="min-h-[360px] w-full flex-1 resize-y bg-background p-4 font-mono text-[13px] leading-[1.6] text-foreground focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* Manage supporting files directly from Step 3 too */}
          <SupportingFilesManager
            files={supportingFiles}
            onChange={handleSupportingFilesChangeInResult}
            onSelectPreview={(path) => setSelectedPath(path)}
          />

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
                        <XCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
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
              Request changes with AI{" "}
              <span className="font-normal text-muted">(Optional)</span>
            </label>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                id="revision-input"
                type="text"
                maxLength={1200}
                disabled={isLoading}
                value={revisionText}
                onChange={(e) => setRevisionText(e.target.value)}
                placeholder="e.g., Add a reference table for status codes, or make instructions shorter"
                className="h-10 flex-1 rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isLoading || !revisionText.trim()}
                className="btn-secondary pressable inline-flex h-10 shrink-0 items-center justify-center gap-1.5 px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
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
              onClick={() => setStep("describe")}
              className="pressable inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Back to Describe</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep("submit");
              }}
              className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span>Next: Submit, copy or download</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ── Submit / Copy / Download + Agent Install Steps ───────────── */}
      {step === "submit" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h2 className="font-mono text-[18px] font-semibold tracking-tight text-foreground">
                {displayFolderName}/
              </h2>
              <p className="mt-0.5 text-[13.5px] text-muted">
                Submit your skill for admin review, or copy / download the full bundle for local use.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep("result")}
              className="btn-secondary pressable inline-flex h-9 items-center gap-1.5 px-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
                {validation?.errors.length === 1 ? "" : "s"}. Go back to Edit &amp; validate to fix it before downloading ZIP or submitting.
              </p>
            </div>
          )}

          {validation?.hasScripts && (
            <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-[13.5px] text-amber-800 dark:text-amber-300">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">
                Includes <code className="font-mono text-[12.5px]">scripts/</code> — always review every line before running scripts locally. Scripts are never executed on the server.
              </p>
            </div>
          )}

          {/* Option A: Copy or Download */}
          <div className="rounded-[14px] border border-border bg-surface/40 p-5">
            <h3 className="text-[15px] font-medium text-foreground">
              Use it right away
            </h3>
            <p className="mt-1 text-[13.5px] text-muted">
              Copy <code className="font-mono text-[12.5px]">SKILL.md</code> or download the full ZIP bundle (including all {supportingFiles.length} supporting file{supportingFiles.length === 1 ? "" : "s"}).
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopySkillMd()}
                className="btn-secondary pressable inline-flex h-10 items-center gap-1.5 px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
                className="pressable inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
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
                    className={`rounded-[7px] px-2.5 py-1 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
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
                onClick={() => void handleCopyInstallCmd()}
                aria-label="Copy install command"
                className="pressable inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-border bg-background px-2.5 text-[12px] font-medium text-foreground hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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

          {/* Option B: Submit to Skills Gallery */}
          <div className="rounded-[14px] border border-border bg-surface/40 p-5">
            <div>
              <h3 className="text-[15px] font-medium text-foreground">
                Submit to Skills Gallery
              </h3>
              <p className="mt-0.5 text-[13.5px] text-muted">
                Submissions stay unpublished (<code className="font-mono text-[12px]">pending</code>) until an admin reviews and approves them.
              </p>
            </div>

            {submittedSlug ? (
              <div className="mt-4 flex flex-col gap-3 rounded-[12px] border border-emerald-500/30 bg-emerald-500/10 p-4 text-[13.5px] text-emerald-800 dark:text-emerald-300 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Submitted for review</p>
                    <p className="mt-0.5 opacity-90">
                      Your skill is queued as pending and will appear in Skills Gallery once approved by an admin.
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReset(true)}
                    className="pressable inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-foreground px-3.5 text-[13px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Wand2 size={14} aria-hidden="true" />
                    <span>Create New Skill</span>
                  </button>
                  <Link
                    href="/"
                    className="btn-secondary inline-flex h-9 shrink-0 items-center justify-center px-3 text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Browse gallery
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitToGallery} className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <FieldLabel
                      htmlFor="submit-title"
                      label="Title"
                      requirement="Required"
                    />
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
                    <FieldLabel
                      htmlFor="submit-author"
                      label="Author"
                      requirement="Optional"
                    />
                    <input
                      id="submit-author"
                      type="text"
                      maxLength={80}
                      value={submitAuthor}
                      onChange={(e) => setSubmitAuthor(e.target.value)}
                      placeholder={inferredAuthor || "Your name or handle"}
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <FieldLabel
                      htmlFor="submit-category"
                      label="Category"
                      requirement="Required"
                    />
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

                  <div className="space-y-1.5">
                    <FieldLabel
                      htmlFor="submit-license"
                      label="License"
                      requirement="Optional"
                    />
                    <input
                      id="submit-license"
                      type="text"
                      list="license-options"
                      maxLength={120}
                      value={submitLicense}
                      onChange={(e) => setSubmitLicense(e.target.value)}
                      placeholder="MIT"
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none"
                    />
                    <datalist id="license-options">
                      {LICENSE_SUGGESTIONS.map((lic) => (
                        <option key={lic} value={lic} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <FieldLabel
                    htmlFor="submit-summary"
                    label="Summary"
                    requirement="Required"
                    helper="Short listing summary shown on the gallery card (10–300 characters)."
                  />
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

                {/* Compatible agents (empty/unchecked by default) */}
                <fieldset className="space-y-2">
                  <legend className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-foreground">
                    <span>Compatible agents</span>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
                      Optional
                    </span>
                  </legend>
                  <p className="text-[12.5px] text-muted">
                    Select only the agents you have tested or know this skill supports.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {SUPPORTED_AGENTS.map((agent) => {
                      const checked = submitAgents.includes(agent);
                      return (
                        <label
                          key={agent}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors ${
                            checked
                              ? "border-foreground bg-foreground text-background"
                              : "border-border bg-background text-muted hover:text-foreground"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSubmitAgent(agent)}
                            className="sr-only"
                          />
                          {checked && <Check size={11.5} aria-hidden="true" />}
                          <span>{agent}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <FieldLabel
                      htmlFor="submit-source"
                      label="Source link"
                      requirement="Optional"
                      helper="Optional https:// link to your GitHub repo or docs."
                    />
                    <input
                      id="submit-source"
                      type="url"
                      value={submitSourceUrl}
                      onChange={(e) => setSubmitSourceUrl(e.target.value)}
                      placeholder="https://github.com/you/your-skill"
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <FieldLabel
                      htmlFor="submit-tags"
                      label="Tags"
                      requirement="Optional"
                      helper="Comma-separated keywords for search."
                    />
                    <input
                      id="submit-tags"
                      type="text"
                      value={submitTags}
                      onChange={(e) => setSubmitTags(e.target.value)}
                      placeholder="e.g., docs, automation, workflow"
                      className="h-10 w-full rounded-[10px] border border-border bg-background px-3.5 text-[14px] text-foreground placeholder:text-muted/80 focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <p className="text-[12.5px] text-muted">
                    Submits <code className="font-mono text-[12px]">SKILL.md</code>
                    {supportingFiles.length > 0
                      ? ` + ${supportingFiles.length} supporting file${supportingFiles.length === 1 ? "" : "s"}`
                      : ""}{" "}
                    under your account as pending.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting || !validation?.valid}
                    className="pressable inline-flex h-10 items-center gap-2 rounded-[10px] bg-foreground px-4 text-[13.5px] font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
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
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border pt-4 text-[12.5px] text-muted">
            <button
              type="button"
              onClick={() => handleReset(true)}
              className="pressable inline-flex items-center gap-1.5 text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Start a new skill</span>
            </button>
            <span>Skills are never published without admin approval.</span>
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
