"use client";

import {
  Check,
  ChevronDown,
  Download,
  Loader2,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "@/components/ToastProvider";
import { playCopySound } from "@/lib/sound";

interface SkillActionsProps {
  slug: string;
  title: string;
  /** Exact natural-language install prompt (primary button, LEFT). */
  prompt: string;
  /** Exact CLI install command (secondary split dropdown default, RIGHT). */
  command: string;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function SkillActions({
  slug,
  title,
  prompt,
  command,
}: SkillActionsProps) {
  const [copiedTarget, setCopiedTarget] = useState<"prompt" | "command" | null>(
    null
  );
  const [hoveredTarget, setHoveredTarget] = useState<
    "prompt" | "command" | null
  >(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();
  const hoverTimerRef = useRef<number | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const promptTooltipId = useId();
  const commandTooltipId = useId();
  const menuId = useId();

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function showTooltip(target: "prompt" | "command", immediate = false) {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (immediate) {
      setHoveredTarget(target);
      return;
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setHoveredTarget(target);
    }, 120);
  }

  function hideTooltip() {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredTarget(null);
  }

  async function handleCopy(target: "prompt" | "command", text: string) {
    setError(null);
    setMenuOpen(false);
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedTarget(target);
      playCopySound();
      showToast(
        target === "prompt"
          ? `Copied install prompt for "${title}".`
          : `Copied install command for "${title}".`,
        "info"
      );
      window.setTimeout(() => setCopiedTarget(null), 1800);
    } else {
      const msg = "Copy failed. Please copy from the Installation section.";
      setError(msg);
      showToast(msg, "error");
    }
  }

  async function handleDownloadMd() {
    setError(null);
    setMenuOpen(false);
    setDownloading(true);
    try {
      const downloadUrl = `/api/skills/${encodeURIComponent(slug)}/download`;
      const res = await fetch(downloadUrl);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Could not download .md file.");
      }

      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const nameMatch = disposition.match(/filename="?([^";]+)"?/i);
      const filename = nameMatch?.[1] || `${slug}.md`;

      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);

      showToast(`Downloaded ${filename}`, "success");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not download .md file.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {/* Primary: Copy Prompt (LEFT) | Secondary split dropdown: Copy Command (default) / Download .md (RIGHT) */}
      <div className="grid grid-cols-2 gap-2">
        <div
          className="relative"
          onMouseEnter={() => showTooltip("prompt")}
          onMouseLeave={hideTooltip}
        >
          <button
            type="button"
            data-no-sound
            onClick={() => void handleCopy("prompt", prompt)}
            onFocus={() => showTooltip("prompt", true)}
            onBlur={hideTooltip}
            aria-label={`Copy install prompt for ${title}`}
            aria-describedby={
              hoveredTarget === "prompt" ? promptTooltipId : undefined
            }
            className="btn-primary relative inline-flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap px-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {copiedTarget === "prompt" ? (
              <Check size={15} strokeWidth={2.25} aria-hidden="true" />
            ) : (
              <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
            )}
            <span>{copiedTarget === "prompt" ? "Copied" : "Copy Prompt"}</span>
          </button>

          <div
            id={promptTooltipId}
            role="tooltip"
            aria-hidden={hoveredTarget !== "prompt"}
            className={`pointer-events-none absolute bottom-full left-0 z-40 mb-2.5 w-[280px] rounded-[12px] border border-border bg-background/95 px-3.5 py-2.5 text-left shadow-[0_12px_32px_rgba(0,0,0,0.12)] backdrop-blur-md transition-all duration-150 sm:w-[300px] ${
              hoveredTarget === "prompt"
                ? "translate-y-0 opacity-100"
                : "translate-y-1 opacity-0"
            }`}
          >
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
              Install prompt
            </p>
            <p className="break-words text-[12px] leading-relaxed text-foreground/90">
              {prompt}
            </p>
            <span
              aria-hidden="true"
              className="absolute -bottom-[5px] left-12 h-2.5 w-2.5 rotate-45 border-r border-b border-border bg-background/95"
            />
          </div>
        </div>

        {/* Secondary split dropdown (Copy Command default + Download .md) */}
        <div ref={dropdownRef} className="relative">
          <div
            className="btn-secondary flex h-11 w-full items-stretch overflow-hidden p-0"
            onMouseEnter={() => {
              if (!menuOpen) showTooltip("command");
            }}
            onMouseLeave={hideTooltip}
          >
            <button
              type="button"
              data-no-sound
              onClick={() => void handleCopy("command", command)}
              onFocus={() => {
                if (!menuOpen) showTooltip("command", true);
              }}
              onBlur={hideTooltip}
              aria-label={`Copy install command for ${title}`}
              aria-describedby={
                hoveredTarget === "command" && !menuOpen
                  ? commandTooltipId
                  : undefined
              }
              className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:text-[13px]"
            >
              {copiedTarget === "command" ? (
                <Check size={14} strokeWidth={2.25} aria-hidden="true" />
              ) : downloading ? (
                <Loader2
                  size={14}
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Terminal size={13.5} strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="truncate">
                {copiedTarget === "command"
                  ? "Copied"
                  : downloading
                    ? "Downloading…"
                    : "Copy Command"}
              </span>
            </button>

            <span
              aria-hidden="true"
              className="my-2 w-px shrink-0 bg-border"
            />

            <button
              type="button"
              data-no-sound
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-label="More install options"
              onClick={() => {
                hideTooltip();
                setMenuOpen((prev) => !prev);
              }}
              className="inline-flex w-9 shrink-0 items-center justify-center text-muted transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            >
              <ChevronDown
                size={15}
                strokeWidth={1.9}
                aria-hidden="true"
                className={`transition-transform duration-150 ${
                  menuOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {/* Tooltip previewing CLI command */}
          <div
            id={commandTooltipId}
            role="tooltip"
            aria-hidden={hoveredTarget !== "command" || menuOpen}
            className={`pointer-events-none absolute right-0 bottom-full z-40 mb-2.5 w-[280px] rounded-[12px] border border-border bg-background/95 px-3.5 py-2.5 text-left shadow-[0_12px_32px_rgba(0,0,0,0.12)] backdrop-blur-md transition-all duration-150 sm:w-[300px] ${
              hoveredTarget === "command" && !menuOpen
                ? "translate-y-0 opacity-100"
                : "translate-y-1 opacity-0"
            }`}
          >
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
              CLI command
            </p>
            <p className="break-all font-mono text-[11.5px] leading-relaxed text-foreground/90">
              {command}
            </p>
            <span
              aria-hidden="true"
              className="absolute right-12 -bottom-[5px] h-2.5 w-2.5 rotate-45 border-r border-b border-border bg-background/95"
            />
          </div>

          {/* Dropdown menu */}
          {menuOpen && (
            <div
              id={menuId}
              role="menu"
              aria-label="Install and download options"
              className="menu-modal absolute right-0 top-full z-50 mt-2 w-[220px] p-1.5"
            >
              <button
                type="button"
                role="menuitem"
                data-no-sound
                onClick={() => void handleCopy("command", command)}
                className="menu-modal-item flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="inline-flex items-center gap-2">
                  <Terminal size={14} strokeWidth={1.8} aria-hidden="true" />
                  <span>Copy Command</span>
                </span>
                <span className="text-[10.5px] font-medium text-muted">
                  Default
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-no-sound
                disabled={downloading}
                onClick={() => void handleDownloadMd()}
                className="menu-modal-item flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
              >
                <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>Download .md file</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[12.5px] leading-snug text-muted">
          {error}
        </p>
      )}
    </div>
  );
}
