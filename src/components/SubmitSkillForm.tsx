"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  FileCode2,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AgentIcon } from "@/components/AgentIcon";
import { useAuth } from "@/components/AuthProvider";
import { Skeleton } from "@/components/Skeletons";
import { SupportingFilesManager } from "@/components/SupportingFilesManager";
import { SUPPORTED_AGENTS, type SupportedAgent } from "@/lib/agents";
import {
  MAX_BUNDLE_FILES,
  MAX_TOTAL_IMPORT_BYTES,
  formatBytes,
  parseImportedSkillMd,
  titleFromSlug,
  type SupportingFileItem,
} from "@/lib/skill-draft";
import { createClient } from "@/lib/supabase/client";
import { readSkillZipBytes } from "@/lib/zip-reader";
import { SKILL_CATEGORIES, type SkillCategory } from "@/types/database";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const SUBMIT_DRAFT_KEY = "skills-gallery:submit-draft:v1";
const LICENSE_OPTIONS = [
  "MIT",
  "Apache-2.0",
  "ISC",
  "CC-BY-4.0",
  "BSD-3-Clause",
  "GPL-3.0",
  "Custom / Attribution",
  "Not specified",
];

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

type SubmitFlow = "choose" | "auto" | "manual";
type StepNum = 1 | 2 | 3;
type AgentSelection = SupportedAgent | "Not sure / untested";

type SuggestableField =
  | "title"
  | "category"
  | "description"
  | "exampleOutput"
  | "tags"
  | "instructions";

const FIELD_LABELS: Record<SuggestableField, string> = {
  title: "Title",
  category: "Category",
  description: "Short summary",
  exampleOutput: "Example output",
  tags: "Tags",
  instructions: "Instructions",
};

interface SubmitDraft {
  version: 1;
  savedAt: number;
  mode?: "upload" | "paste";
  flow?: SubmitFlow;
  step?: StepNum;
  /** Legacy field for backward compatibility */
  autoStep?: 1 | 2;
  uploadedFileName?: string | null;
  title: string;
  category: string;
  description: string;
  tagsText: string;
  instructions: string;
  exampleOutput: string;
  sourceUrl: string;
  license: string;
  authorName: string;
  selectedAgents: string[];
  showOtherAgent: boolean;
  otherAgentsText: string;
  supportingFiles: SupportingFileItem[];
  hadUploadedFiles?: boolean;
}

interface PendingImportPayload {
  title: string;
  description: string;
  instructions: string;
  exampleOutput: string;
  supportingFiles: SupportingFileItem[];
  sourceLabel: string;
  skippedFiles: string[];
}

interface FilledFlags {
  title: boolean;
  category: boolean;
  description: boolean;
  instructions: boolean;
  exampleOutput: boolean;
  tags: boolean;
}

const EMPTY_FILLED: FilledFlags = {
  title: false,
  category: false,
  description: false,
  instructions: false,
  exampleOutput: false,
  tags: false,
};

interface AiUndoSnapshot {
  fields: SuggestableField[];
  prev: Partial<{
    title: string;
    category: SkillCategory | "";
    description: string;
    exampleOutput: string;
    tagsText: string;
    instructions: string;
  }>;
}

type FieldErrors = Partial<
  Record<
    | "title"
    | "category"
    | "description"
    | "instructions"
    | "sourceUrl"
    | "rightToShare"
    | "previewImage",
    string
  >
>;

function loadSubmitDraft(): SubmitDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SUBMIT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SubmitDraft>;
    if (!parsed || parsed.version !== 1) return null;
    return parsed as SubmitDraft;
  } catch {
    return null;
  }
}

function saveSubmitDraft(draft: SubmitDraft): boolean {
  if (typeof window === "undefined") return false;
  const uploadedCount = draft.supportingFiles.filter(
    (f) => f.source === "uploaded" || f.kind === "binary"
  ).length;
  const persisted: SubmitDraft = {
    ...draft,
    hadUploadedFiles: Boolean(draft.hadUploadedFiles || uploadedCount > 0),
    supportingFiles: draft.supportingFiles.filter(
      (f) => f.source !== "uploaded" && f.kind !== "binary"
    ),
  };
  try {
    window.localStorage.setItem(SUBMIT_DRAFT_KEY, JSON.stringify(persisted));
    return true;
  } catch {
    return false;
  }
}

function clearSubmitDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SUBMIT_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-[10px] border border-input-border bg-background px-3.5 py-2.5 text-[14px] text-foreground placeholder:text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const INPUT_ERROR_CLASS =
  "min-h-[44px] w-full rounded-[10px] border-2 border-red-600 bg-background px-3.5 py-2.5 text-[14px] text-foreground placeholder:text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-red-400";

export function SubmitSkillForm() {
  const { user, profile, loading: authLoading, openAuthDialog } = useAuth();

  // Flow & 3-step stepper state
  const [flow, setFlow] = useState<SubmitFlow>("choose");
  const [step, setStep] = useState<StepNum>(1);
  const [maxVisitedStep, setMaxVisitedStep] = useState<StepNum>(1);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  // Autofill animation state
  const [autofillPulse, setAutofillPulse] = useState(0);
  const [filledFlags, setFilledFlags] = useState<FilledFlags>(EMPTY_FILLED);
  const [isFlashing, setIsFlashing] = useState(false);

  // AI suggestion state for empty fields
  const [suggestingAi, setSuggestingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiUndo, setAiUndo] = useState<AiUndoSnapshot | null>(null);

  // Form fields (NO default category, agent, or license)
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<SkillCategory | "">("");
  const [description, setDescription] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [instructions, setInstructions] = useState("");
  const [exampleOutput, setExampleOutput] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [license, setLicense] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [selectedAgents, setSelectedAgents] = useState<AgentSelection[]>([]);
  const [showOtherAgent, setShowOtherAgent] = useState(false);
  const [otherAgentsText, setOtherAgentsText] = useState("");
  const [rightToShare, setRightToShare] = useState(false);

  // Cover preview image
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  // Supporting files tree (references/, scripts/, assets/)
  const [supportingFiles, setSupportingFiles] = useState<SupportingFileItem[]>(
    []
  );
  const [viewingFilePath, setViewingFilePath] = useState<string | null>(null);

  // Upload dropzone state + screen-reader announcements
  const [dragActive, setDragActive] = useState(false);
  const [uploadingSkill, setUploadingSkill] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const skillFileInputRef = useRef<HTMLInputElement | null>(null);

  // Draft state
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<SubmitDraft | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [showReuploadNote, setShowReuploadNote] = useState(false);

  // Accessible confirmation modal state (Esc closes & returns focus)
  const [confirmModal, setConfirmModal] = useState<
    "discard" | "overwriteImport" | null
  >(null);
  const [pendingImport, setPendingImport] =
    useState<PendingImportPayload | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const modalCancelRef = useRef<HTMLButtonElement | null>(null);

  // Validation & submission state
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSlug, setSubmittedSlug] = useState<string | null>(null);

  const titleRef = useRef<HTMLInputElement | null>(null);
  const categoryRef = useRef<HTMLSelectElement | null>(null);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const instructionsRef = useRef<HTMLTextAreaElement | null>(null);
  const sourceUrlRef = useRef<HTMLInputElement | null>(null);
  const rightToShareRef = useRef<HTMLInputElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const inferredAuthor =
    profile?.name?.trim() ||
    (user?.user_metadata?.full_name as string | undefined)?.trim() ||
    (user?.user_metadata?.name as string | undefined)?.trim() ||
    "";

  const hasContent = Boolean(
    title.trim() ||
      category ||
      description.trim() ||
      instructions.trim() ||
      exampleOutput.trim() ||
      tagsText.trim() ||
      sourceUrl.trim() ||
      license.trim() ||
      selectedAgents.length > 0 ||
      supportingFiles.length > 0
  );

  // Empty fields eligible for AI auto-fill suggestions
  const emptySuggestableFields: SuggestableField[] = [];
  if (!title.trim()) emptySuggestableFields.push("title");
  if (!category) emptySuggestableFields.push("category");
  if (!description.trim()) emptySuggestableFields.push("description");
  if (!tagsText.trim()) emptySuggestableFields.push("tags");
  if (!instructions.trim()) emptySuggestableFields.push("instructions");
  if (!exampleOutput.trim()) emptySuggestableFields.push("exampleOutput");

  const hasAiContext = Boolean(
    instructions.trim().length >= 20 ||
      title.trim().length >= 3 ||
      description.trim().length >= 10
  );

  const canSuggestWithAi =
    emptySuggestableFields.length > 0 && hasAiContext && !suggestingAi;

  // Defer draft detection to avoid sync setState inside effect
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = loadSubmitDraft();
      if (saved) {
        const meaningful = Boolean(
          saved.title?.trim() ||
            saved.description?.trim() ||
            saved.instructions?.trim() ||
            saved.supportingFiles?.length
        );
        if (meaningful) {
          setPendingDraft(saved);
          setDraftSavedAt(saved.savedAt ?? null);
        }
      }
      setDraftHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Debounced autosave
  useEffect(() => {
    if (!draftHydrated || pendingDraft || submittedSlug) return;
    const timer = window.setTimeout(() => {
      if (!hasContent) return;
      const savedAt = Date.now();
      const ok = saveSubmitDraft({
        version: 1,
        savedAt,
        mode: flow === "manual" ? "paste" : "upload",
        flow: flow === "choose" ? "manual" : flow,
        step,
        uploadedFileName,
        title,
        category,
        description,
        tagsText,
        instructions,
        exampleOutput,
        sourceUrl,
        license,
        authorName,
        selectedAgents,
        showOtherAgent,
        otherAgentsText,
        supportingFiles,
        hadUploadedFiles:
          showReuploadNote ||
          supportingFiles.some(
            (f) => f.source === "uploaded" || f.kind === "binary"
          ),
      });
      if (ok) setDraftSavedAt(savedAt);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    draftHydrated,
    pendingDraft,
    submittedSlug,
    hasContent,
    showReuploadNote,
    flow,
    step,
    uploadedFileName,
    title,
    category,
    description,
    tagsText,
    instructions,
    exampleOutput,
    sourceUrl,
    license,
    authorName,
    selectedAgents,
    showOtherAgent,
    otherAgentsText,
    supportingFiles,
  ]);

  // Modal Escape handling & focus management
  useEffect(() => {
    if (!confirmModal) return;
    const timer = window.setTimeout(() => modalCancelRef.current?.focus(), 0);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setConfirmModal(null);
        setPendingImport(null);
        lastTriggerRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [confirmModal]);

  function triggerFlash(flags: Partial<FilledFlags>) {
    setFilledFlags({ ...EMPTY_FILLED, ...flags });
    setAutofillPulse((n) => n + 1);
    setIsFlashing(true);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setIsFlashing(false);
    }, 1250);
  }

  function goToStep(next: StepNum) {
    setFormError(null);
    setStep(next);
    setMaxVisitedStep((prev) => (next > prev ? next : prev));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openModal(
    kind: "discard" | "overwriteImport",
    triggerEl?: HTMLElement | null
  ) {
    lastTriggerRef.current =
      triggerEl ?? (document.activeElement as HTMLElement | null);
    setConfirmModal(kind);
  }

  function closeModal() {
    setConfirmModal(null);
    setPendingImport(null);
    window.setTimeout(() => lastTriggerRef.current?.focus(), 0);
  }

  function applyDraft(saved: SubmitDraft) {
    const resolvedFlow: SubmitFlow =
      saved.flow === "auto" || saved.flow === "manual"
        ? saved.flow
        : saved.mode === "paste"
          ? "manual"
          : "auto";
    const hasSavedBody = Boolean(
      saved.title?.trim() ||
        saved.description?.trim() ||
        saved.instructions?.trim()
    );
    const resolvedStep: StepNum =
      saved.step === 1 || saved.step === 2 || saved.step === 3
        ? saved.step
        : resolvedFlow === "auto"
          ? saved.autoStep === 2 || hasSavedBody
            ? 2
            : 1
          : 1;

    setFlow(resolvedFlow);
    setStep(resolvedStep);
    setMaxVisitedStep(hasSavedBody ? 3 : resolvedStep);
    setUploadedFileName(saved.uploadedFileName ?? null);
    setTitle(saved.title ?? "");
    setCategory(
      SKILL_CATEGORIES.includes(saved.category as SkillCategory)
        ? (saved.category as SkillCategory)
        : ""
    );
    setDescription(saved.description ?? "");
    setTagsText(saved.tagsText ?? "");
    setInstructions(saved.instructions ?? "");
    setExampleOutput(saved.exampleOutput ?? "");
    setSourceUrl(saved.sourceUrl ?? "");
    setLicense(saved.license ?? "");
    setAuthorName(saved.authorName ?? "");
    setSelectedAgents(
      Array.isArray(saved.selectedAgents)
        ? (saved.selectedAgents as AgentSelection[])
        : []
    );
    setShowOtherAgent(Boolean(saved.showOtherAgent));
    setOtherAgentsText(saved.otherAgentsText ?? "");
    setSupportingFiles(
      Array.isArray(saved.supportingFiles) ? saved.supportingFiles : []
    );
    setShowReuploadNote(Boolean(saved.hadUploadedFiles));
    setDraftSavedAt(saved.savedAt ?? null);
    setPendingDraft(null);
    setAiUndo(null);
    setAiError(null);
    setAnnouncement("Draft restored.");
  }

  function discardDraftConfirmed() {
    clearSubmitDraft();
    setFlow("choose");
    setStep(1);
    setMaxVisitedStep(1);
    setUploadedFileName(null);
    setFilledFlags(EMPTY_FILLED);
    setIsFlashing(false);
    setAiUndo(null);
    setAiError(null);
    setTitle("");
    setCategory("");
    setDescription("");
    setTagsText("");
    setInstructions("");
    setExampleOutput("");
    setSourceUrl("");
    setLicense("");
    setAuthorName("");
    setSelectedAgents([]);
    setShowOtherAgent(false);
    setOtherAgentsText("");
    setRightToShare(false);
    setPreviewFile(null);
    setPreviewDataUrl(null);
    setSupportingFiles([]);
    setViewingFilePath(null);
    setFieldErrors({});
    setFormError(null);
    setDraftSavedAt(null);
    setPendingDraft(null);
    setShowReuploadNote(false);
    setAnnouncement("Draft discarded.");
    closeModal();
  }

  function applyImportedSkill(payload: PendingImportPayload) {
    setTitle(payload.title);
    setDescription(payload.description);
    setInstructions(payload.instructions);
    setExampleOutput(payload.exampleOutput);
    setSupportingFiles(payload.supportingFiles);
    setViewingFilePath(payload.supportingFiles[0]?.path ?? null);
    setUploadedFileName(payload.sourceLabel);
    setFieldErrors({});
    setAiUndo(null);
    setAiError(null);
    setFormError(
      payload.skippedFiles.length > 0
        ? `Skipped disallowed or unsafe files: ${payload.skippedFiles.slice(0, 4).join(", ")}.`
        : null
    );

    // Move straight to Step 2 (Details) — upload dropzone vanishes cleanly
    setFlow("auto");
    setStep(2);
    setMaxVisitedStep(3);

    triggerFlash({
      title: Boolean(payload.title.trim()),
      description: Boolean(payload.description.trim()),
      instructions: Boolean(payload.instructions.trim()),
      exampleOutput: Boolean(payload.exampleOutput.trim()),
    });

    setAnnouncement(
      `Imported ${payload.sourceLabel}. Details filled automatically.`
    );
    closeModal();
  }

  async function processSkillUpload(file: File | null) {
    if (!file) return;
    setFormError(null);
    setUploadingSkill(true);
    setAnnouncement(`Reading ${file.name}…`);

    try {
      if (file.size > MAX_TOTAL_IMPORT_BYTES) {
        throw new Error(
          `File is too large (max ${(MAX_TOTAL_IMPORT_BYTES / (1024 * 1024)).toFixed(1)} MB).`
        );
      }

      const lower = file.name.toLowerCase();
      let payload: PendingImportPayload;

      if (lower.endsWith(".zip") || lower.endsWith(".skill")) {
        const buffer = await file.arrayBuffer();
        const bundle = await readSkillZipBytes(buffer);
        const parsed = parseImportedSkillMd(bundle.skillMd);
        const nextTitle = parsed.name
          ? titleFromSlug(parsed.name)
          : bundle.folderName
            ? titleFromSlug(bundle.folderName)
            : "";

        payload = {
          title: nextTitle,
          description: parsed.description.slice(0, 300),
          instructions: bundle.skillMd,
          exampleOutput: parsed.expectedOutput,
          supportingFiles: bundle.supportingFiles.map((f) => ({
            ...f,
            source: "uploaded",
          })),
          sourceLabel: file.name,
          skippedFiles: bundle.skippedFiles,
        };
      } else if (lower.endsWith(".md") || lower.endsWith(".txt")) {
        const text = (await file.text()).replace(/\r\n/g, "\n");
        const parsed = parseImportedSkillMd(text);
        payload = {
          title: parsed.name ? titleFromSlug(parsed.name) : "",
          description: parsed.description.slice(0, 300),
          instructions: text,
          exampleOutput: parsed.expectedOutput,
          supportingFiles: [],
          sourceLabel: file.name,
          skippedFiles: [],
        };
      } else {
        throw new Error(
          "Unsupported file type. Upload a SKILL.md, .zip, or .skill file."
        );
      }

      const hasExistingTypedContent = Boolean(
        title.trim() || description.trim() || instructions.trim()
      );
      if (hasExistingTypedContent) {
        setPendingImport(payload);
        openModal("overwriteImport", skillFileInputRef.current);
      } else {
        applyImportedSkill(payload);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "No SKILL.md found. Add it to the top of your folder and upload again.";
      setFormError(msg);
      setAnnouncement(msg);
    } finally {
      setUploadingSkill(false);
    }
  }

  async function handleSuggestEmptyFields() {
    if (emptySuggestableFields.length === 0 || !hasAiContext) return;
    setAiError(null);
    setSuggestingAi(true);
    setAnnouncement("Suggesting content for empty fields with AI…");

    const prevSnapshot: AiUndoSnapshot["prev"] = {
      title,
      category,
      description,
      exampleOutput,
      tagsText,
      instructions,
    };

    try {
      const res = await fetch("/api/submissions/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emptyFields: emptySuggestableFields,
          title,
          category,
          description,
          instructions,
          exampleOutput,
          tagsText,
          sourceUrl,
          supportingFileNames: supportingFiles.map((f) => f.path),
        }),
      });

      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        suggestions?: Partial<{
          title: string;
          category: SkillCategory;
          description: string;
          exampleOutput: string;
          tags: string[];
          instructions: string;
        }>;
      };

      if (!res.ok || !payload.ok || !payload.suggestions) {
        throw new Error(
          payload.error || "Could not suggest fields right now."
        );
      }

      const s = payload.suggestions;
      const applied: SuggestableField[] = [];
      const flash: Partial<FilledFlags> = {};

      if (s.title && !title.trim()) {
        setTitle(s.title);
        setFieldErrors((p) => ({ ...p, title: undefined }));
        applied.push("title");
        flash.title = true;
      }
      if (s.category && !category) {
        setCategory(s.category);
        setFieldErrors((p) => ({ ...p, category: undefined }));
        applied.push("category");
        flash.category = true;
      }
      if (s.description && !description.trim()) {
        setDescription(s.description);
        setFieldErrors((p) => ({ ...p, description: undefined }));
        applied.push("description");
        flash.description = true;
      }
      if (s.tags?.length && !tagsText.trim()) {
        setTagsText(s.tags.join(", "));
        applied.push("tags");
        flash.tags = true;
      }
      if (s.instructions && !instructions.trim()) {
        setInstructions(s.instructions);
        setFieldErrors((p) => ({ ...p, instructions: undefined }));
        applied.push("instructions");
        flash.instructions = true;
      }
      if (s.exampleOutput && !exampleOutput.trim()) {
        setExampleOutput(s.exampleOutput);
        applied.push("exampleOutput");
        flash.exampleOutput = true;
      }

      if (applied.length === 0) {
        setAiError("No new suggestions returned. Try adding more detail first.");
      } else {
        setAiUndo({ fields: applied, prev: prevSnapshot });
        triggerFlash(flash);
        setAnnouncement(
          `AI filled ${applied.map((f) => FIELD_LABELS[f]).join(", ")}.`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not suggest fields right now.";
      setAiError(msg);
      setAnnouncement(msg);
    } finally {
      setSuggestingAi(false);
    }
  }

  function handleUndoAiSuggestions() {
    if (!aiUndo) return;
    const { fields, prev } = aiUndo;
    if (fields.includes("title") && prev.title !== undefined)
      setTitle(prev.title);
    if (fields.includes("category") && prev.category !== undefined)
      setCategory(prev.category);
    if (fields.includes("description") && prev.description !== undefined)
      setDescription(prev.description);
    if (fields.includes("tags") && prev.tagsText !== undefined)
      setTagsText(prev.tagsText);
    if (fields.includes("instructions") && prev.instructions !== undefined)
      setInstructions(prev.instructions);
    if (fields.includes("exampleOutput") && prev.exampleOutput !== undefined)
      setExampleOutput(prev.exampleOutput);
    setAiUndo(null);
    setAnnouncement("Reverted AI suggestions.");
  }

  function toggleAgent(agent: AgentSelection) {
    setSelectedAgents((prev) => {
      if (agent === "Not sure / untested") {
        return prev.includes(agent) ? [] : ["Not sure / untested"];
      }
      const withoutUnsure = prev.filter((a) => a !== "Not sure / untested");
      return withoutUnsure.includes(agent)
        ? withoutUnsure.filter((a) => a !== agent)
        : [...withoutUnsure, agent];
    });
  }

  function handleImageChange(file: File | null) {
    setFieldErrors((prev) => ({ ...prev, previewImage: undefined }));
    if (!file) {
      setPreviewFile(null);
      setPreviewDataUrl(null);
      return;
    }
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setFieldErrors((prev) => ({
        ...prev,
        previewImage: "Please upload a PNG, JPG, or WebP image.",
      }));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFieldErrors((prev) => ({
        ...prev,
        previewImage: "Cover image must be 2 MB or smaller.",
      }));
      return;
    }
    setPreviewFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreviewDataUrl(String(reader.result));
    reader.readAsDataURL(file);
  }

  function handleEditSupportingText(path: string, nextContent: string) {
    setSupportingFiles((prev) =>
      prev.map((f) =>
        f.path === path && f.kind === "text"
          ? {
              ...f,
              content: nextContent,
              size: new TextEncoder().encode(nextContent).byteLength,
            }
          : f
      )
    );
  }

  function validateDetailsFields(): FieldErrors {
    const errors: FieldErrors = {};
    const t = title.trim();
    const d = description.trim();
    if (t.length < 3 || t.length > 100) {
      errors.title = "Enter a title between 3 and 100 characters.";
    }
    if (!category) {
      errors.category = "Choose a category for your skill.";
    }
    if (d.length < 10 || d.length > 300) {
      errors.description =
        "Enter a short summary between 10 and 300 characters.";
    }
    return errors;
  }

  function validateForm(): FieldErrors {
    const errors = validateDetailsFields();
    const i = instructions.trim();
    const src = sourceUrl.trim();

    if (i.length < 20) {
      errors.instructions =
        "Add SKILL.md instructions (at least 20 characters).";
    }
    if (src) {
      try {
        const parsed = new URL(src);
        if (parsed.protocol !== "https:") {
          errors.sourceUrl = "URL must start with https://.";
        }
      } catch {
        errors.sourceUrl = "Enter a valid https:// URL.";
      }
    }
    if (!rightToShare) {
      errors.rightToShare =
        "Confirm that you have the right to share this skill.";
    }
    return errors;
  }

  function focusFirstError(errors: FieldErrors) {
    if (errors.title) return titleRef.current?.focus();
    if (errors.category) return categoryRef.current?.focus();
    if (errors.description) return descriptionRef.current?.focus();
    if (errors.instructions) return instructionsRef.current?.focus();
    if (errors.sourceUrl) return sourceUrlRef.current?.focus();
    if (errors.rightToShare) return rightToShareRef.current?.focus();
  }

  function handleNextStep() {
    if (flow === "manual" && step === 1) {
      const detailsErrors = validateDetailsFields();
      setFieldErrors((prev) => ({ ...prev, ...detailsErrors }));
      if (Object.keys(detailsErrors).length > 0) {
        setFormError("Please complete the required details below.");
        window.setTimeout(() => focusFirstError(detailsErrors), 0);
        return;
      }
      goToStep(2);
      return;
    }

    if (flow === "manual" && step === 2) {
      if (instructions.trim().length < 20) {
        const err = {
          instructions: "Add SKILL.md instructions (at least 20 characters).",
        };
        setFieldErrors((prev) => ({ ...prev, ...err }));
        setFormError("Please add SKILL.md instructions before continuing.");
        window.setTimeout(() => instructionsRef.current?.focus(), 0);
        return;
      }
      goToStep(3);
      return;
    }

    if (flow === "auto" && step === 2) {
      const detailsErrors = validateDetailsFields();
      setFieldErrors((prev) => ({ ...prev, ...detailsErrors }));
      if (Object.keys(detailsErrors).length > 0) {
        setFormError("Please complete the required details below.");
        window.setTimeout(() => focusFirstError(detailsErrors), 0);
        return;
      }
      goToStep(3);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) {
      openAuthDialog("/submit");
      return;
    }

    const errors = validateForm();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      // Jump directly to the step containing the first error
      if (errors.title || errors.category || errors.description) {
        setStep(flow === "auto" ? 2 : 1);
      } else if (errors.instructions) {
        setStep(flow === "auto" ? 3 : 2);
      } else {
        setStep(3);
      }
      setFormError("Please fix the highlighted fields below.");
      setAnnouncement("Form has validation errors. Focusing first error.");
      window.setTimeout(() => focusFirstError(errors), 240);
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      let uploadedPreviewUrl: string | undefined;

      if (previewFile) {
        const supabase = createClient();
        const ext = previewFile.name.split(".").pop()?.toLowerCase() || "png";
        const path = `${user.id}/${Date.now()}.${ext}`;
        const { error: uploadError } = await supabase.storage
          .from("skill-previews")
          .upload(path, previewFile, {
            cacheControl: "3600",
            upsert: false,
          });
        if (uploadError) {
          throw new Error(
            `Image upload failed: ${uploadError.message}. Run the 0003_submissions_storage.sql migration in Supabase.`
          );
        }
        const { data: publicUrlData } = supabase.storage
          .from("skill-previews")
          .getPublicUrl(path);
        uploadedPreviewUrl = publicUrlData.publicUrl;
      }

      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const customAgents = showOtherAgent
        ? otherAgentsText
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean)
        : [];
      const compatibleTools = Array.from(
        new Set([...selectedAgents, ...customAgents])
      );

      const bundlePayload = supportingFiles
        .filter((f) => f.path !== "SKILL.md")
        .slice(0, MAX_BUNDLE_FILES)
        .map((f) => ({
          path: f.path,
          kind: f.kind,
          mimeType: f.mimeType,
          size: f.size,
          ...(f.kind === "text"
            ? { content: f.content ?? "" }
            : { dataBase64: f.dataBase64 }),
        }));

      const res = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          tags,
          instructions: instructions.trim(),
          example_output: exampleOutput.trim() || undefined,
          source_url: sourceUrl.trim() || undefined,
          license: license.trim() || undefined,
          author_name: authorName.trim() || inferredAuthor || undefined,
          compatible_tools: compatibleTools,
          preview_url: uploadedPreviewUrl,
          bundle_files: bundlePayload,
          right_to_share: true,
        }),
      });

      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        skill?: { slug: string };
      };

      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || "Could not submit skill.");
      }

      clearSubmitDraft();
      setDraftSavedAt(null);
      setSubmittedSlug(payload.skill?.slug ?? "submitted");
      setAnnouncement(
        "Submitted for review. It will appear in the gallery once approved."
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit skill.";
      setFormError(msg);
      setAnnouncement(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function flashClass(field: keyof FilledFlags) {
    return isFlashing && filledFlags[field] ? "autofill-flash" : "";
  }

  function fieldMotionProps(index: number) {
    if (autofillPulse === 0) return {};
    return {
      initial: { opacity: 0, y: 6 },
      animate: { opacity: 1, y: 0 },
      transition: {
        duration: 0.24,
        delay: Math.min(index * 0.04, 0.18),
        ease: EASE_OUT,
      },
    };
  }

  const pageHeader = (
    <div className="space-y-4">
      {flow !== "choose" && !submittedSlug && (
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setFlow("choose");
          }}
          className="pressable inline-flex items-center gap-1 rounded-full text-[13px] font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Change option</span>
        </button>
      )}
      <div>
        <h1 className="text-[24px] font-medium tracking-tight text-foreground sm:text-[26px]">
          Submit a skill
        </h1>
        <p className="mt-1.5 max-w-[66ch] text-[14.5px] leading-relaxed text-muted">
          Share reusable instructions for AI agents. Every submission is
          reviewed before appearing in the public gallery.
        </p>
      </div>
    </div>
  );

  if (authLoading) {
    return (
      <div className="space-y-7">
        {pageHeader}
        <div className="grid max-w-4xl grid-cols-1 gap-4 sm:grid-cols-2">
          <Skeleton className="h-44 w-full rounded-[16px]" />
          <Skeleton className="h-44 w-full rounded-[16px]" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-7">
        {pageHeader}
        <div className="max-w-2xl rounded-[12px] border border-border bg-surface px-6 py-14 text-center">
          <h2 className="text-[18px] font-medium text-foreground">
            Sign in to submit a skill
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-[14px] text-muted">
            Submitted skills stay private until an admin reviews and approves
            them.
          </p>
          <button
            type="button"
            onClick={() => openAuthDialog("/submit")}
            className="btn-primary mt-5 inline-flex min-h-[44px] items-center px-5 py-2 text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Log in
          </button>
        </div>
      </div>
    );
  }

  if (submittedSlug) {
    return (
      <div className="space-y-7">
        {pageHeader}
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: EASE_OUT }}
          className="max-w-2xl rounded-[12px] border border-border bg-surface/60 px-6 py-12 text-center"
        >
          <CheckCircle2
            size={36}
            strokeWidth={1.75}
            className="mx-auto text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          <h2 className="mt-4 text-[19px] font-medium text-foreground">
            Submitted for review
          </h2>
          <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">
            Submitted for review. It will appear in the gallery once approved.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/library"
              className="btn-primary inline-flex min-h-[44px] items-center px-4 py-2 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              View my submissions
            </Link>
            <button
              type="button"
              onClick={() => {
                setSubmittedSlug(null);
                discardDraftConfirmed();
              }}
              className="btn-secondary inline-flex min-h-[44px] items-center px-4 py-2 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Submit another
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const viewedFile = viewingFilePath
    ? supportingFiles.find((f) => f.path === viewingFilePath) ?? null
    : null;

  const stepsMeta: { num: StepNum; label: string }[] =
    flow === "auto"
      ? [
          { num: 1, label: "Upload" },
          { num: 2, label: "Details" },
          { num: 3, label: "Content & publish" },
        ]
      : [
          { num: 1, label: "Details" },
          { num: 2, label: "Content" },
          { num: 3, label: "Publishing" },
        ];

  const isDetailsStep =
    (flow === "manual" && step === 1) || (flow === "auto" && step === 2);
  const isContentStep =
    (flow === "manual" && step === 2) || (flow === "auto" && step === 3);
  const isPublishingStep = step === 3;

  // Compact reusable Details section (ALWAYS above Instructions!)
  const detailsSection = (
    <section className="space-y-6" aria-labelledby="submit-sec-details">
      <div>
        <h2
          id="submit-sec-details"
          className="text-[16px] font-semibold tracking-tight text-foreground"
        >
          Details
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Help people discover what this skill does and which agents it works
          with.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <motion.div className="space-y-1.5" {...fieldMotionProps(0)}>
          <label
            htmlFor="submit-title"
            className="block text-[13px] font-medium text-foreground"
          >
            Title <span className="text-red-600 dark:text-red-400">*</span>
          </label>
          <input
            ref={titleRef}
            id="submit-title"
            type="text"
            required
            minLength={3}
            maxLength={100}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={fieldErrors.title ? "err-title" : undefined}
            placeholder="e.g. Focused PR Reviewer"
            className={`${
              fieldErrors.title ? INPUT_ERROR_CLASS : INPUT_CLASS
            } ${flashClass("title")}`}
          />
          {fieldErrors.title && (
            <p
              id="err-title"
              role="alert"
              className="text-[12.5px] text-red-600 dark:text-red-400"
            >
              {fieldErrors.title}
            </p>
          )}
        </motion.div>

        <motion.div className="space-y-1.5" {...fieldMotionProps(1)}>
          <label
            htmlFor="submit-category"
            className="block text-[13px] font-medium text-foreground"
          >
            Category <span className="text-red-600 dark:text-red-400">*</span>
          </label>
          <select
            ref={categoryRef}
            id="submit-category"
            required
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as SkillCategory | "");
              if (fieldErrors.category) {
                setFieldErrors((prev) => ({ ...prev, category: undefined }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.category)}
            aria-describedby={fieldErrors.category ? "err-category" : undefined}
            className={`${
              fieldErrors.category ? INPUT_ERROR_CLASS : INPUT_CLASS
            } ${flashClass("category")}`}
          >
            <option value="">Select a category…</option>
            {SKILL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          {fieldErrors.category && (
            <p
              id="err-category"
              role="alert"
              className="text-[12.5px] text-red-600 dark:text-red-400"
            >
              {fieldErrors.category}
            </p>
          )}
        </motion.div>
      </div>

      <motion.div className="space-y-1.5" {...fieldMotionProps(2)}>
        <label
          htmlFor="submit-description"
          className="block text-[13px] font-medium text-foreground"
        >
          Short summary{" "}
          <span className="text-red-600 dark:text-red-400">*</span>
        </label>
        <textarea
          ref={descriptionRef}
          id="submit-description"
          required
          minLength={10}
          maxLength={300}
          rows={3}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (fieldErrors.description) {
              setFieldErrors((prev) => ({ ...prev, description: undefined }));
            }
          }}
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={
            fieldErrors.description ? "err-description" : "hint-description"
          }
          placeholder="One or two sentences explaining what this skill does and when to use it."
          className={`${
            fieldErrors.description ? INPUT_ERROR_CLASS : INPUT_CLASS
          } ${flashClass("description")}`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          {fieldErrors.description ? (
            <p
              id="err-description"
              role="alert"
              className="text-red-600 dark:text-red-400"
            >
              {fieldErrors.description}
            </p>
          ) : (
            <p id="hint-description" className="text-muted">
              Shown on gallery cards and search results.
            </p>
          )}
          <span className="font-mono text-muted">{description.length}/300</span>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <fieldset className="space-y-2.5">
          <legend className="text-[13px] font-medium text-foreground">
            Compatible AI agents{" "}
            <span className="font-normal text-muted">(optional)</span>
          </legend>
          <p className="text-[12px] text-muted">
            Select only the agents you tested, or &ldquo;Not sure /
            untested&rdquo;.
          </p>
          <div className="flex flex-wrap gap-2">
            {SUPPORTED_AGENTS.map((agent) => {
              const active = selectedAgents.includes(agent);
              return (
                <label
                  key={agent}
                  className={`pressable inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-input-border bg-background text-foreground hover:bg-surface"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleAgent(agent)}
                    className="sr-only"
                  />
                  {active ? (
                    <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                  ) : (
                    <AgentIcon agent={agent} size={13} />
                  )}
                  <span>{agent}</span>
                </label>
              );
            })}

            <label
              className={`pressable inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${
                selectedAgents.includes("Not sure / untested")
                  ? "border-foreground bg-foreground text-background"
                  : "border-input-border bg-background text-foreground hover:bg-surface"
              }`}
            >
              <input
                type="checkbox"
                checked={selectedAgents.includes("Not sure / untested")}
                onChange={() => toggleAgent("Not sure / untested")}
                className="sr-only"
              />
              {selectedAgents.includes("Not sure / untested") && (
                <Check size={13} strokeWidth={2.5} aria-hidden="true" />
              )}
              <span>Not sure / untested</span>
            </label>

            <button
              type="button"
              onClick={() => setShowOtherAgent((prev) => !prev)}
              aria-pressed={showOtherAgent}
              className={`pressable inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                showOtherAgent
                  ? "border-foreground bg-foreground text-background"
                  : "border-input-border bg-background text-foreground hover:bg-surface"
              }`}
            >
              {showOtherAgent && (
                <Check size={13} strokeWidth={2.5} aria-hidden="true" />
              )}
              <span>+ Other</span>
            </button>
          </div>
          {showOtherAgent && (
            <div className="space-y-1 pt-1">
              <label
                htmlFor="submit-other-agents"
                className="block text-[12px] font-medium text-foreground"
              >
                Other agents (comma-separated)
              </label>
              <input
                id="submit-other-agents"
                type="text"
                value={otherAgentsText}
                onChange={(e) => setOtherAgentsText(e.target.value)}
                placeholder="e.g. ChatGPT, Perplexity"
                className={INPUT_CLASS}
              />
            </div>
          )}
        </fieldset>

        <motion.div className="space-y-1.5" {...fieldMotionProps(3)}>
          <label
            htmlFor="submit-tags"
            className="block text-[13px] font-medium text-foreground"
          >
            Tags{" "}
            <span className="font-normal text-muted">
              (optional, comma-separated)
            </span>
          </label>
          <input
            id="submit-tags"
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="review, git, refactor"
            className={`${INPUT_CLASS} ${flashClass("tags")}`}
          />
          <p className="text-[12px] text-muted">
            Add 3–5 keywords to improve search visibility.
          </p>
        </motion.div>
      </div>
    </section>
  );

  // Compact reusable Content section (Instructions + Example + Supporting files)
  const contentSection = (
    <section className="space-y-5" aria-labelledby="submit-sec-content">
      <div>
        <h2
          id="submit-sec-content"
          className="text-[16px] font-semibold tracking-tight text-foreground"
        >
          Skill content
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">
          The Markdown instructions agents will follow, plus any optional
          supporting files.
        </p>
      </div>

      <motion.div className="space-y-1.5" {...fieldMotionProps(0)}>
        <label
          htmlFor="submit-instructions"
          className="block text-[13px] font-medium text-foreground"
        >
          Instructions (SKILL.md){" "}
          <span className="text-red-600 dark:text-red-400">*</span>
        </label>
        <textarea
          ref={instructionsRef}
          id="submit-instructions"
          required
          rows={10}
          value={instructions}
          onChange={(e) => {
            setInstructions(e.target.value);
            if (fieldErrors.instructions) {
              setFieldErrors((prev) => ({
                ...prev,
                instructions: undefined,
              }));
            }
          }}
          aria-invalid={Boolean(fieldErrors.instructions)}
          aria-describedby={
            fieldErrors.instructions ? "err-instructions" : "hint-instructions"
          }
          placeholder="Paste the Markdown instructions for the skill…"
          className={`${
            fieldErrors.instructions ? INPUT_ERROR_CLASS : INPUT_CLASS
          } ${flashClass("instructions")} font-mono text-[13px] leading-relaxed`}
        />
        {fieldErrors.instructions ? (
          <p
            id="err-instructions"
            role="alert"
            className="text-[12.5px] text-red-600 dark:text-red-400"
          >
            {fieldErrors.instructions}
          </p>
        ) : (
          <p id="hint-instructions" className="text-[12px] text-muted">
            Keep instructions clear and actionable (minimum 20 characters).
          </p>
        )}
      </motion.div>

      <motion.div className="space-y-1.5" {...fieldMotionProps(1)}>
        <label
          htmlFor="submit-example-output"
          className="block text-[13px] font-medium text-foreground"
        >
          Example output{" "}
          <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id="submit-example-output"
          rows={3}
          value={exampleOutput}
          onChange={(e) => setExampleOutput(e.target.value)}
          placeholder="Show a short example of what the agent produces."
          className={`${INPUT_CLASS} ${flashClass("exampleOutput")}`}
        />
      </motion.div>

      <div className="space-y-3 pt-1">
        <SupportingFilesManager
          files={supportingFiles}
          onChange={(next) => {
            setSupportingFiles(next);
            if (
              viewingFilePath &&
              !next.some((f) => f.path === viewingFilePath)
            ) {
              setViewingFilePath(null);
            }
          }}
          onSelectPreview={(path) => setViewingFilePath(path)}
        />

        {viewedFile && (
          <div className="overflow-hidden rounded-[12px] border border-input-border bg-background">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-surface/60 px-3.5 py-2 font-mono text-[12px]">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                {viewedFile.path.startsWith("scripts/") ? (
                  <FileCode2
                    size={13}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <FileText size={13} className="shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">{viewedFile.path}</span>
              </span>
              <button
                type="button"
                onClick={() => setViewingFilePath(null)}
                className="min-h-[32px] rounded-[7px] px-2 text-[11.5px] text-muted hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Close
              </button>
            </div>
            {viewedFile.kind === "binary" ? (
              <p className="p-4 text-[13px] text-muted">
                Binary asset ({viewedFile.mimeType},{" "}
                {formatBytes(viewedFile.size)}). Stored privately in Supabase
                Storage until approved.
              </p>
            ) : (
              <textarea
                aria-label={`Edit ${viewedFile.path}`}
                rows={8}
                spellCheck={false}
                value={viewedFile.content ?? ""}
                onChange={(e) =>
                  handleEditSupportingText(viewedFile.path, e.target.value)
                }
                className="w-full resize-y bg-background p-3.5 font-mono text-[12.5px] leading-relaxed text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
              />
            )}
          </div>
        )}
      </div>
    </section>
  );

  // Compact reusable Publishing section
  const publishingSection = (
    <section
      className={`space-y-5 ${
        flow === "auto" ? "border-t border-border pt-7" : ""
      }`}
      aria-labelledby="submit-sec-publishing"
    >
      <div>
        <h2
          id="submit-sec-publishing"
          className="text-[16px] font-semibold tracking-tight text-foreground"
        >
          Publishing
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">
          Add optional attribution, links, and a cover image before submitting.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="submit-source-url"
            className="block text-[13px] font-medium text-foreground"
          >
            GitHub repo / Source URL{" "}
            <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            ref={sourceUrlRef}
            id="submit-source-url"
            type="url"
            value={sourceUrl}
            onChange={(e) => {
              setSourceUrl(e.target.value);
              if (fieldErrors.sourceUrl) {
                setFieldErrors((prev) => ({ ...prev, sourceUrl: undefined }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.sourceUrl)}
            aria-describedby={
              fieldErrors.sourceUrl ? "err-source-url" : "hint-source-url"
            }
            placeholder="https://github.com/owner/repo"
            className={fieldErrors.sourceUrl ? INPUT_ERROR_CLASS : INPUT_CLASS}
          />
          {fieldErrors.sourceUrl ? (
            <p
              id="err-source-url"
              role="alert"
              className="text-[12.5px] text-red-600 dark:text-red-400"
            >
              {fieldErrors.sourceUrl}
            </p>
          ) : (
            <p id="hint-source-url" className="text-[12px] text-muted">
              Optional link to the skill&apos;s GitHub repository or homepage.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="submit-license"
            className="block text-[13px] font-medium text-foreground"
          >
            License <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="submit-license"
            type="text"
            list="submit-license-options"
            value={license}
            onChange={(e) => setLicense(e.target.value)}
            placeholder="Choose or type a license…"
            className={INPUT_CLASS}
          />
          <datalist id="submit-license-options">
            {LICENSE_OPTIONS.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="submit-author"
            className="block text-[13px] font-medium text-foreground"
          >
            Author <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="submit-author"
            type="text"
            maxLength={80}
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            placeholder={inferredAuthor || "Your name or GitHub handle"}
            className={INPUT_CLASS}
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium text-foreground">
            Cover image{" "}
            <span className="font-normal text-muted">
              (optional, max 2 MB)
            </span>
          </span>
          {previewDataUrl ? (
            <div className="relative inline-block overflow-hidden rounded-[12px] border border-input-border">
              <img
                src={previewDataUrl}
                alt="Uploaded cover preview"
                className="h-32 w-auto object-cover"
              />
              <button
                type="button"
                onClick={() => handleImageChange(null)}
                aria-label="Remove cover image"
                className="absolute top-2 right-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-background/95 text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <X size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-input-border bg-background px-4 py-2.5 text-[13.5px] text-foreground/85 transition-colors hover:bg-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
              <ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Choose PNG, JPG, or WebP</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleImageChange(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
          )}
          {fieldErrors.previewImage && (
            <p
              role="alert"
              className="text-[12.5px] text-red-600 dark:text-red-400"
            >
              {fieldErrors.previewImage}
            </p>
          )}
        </div>
      </div>

      {/* Required right-to-share checkbox */}
      <div className="space-y-1.5 pt-2">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            ref={rightToShareRef}
            id="submit-right-to-share"
            type="checkbox"
            required
            checked={rightToShare}
            onChange={(e) => {
              setRightToShare(e.target.checked);
              if (fieldErrors.rightToShare) {
                setFieldErrors((prev) => ({
                  ...prev,
                  rightToShare: undefined,
                }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.rightToShare)}
            aria-describedby={
              fieldErrors.rightToShare ? "err-right-to-share" : undefined
            }
            className="mt-0.5 h-5 w-5 shrink-0 rounded border border-input-border accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          <span className="text-[13.5px] leading-relaxed text-foreground">
            I have the right to share this{" "}
            <span className="text-red-600 dark:text-red-400">*</span>
            <span className="block text-[12.5px] text-muted">
              Submissions stay private until an admin reviews and approves them.
            </span>
          </span>
        </label>
        {fieldErrors.rightToShare && (
          <p
            id="err-right-to-share"
            role="alert"
            className="pl-8 text-[12.5px] text-red-600 dark:text-red-400"
          >
            {fieldErrors.rightToShare}
          </p>
        )}
      </div>

      {supportingFiles.some((f) => f.path.startsWith("scripts/")) && (
        <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px] text-amber-900 dark:text-amber-200">
          <ShieldAlert
            size={16}
            className="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <p>
            This submission includes files under{" "}
            <code className="font-mono">scripts/</code>. Scripts are never
            executed on the server — admins review their plain-text contents
            before approving.
          </p>
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-7">
      {/* Screen-reader live region */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      {/* Top back link (above title, matching Skill Detail page) + heading */}
      {pageHeader}

      {/* Resume saved draft banner */}
      {pendingDraft && (
        <div
          role="region"
          aria-label="Saved draft"
          className="flex max-w-4xl flex-col gap-3 rounded-[12px] border border-input-border bg-surface/60 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-0.5">
            <p className="text-[14px] font-medium text-foreground">
              You have a saved draft
              {pendingDraft.title?.trim()
                ? `: ${pendingDraft.title.trim()}`
                : ""}
            </p>
            <p className="text-[12.5px] text-muted">
              Continue where you left off or discard it.
              {pendingDraft.hadUploadedFiles
                ? " Uploaded files aren't kept in the draft and need re-adding."
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => applyDraft(pendingDraft)}
              className="btn-primary inline-flex min-h-[44px] items-center px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Continue draft
            </button>
            <button
              type="button"
              onClick={(e) => openModal("discard", e.currentTarget)}
              className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Discard</span>
            </button>
          </div>
        </div>
      )}

      {/* Reminder if resumed draft had uploaded files */}
      {showReuploadNote && !pendingDraft && (
        <div
          role="status"
          className="flex max-w-4xl items-start justify-between gap-3 rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px] text-amber-900 dark:text-amber-200"
        >
          <p>
            Uploaded files aren&apos;t kept in the draft — please re-add them
            before submitting.
          </p>
          <button
            type="button"
            onClick={() => setShowReuploadNote(false)}
            className="min-h-[32px] shrink-0 text-[12.5px] font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Dismiss
          </button>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {/* ── VIEW 1: Two-option chooser ──────────────────────────────── */}
        {flow === "choose" && (
          <motion.div
            key="choose"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="grid max-w-4xl grid-cols-1 gap-4 pt-1 sm:grid-cols-2"
          >
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setFlow("auto");
                setStep(1);
                setMaxVisitedStep(1);
              }}
              className="pressable group flex min-h-[184px] flex-col items-start justify-between rounded-[16px] border border-input-border bg-background p-6 text-left transition-colors hover:border-foreground/50 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-surface text-foreground">
                  <Upload size={19} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11.5px] font-medium text-muted">
                  3 steps
                </span>
              </div>
              <div className="mt-6 space-y-1.5">
                <h2 className="text-[16px] font-medium tracking-tight text-foreground">
                  Automatic drag-and-drop skill
                </h2>
                <p className="text-[13.5px] leading-relaxed text-muted">
                  Drop your SKILL.md, .zip or .skill file and we&apos;ll fill in
                  the details automatically.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                <span>Upload a file</span>
                <ArrowRight
                  size={14}
                  className="transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setFlow("manual");
                setStep(1);
                setMaxVisitedStep(1);
              }}
              className="pressable group flex min-h-[184px] flex-col items-start justify-between rounded-[16px] border border-input-border bg-background p-6 text-left transition-colors hover:border-foreground/50 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-surface text-foreground">
                  <FileText size={19} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11.5px] font-medium text-muted">
                  3 steps
                </span>
              </div>
              <div className="mt-6 space-y-1.5">
                <h2 className="text-[16px] font-medium tracking-tight text-foreground">
                  Manually upload
                </h2>
                <p className="text-[13.5px] leading-relaxed text-muted">
                  Fill out the title, summary, and instructions step by step,
                  with AI help for empty fields.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                <span>Fill out details</span>
                <ArrowRight
                  size={14}
                  className="transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </span>
            </button>
          </motion.div>
        )}

        {/* ── VIEW 2: Active 3-step Flow (Auto or Manual) ─────────────── */}
        {flow !== "choose" && (
          <motion.div
            key={`flow-${flow}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="space-y-6"
          >
            {/* Dedicated horizontal stepper bar (separate from top Change option link) */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <ol
                aria-label="Submission progress"
                className="flex flex-wrap items-center gap-2 sm:gap-3"
              >
                {stepsMeta.map((s, idx) => {
                  const isCurrent = step === s.num;
                  const isDone =
                    step > s.num || (flow === "auto" && s.num === 1 && uploadedFileName);
                  const canClick =
                    s.num <= maxVisitedStep &&
                    !(flow === "auto" && s.num === 1 && uploadedFileName);

                  return (
                    <li key={s.num} className="flex items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        disabled={!canClick}
                        onClick={() => canClick && goToStep(s.num)}
                        aria-current={isCurrent ? "step" : undefined}
                        className={`inline-flex min-h-[36px] items-center gap-2 rounded-full px-2.5 py-1 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                          isCurrent
                            ? "bg-surface font-semibold text-foreground"
                            : isDone
                              ? "font-medium text-muted hover:text-foreground"
                              : "cursor-default text-muted"
                        }`}
                      >
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                            isCurrent
                              ? "bg-foreground text-background"
                              : isDone
                                ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300"
                                : "border border-input-border text-muted"
                          }`}
                        >
                          {isDone && !isCurrent ? (
                            <Check
                              size={11}
                              strokeWidth={2.5}
                              aria-hidden="true"
                            />
                          ) : (
                            s.num
                          )}
                        </span>
                        <span>{s.label}</span>
                      </button>
                      {idx < stepsMeta.length - 1 && (
                        <span
                          className="h-px w-4 bg-border sm:w-6"
                          aria-hidden="true"
                        />
                      )}
                    </li>
                  );
                })}
              </ol>

              <div className="flex flex-wrap items-center gap-2.5">
                {draftSavedAt && hasContent && !pendingDraft && (
                  <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
                    <Check
                      size={13}
                      className="text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>Draft saved</span>
                  </span>
                )}
                {hasContent && !pendingDraft && (
                  <button
                    type="button"
                    onClick={(e) => openModal("discard", e.currentTarget)}
                    className="btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    <span>Discard</span>
                  </button>
                )}
              </div>
            </div>

            {/* Auto-fill context bar: uploaded filename + AI fill empty fields */}
            {!(flow === "auto" && step === 1) &&
              (uploadedFileName || canSuggestWithAi || aiUndo || aiError) && (
                <div className="flex flex-col gap-3 rounded-[12px] border border-border/80 bg-surface/45 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                    {flow === "auto" && uploadedFileName ? (
                      <>
                        <CheckCircle2
                          size={15}
                          className="shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                        <span>
                          Loaded from{" "}
                          <span className="font-mono font-medium text-foreground">
                            {uploadedFileName}
                          </span>
                        </span>
                      </>
                    ) : aiUndo ? (
                      <>
                        <Sparkles
                          size={14}
                          className="shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>
                          AI suggested{" "}
                          <span className="font-medium text-foreground">
                            {aiUndo.fields
                              .map((f) => FIELD_LABELS[f])
                              .join(", ")}
                          </span>
                          . Review before submitting.
                        </span>
                      </>
                    ) : aiError ? (
                      <span className="text-red-600 dark:text-red-400">
                        {aiError}
                      </span>
                    ) : (
                      <>
                        <Sparkles
                          size={14}
                          className="shrink-0 text-muted"
                          aria-hidden="true"
                        />
                        <span>
                          {emptySuggestableFields.length} empty{" "}
                          {emptySuggestableFields.length === 1
                            ? "field"
                            : "fields"}{" "}
                          can be suggested from your skill context.
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {aiUndo && (
                      <button
                        type="button"
                        onClick={handleUndoAiSuggestions}
                        className="btn-secondary inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Undo2 size={13} aria-hidden="true" />
                        <span>Undo AI fill</span>
                      </button>
                    )}
                    {emptySuggestableFields.length > 0 && hasAiContext && (
                      <button
                        type="button"
                        disabled={suggestingAi}
                        onClick={() => void handleSuggestEmptyFields()}
                        className="btn-secondary inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                      >
                        {suggestingAi ? (
                          <Loader2
                            size={13}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Sparkles size={13} aria-hidden="true" />
                        )}
                        <span>
                          {suggestingAi
                            ? "Suggesting…"
                            : `Fill ${emptySuggestableFields.length} empty ${
                                emptySuggestableFields.length === 1
                                  ? "field"
                                  : "fields"
                              } with AI`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

            {formError && (
              <div
                role="alert"
                className="rounded-[10px] border border-red-600/40 bg-red-500/10 px-4 py-3 text-[13.5px] text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              {/* ── Auto Step 1: Upload dropzone ONLY (vanishes on upload) */}
              {flow === "auto" && step === 1 && (
                <motion.div
                  key="step-auto-upload"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    void processSkillUpload(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className={`flex min-h-[280px] flex-col items-center justify-center gap-4 rounded-[16px] border-2 border-dashed px-6 py-12 text-center transition-colors ${
                    dragActive
                      ? "border-primary bg-primary/5"
                      : "border-input-border bg-background hover:bg-surface/40"
                  }`}
                >
                  {uploadingSkill ? (
                    <Loader2
                      size={28}
                      className="animate-spin text-foreground"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface text-foreground">
                      <FolderOpen
                        size={22}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </span>
                  )}
                  <div className="space-y-1.5">
                    <p className="text-[16px] font-medium text-foreground">
                      Drop your SKILL.md, .zip or .skill file
                    </p>
                    <p className="text-[13px] text-muted">
                      Max 4 MB total, up to {MAX_BUNDLE_FILES} files. Uploaded
                      files are never executed.
                    </p>
                  </div>
                  <input
                    ref={skillFileInputRef}
                    id="skill-bundle-upload"
                    type="file"
                    accept=".md,.txt,.zip,.skill"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      void processSkillUpload(picked);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingSkill}
                    onClick={() => skillFileInputRef.current?.click()}
                    className="btn-primary inline-flex min-h-[44px] items-center gap-2 px-5 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                  >
                    <Upload size={15} aria-hidden="true" />
                    <span>
                      {uploadingSkill ? "Reading file…" : "Choose file"}
                    </span>
                  </button>
                </motion.div>
              )}

              {/* ── Form Steps (Details first, then Content, then Publishing) */}
              {!(flow === "auto" && step === 1) && (
                <motion.form
                  key={`step-${flow}-${step}-${autofillPulse}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: EASE_OUT }}
                  onSubmit={handleSubmit}
                  noValidate
                  className="space-y-8"
                >
                  {isDetailsStep && detailsSection}
                  {isContentStep && contentSection}
                  {isPublishingStep && publishingSection}

                  {/* Step navigation footer */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                    <div>
                      {step > 1 && !(flow === "auto" && step === 2) ? (
                        <button
                          type="button"
                          onClick={() =>
                            goToStep((step - 1) as StepNum)
                          }
                          className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          <ArrowLeft size={14} aria-hidden="true" />
                          <span>Back</span>
                        </button>
                      ) : (
                        <Link
                          href="/"
                          className="btn-secondary inline-flex min-h-[44px] items-center px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          Cancel
                        </Link>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      {step < 3 ? (
                        <button
                          type="button"
                          onClick={handleNextStep}
                          className="btn-primary inline-flex min-h-[44px] items-center gap-1.5 px-5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          <span>
                            {flow === "auto"
                              ? "Continue to Content & publish"
                              : step === 1
                                ? "Continue to Content"
                                : "Continue to Publishing"}
                          </span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={submitting}
                          className="btn-primary inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                        >
                          {submitting && (
                            <Loader2
                              size={15}
                              className="animate-spin"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {submitting ? "Submitting…" : "Submit for review"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Accessible confirmation modal (Esc closes & returns focus) */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={closeModal}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="submit-confirm-title"
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="w-full max-w-md space-y-4 rounded-[16px] border border-input-border bg-background p-5 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.45)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2
                id="submit-confirm-title"
                className="text-[16px] font-semibold tracking-tight text-foreground"
              >
                {confirmModal === "overwriteImport"
                  ? "Replace your current content?"
                  : "Discard this draft?"}
              </h2>
              <p className="text-[13.5px] leading-relaxed text-muted">
                {confirmModal === "overwriteImport"
                  ? `Uploading "${pendingImport?.sourceLabel ?? "this file"}" will replace your current Title, Short summary, Instructions, and supporting files.`
                  : "Discarding will remove your saved draft and clear all form fields. Uploaded files are not kept in drafts."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                ref={modalCancelRef}
                type="button"
                onClick={closeModal}
                className="btn-secondary inline-flex min-h-[44px] items-center px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmModal === "overwriteImport" && pendingImport) {
                    applyImportedSkill(pendingImport);
                  } else {
                    discardDraftConfirmed();
                  }
                }}
                className={`inline-flex min-h-[44px] items-center rounded-[10px] px-4 text-[13.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  confirmModal === "overwriteImport"
                    ? "bg-foreground text-background"
                    : "bg-red-600 text-white"
                }`}
              >
                {confirmModal === "overwriteImport"
                  ? "Replace content"
                  : "Discard draft"}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
