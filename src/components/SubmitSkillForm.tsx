"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileCode2,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  ShieldAlert,
  Trash2,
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
type AutoStep = 1 | 2;
type AgentSelection = SupportedAgent | "Not sure / untested";

interface SubmitDraft {
  version: 1;
  savedAt: number;
  /** Legacy field kept for backward compatibility with older drafts */
  mode?: "upload" | "paste";
  flow?: SubmitFlow;
  autoStep?: AutoStep;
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
  description: boolean;
  instructions: boolean;
  exampleOutput: boolean;
  supportingFiles: boolean;
}

const EMPTY_FILLED: FilledFlags = {
  title: false,
  description: false,
  instructions: false,
  exampleOutput: false,
  supportingFiles: false,
};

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

  // Two-option flow: chooser → automatic (2 steps) or manual (flat single page)
  const [flow, setFlow] = useState<SubmitFlow>("choose");
  const [autoStep, setAutoStep] = useState<AutoStep>(1);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  // Autofill animation state (brief highlight + staggered entrance after upload)
  const [autofillPulse, setAutofillPulse] = useState(0);
  const [filledFlags, setFilledFlags] = useState<FilledFlags>(EMPTY_FILLED);
  const [isFlashing, setIsFlashing] = useState(false);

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
  const [supportingFiles, setSupportingFiles] = useState<SupportingFileItem[]>([]);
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
  const [pendingImport, setPendingImport] = useState<PendingImportPayload | null>(
    null
  );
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

  // Clean up autofill flash timer on unmount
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
        autoStep,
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
    autoStep,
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
    setFlow(resolvedFlow);
    setAutoStep(
      resolvedFlow === "auto"
        ? saved.autoStep === 2 || hasSavedBody
          ? 2
          : 1
        : 1
    );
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
    setAnnouncement("Draft restored.");
  }

  function discardDraftConfirmed() {
    clearSubmitDraft();
    setFlow("choose");
    setAutoStep(1);
    setUploadedFileName(null);
    setFilledFlags(EMPTY_FILLED);
    setIsFlashing(false);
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
    setFormError(
      payload.skippedFiles.length > 0
        ? `Skipped disallowed or unsafe files: ${payload.skippedFiles.slice(0, 4).join(", ")}.`
        : null
    );

    // Move straight to Step 2 — the upload dropzone vanishes cleanly
    setFlow("auto");
    setAutoStep(2);

    // Trigger gentle autofill entrance + tint flash on every populated field
    setFilledFlags({
      title: Boolean(payload.title.trim()),
      description: Boolean(payload.description.trim()),
      instructions: Boolean(payload.instructions.trim()),
      exampleOutput: Boolean(payload.exampleOutput.trim()),
      supportingFiles: payload.supportingFiles.length > 0,
    });
    setAutofillPulse((n) => n + 1);
    setIsFlashing(true);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setIsFlashing(false);
    }, 1250);

    setAnnouncement(
      `Imported ${payload.sourceLabel}. Fields filled automatically.`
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

  function validateForm(): FieldErrors {
    const errors: FieldErrors = {};
    const t = title.trim();
    const d = description.trim();
    const i = instructions.trim();
    const src = sourceUrl.trim();

    if (t.length < 3 || t.length > 100) {
      errors.title = "Enter a title between 3 and 100 characters.";
    }
    if (!category) {
      errors.category = "Choose a category for your skill.";
    }
    if (d.length < 10 || d.length > 300) {
      errors.description = "Enter a short summary between 10 and 300 characters.";
    }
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
    if (errors.instructions) return instructionsRef.current?.focus();
    if (errors.title) return titleRef.current?.focus();
    if (errors.category) return categoryRef.current?.focus();
    if (errors.description) return descriptionRef.current?.focus();
    if (errors.sourceUrl) return sourceUrlRef.current?.focus();
    if (errors.rightToShare) return rightToShareRef.current?.focus();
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
      setFormError("Please fix the highlighted fields below.");
      setAnnouncement("Form has validation errors. Focusing first error.");
      window.setTimeout(() => focusFirstError(errors), 0);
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
    if (flow !== "auto" || autofillPulse === 0) return {};
    return {
      initial: { opacity: 0, y: 8 },
      animate: { opacity: 1, y: 0 },
      transition: {
        duration: 0.28,
        delay: Math.min(index * 0.045, 0.22),
        ease: EASE_OUT,
      },
    };
  }

  if (authLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-[16px]" />
        <Skeleton className="h-44 w-full rounded-[16px]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="rounded-[12px] border border-border bg-surface px-6 py-14 text-center">
        <h2 className="text-[18px] font-medium text-foreground">
          Sign in to submit a skill
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-[14px] text-muted">
          Submitted skills stay private until an admin reviews and approves them.
        </p>
        <button
          type="button"
          onClick={() => openAuthDialog("/submit")}
          className="btn-primary mt-5 inline-flex min-h-[44px] items-center px-5 py-2 text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Log in
        </button>
      </div>
    );
  }

  if (submittedSlug) {
    return (
      <motion.div
        role="status"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: EASE_OUT }}
        className="rounded-[12px] border border-border bg-surface/60 px-6 py-12 text-center"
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
    );
  }

  const viewedFile = viewingFilePath
    ? supportingFiles.find((f) => f.path === viewingFilePath) ?? null
    : null;

  const showFullForm =
    flow === "manual" || (flow === "auto" && autoStep === 2);

  return (
    <div className="space-y-6">
      {/* Screen-reader live region for upload progress, success, and errors */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      {/* Resume saved draft banner */}
      {pendingDraft && (
        <div
          role="region"
          aria-label="Saved draft"
          className="flex flex-col gap-3 rounded-[12px] border border-input-border bg-surface/60 p-4 sm:flex-row sm:items-center sm:justify-between"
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
          className="flex items-start justify-between gap-3 rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px] text-amber-900 dark:text-amber-200"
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
            className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2"
          >
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setFlow("auto");
                setAutoStep(1);
              }}
              className="pressable group flex min-h-[176px] flex-col items-start justify-between rounded-[16px] border border-input-border bg-background p-6 text-left transition-colors hover:border-foreground/50 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-surface text-foreground">
                  <Upload size={19} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11.5px] font-medium text-muted">
                  2 steps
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
              }}
              className="pressable group flex min-h-[176px] flex-col items-start justify-between rounded-[16px] border border-input-border bg-background p-6 text-left transition-colors hover:border-foreground/50 hover:bg-surface/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <div className="flex w-full items-center justify-between">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-surface text-foreground">
                  <FileText size={19} strokeWidth={1.75} aria-hidden="true" />
                </span>
              </div>
              <div className="mt-6 space-y-1.5">
                <h2 className="text-[16px] font-medium tracking-tight text-foreground">
                  Manually upload
                </h2>
                <p className="text-[13.5px] leading-relaxed text-muted">
                  Fill out the title, summary, and instructions yourself using
                  the simple form.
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

        {/* ── VIEW 2A: Automatic flow — Step 1 (Upload only) ──────────── */}
        {flow === "auto" && autoStep === 1 && (
          <motion.div
            key="auto-step-1"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="space-y-6"
          >
            {/* Top row: back + minimal 2-step indicator */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFlow("choose");
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-2 text-[13.5px] font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Change option</span>
              </button>

              <ol
                aria-label="Upload progress"
                className="flex items-center gap-2 text-[12.5px]"
              >
                <li className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">
                    1
                  </span>
                  <span>Upload</span>
                </li>
                <span className="h-px w-5 bg-border" aria-hidden="true" />
                <li className="inline-flex items-center gap-1.5 text-muted">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-input-border text-[11px]">
                    2
                  </span>
                  <span>Review &amp; submit</span>
                </li>
              </ol>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-[10px] border border-red-600/40 bg-red-500/10 px-4 py-3 text-[13.5px] text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <div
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
              className={`flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-[16px] border-2 border-dashed px-6 py-12 text-center transition-colors ${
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
                  <FolderOpen size={22} strokeWidth={1.75} aria-hidden="true" />
                </span>
              )}
              <div className="space-y-1.5">
                <p className="text-[16px] font-medium text-foreground">
                  Drop your SKILL.md, .zip or .skill file
                </p>
                <p className="text-[13px] text-muted">
                  Max 4 MB total, up to {MAX_BUNDLE_FILES} files. Uploaded files
                  are never executed.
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
                <span>{uploadingSkill ? "Reading file…" : "Choose file"}</span>
              </button>
            </div>
          </motion.div>
        )}

        {/* ── VIEW 2B / 3: Clean flat form (Auto Step 2 or Manual) ───── */}
        {showFullForm && (
          <motion.form
            key={flow === "auto" ? `auto-step-2-${autofillPulse}` : "manual"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            onSubmit={handleSubmit}
            noValidate
            className="space-y-7"
          >
            {/* Top utility bar: back link + step badge / file loaded pill + Draft saved + Discard */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setFlow("choose");
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-2 text-[13.5px] font-medium text-muted transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>Change option</span>
                </button>

                {flow === "auto" && (
                  <ol
                    aria-label="Upload progress"
                    className="flex items-center gap-2 text-[12.5px]"
                  >
                    <li className="inline-flex items-center gap-1 text-muted">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
                        <Check size={12} strokeWidth={2.5} aria-hidden="true" />
                      </span>
                      <span>Upload</span>
                    </li>
                    <span className="h-px w-4 bg-border" aria-hidden="true" />
                    <li className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">
                        2
                      </span>
                      <span>Review &amp; submit</span>
                    </li>
                  </ol>
                )}
              </div>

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
                    className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <Trash2 size={13.5} aria-hidden="true" />
                    <span>Discard</span>
                  </button>
                )}
              </div>
            </div>

            {/* Subtle loaded-file confirmation pill (NO dropzone or upload button here) */}
            {flow === "auto" && uploadedFileName && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: EASE_OUT }}
                role="status"
                className="flex items-center gap-2 text-[13px] text-muted"
              >
                <CheckCircle2
                  size={15}
                  className="shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>
                  Auto-filled from{" "}
                  <span className="font-mono font-medium text-foreground">
                    {uploadedFileName}
                  </span>
                  . Review any field below before submitting.
                </span>
              </motion.div>
            )}

            {formError && (
              <div
                role="alert"
                className="rounded-[10px] border border-red-600/40 bg-red-500/10 px-4 py-3 text-[13.5px] text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            {/* ── Section 1: Skill content (clean, unboxed) ──────────── */}
            <section className="space-y-5" aria-labelledby="submit-sec-content">
              <h2
                id="submit-sec-content"
                className="text-[15px] font-semibold tracking-tight text-foreground"
              >
                Skill content
              </h2>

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
                    fieldErrors.instructions
                      ? "err-instructions"
                      : "hint-instructions"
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
                    Keep instructions clear and actionable (minimum 20
                    characters).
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

              <motion.div className="space-y-3 pt-1" {...fieldMotionProps(2)}>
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
                          <FileText
                            size={13}
                            className="shrink-0"
                            aria-hidden="true"
                          />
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
                        {formatBytes(viewedFile.size)}). Stored privately in
                        Supabase Storage until approved.
                      </p>
                    ) : (
                      <textarea
                        aria-label={`Edit ${viewedFile.path}`}
                        rows={8}
                        spellCheck={false}
                        value={viewedFile.content ?? ""}
                        onChange={(e) =>
                          handleEditSupportingText(
                            viewedFile.path,
                            e.target.value
                          )
                        }
                        className="w-full resize-y bg-background p-3.5 font-mono text-[12.5px] leading-relaxed text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                      />
                    )}
                  </div>
                )}
              </motion.div>
            </section>

            {/* ── Section 2: Details (flat, separated by subtle rule) ── */}
            <section
              className="space-y-5 border-t border-border pt-7"
              aria-labelledby="submit-sec-details"
            >
              <h2
                id="submit-sec-details"
                className="text-[15px] font-semibold tracking-tight text-foreground"
              >
                Details
              </h2>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <motion.div className="space-y-1.5" {...fieldMotionProps(3)}>
                  <label
                    htmlFor="submit-title"
                    className="block text-[13px] font-medium text-foreground"
                  >
                    Title{" "}
                    <span className="text-red-600 dark:text-red-400">*</span>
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
                        setFieldErrors((prev) => ({
                          ...prev,
                          title: undefined,
                        }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.title)}
                    aria-describedby={
                      fieldErrors.title ? "err-title" : undefined
                    }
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

                <div className="space-y-1.5">
                  <label
                    htmlFor="submit-category"
                    className="block text-[13px] font-medium text-foreground"
                  >
                    Category{" "}
                    <span className="text-red-600 dark:text-red-400">*</span>
                  </label>
                  <select
                    ref={categoryRef}
                    id="submit-category"
                    required
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value as SkillCategory | "");
                      if (fieldErrors.category) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          category: undefined,
                        }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.category)}
                    aria-describedby={
                      fieldErrors.category ? "err-category" : undefined
                    }
                    className={
                      fieldErrors.category ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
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
                </div>
              </div>

              <motion.div className="space-y-1.5" {...fieldMotionProps(4)}>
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
                  rows={2}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (fieldErrors.description) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        description: undefined,
                      }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.description)}
                  aria-describedby={
                    fieldErrors.description
                      ? "err-description"
                      : "hint-description"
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
                  <span className="font-mono text-muted">
                    {description.length}/300
                  </span>
                </div>
              </motion.div>

              {/* Compatible AI agents — NO default, visible checkmark when selected, "Not sure / untested" option */}
              <fieldset className="space-y-2.5">
                <legend className="text-[13px] font-medium text-foreground">
                  Compatible AI agents{" "}
                  <span className="font-normal text-muted">(optional)</span>
                </legend>
                <p className="text-[12.5px] text-muted">
                  Select only the agents you have tested, or choose &ldquo;Not
                  sure / untested&rdquo;.
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_AGENTS.map((agent) => {
                    const active = selectedAgents.includes(agent);
                    return (
                      <label
                        key={agent}
                        className={`pressable inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${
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
                          <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                          <AgentIcon agent={agent} size={14} />
                        )}
                        <span>{agent}</span>
                      </label>
                    );
                  })}

                  <label
                    className={`pressable inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-medium transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${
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
                      <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                    )}
                    <span>Not sure / untested</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowOtherAgent((prev) => !prev)}
                    aria-pressed={showOtherAgent}
                    className={`pressable inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                      showOtherAgent
                        ? "border-foreground bg-foreground text-background"
                        : "border-input-border bg-background text-foreground hover:bg-surface"
                    }`}
                  >
                    {showOtherAgent && (
                      <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                    )}
                    <span>+ Other</span>
                  </button>
                </div>
                {showOtherAgent && (
                  <div className="space-y-1 pt-1">
                    <label
                      htmlFor="submit-other-agents"
                      className="block text-[12.5px] font-medium text-foreground"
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

              <div className="space-y-1.5">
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
                  className={INPUT_CLASS}
                />
              </div>
            </section>

            {/* ── Section 3: Publishing (flat, separated by subtle rule) */}
            <section
              className="space-y-5 border-t border-border pt-7"
              aria-labelledby="submit-sec-publishing"
            >
              <h2
                id="submit-sec-publishing"
                className="text-[15px] font-semibold tracking-tight text-foreground"
              >
                Publishing
              </h2>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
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
                        setFieldErrors((prev) => ({
                          ...prev,
                          sourceUrl: undefined,
                        }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.sourceUrl)}
                    aria-describedby={
                      fieldErrors.sourceUrl
                        ? "err-source-url"
                        : "hint-source-url"
                    }
                    placeholder="https://github.com/owner/repo"
                    className={
                      fieldErrors.sourceUrl ? INPUT_ERROR_CLASS : INPUT_CLASS
                    }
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
                      Optional link to the skill&apos;s GitHub repository or
                      homepage.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="submit-license"
                    className="block text-[13px] font-medium text-foreground"
                  >
                    License{" "}
                    <span className="font-normal text-muted">(optional)</span>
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

              <div className="space-y-1.5">
                <label
                  htmlFor="submit-author"
                  className="block text-[13px] font-medium text-foreground"
                >
                  Author{" "}
                  <span className="font-normal text-muted">(optional)</span>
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

              {/* Optional cover image */}
              <div className="space-y-2">
                <span className="block text-[13px] font-medium text-foreground">
                  Cover image{" "}
                  <span className="font-normal text-muted">
                    (optional, PNG/JPG/WebP, max 2 MB)
                  </span>
                </span>
                {previewDataUrl ? (
                  <div className="relative inline-block overflow-hidden rounded-[12px] border border-input-border">
                    <img
                      src={previewDataUrl}
                      alt="Uploaded cover preview"
                      className="h-40 w-auto object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleImageChange(null)}
                      aria-label="Remove cover image"
                      className="absolute top-2 right-2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-background/95 text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <X size={16} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <label className="flex min-h-[64px] cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-dashed border-input-border bg-background px-4 py-5 text-[13.5px] text-foreground/85 transition-colors hover:bg-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
                    <ImagePlus size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span>Choose a cover image</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) =>
                        handleImageChange(e.target.files?.[0] ?? null)
                      }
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

              {/* Required right-to-share checkbox */}
              <div className="space-y-1.5 pt-1">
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
                      fieldErrors.rightToShare
                        ? "err-right-to-share"
                        : undefined
                    }
                    className="mt-0.5 h-5 w-5 shrink-0 rounded border border-input-border accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  />
                  <span className="text-[13.5px] leading-relaxed text-foreground">
                    I have the right to share this{" "}
                    <span className="text-red-600 dark:text-red-400">*</span>
                    <span className="block text-[12.5px] text-muted">
                      Submissions stay private until an admin reviews and
                      approves them.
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
            </section>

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
                  executed on the server — admins review their plain-text
                  contents before approving.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
              >
                {submitting && (
                  <Loader2
                    size={15}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span>{submitting ? "Submitting…" : "Submit for review"}</span>
              </button>
              <Link
                href="/"
                className="btn-secondary inline-flex min-h-[44px] items-center px-4 py-2.5 text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Cancel
              </Link>
            </div>
          </motion.form>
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
