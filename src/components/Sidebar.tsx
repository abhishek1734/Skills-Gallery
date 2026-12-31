"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Bookmark,
  Code2,
  Compass,
  FilePlus2,
  FileText,
  Film,
  Image as ImageIcon,
  Info,
  Megaphone,
  Menu,
  Palette,
  PenLine,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SKILL_CATEGORIES, type SkillCategory } from "@/types/database";
import { useAuth } from "@/components/AuthProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useSettings } from "@/components/SettingsProvider";
import { AnimatedToggle } from "@/components/reactbits/AnimatedToggle";
import { useMenuSound } from "@/lib/sound";

const CATEGORY_ICONS: Record<SkillCategory, LucideIcon> = {
  Writing: PenLine,
  Coding: Code2,
  Design: Palette,
  "Video Editing": Film,
  "Image Editing": ImageIcon,
  Research: Search,
  Marketing: Megaphone,
  Productivity: Zap,
};

interface SidebarProps {
  activeCategory: SkillCategory | "All";
  activePage?: "gallery" | "about" | "detail" | "library" | "create" | "submit" | "admin";
  onSelectCategory: (category: SkillCategory | "All") => void;
  onGoHome?: () => void;
  onNotice?: (message: string) => void;
}

/** Keep the existing 2x2 masonry logo icon unchanged. */
function LogoMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0 text-primary"
    >
      <rect x="2" y="2" width="7" height="9" rx="2" />
      <rect x="11" y="2" width="7" height="5" rx="2" opacity="0.45" />
      <rect x="11" y="9" width="7" height="9" rx="2" />
      <rect x="2" y="13" width="7" height="5" rx="2" opacity="0.45" />
    </svg>
  );
}

function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const { showCardLabels, toggleCardLabels, soundEnabled, toggleSound } =
    useSettings();
  const ref = useRef<HTMLDivElement | null>(null);
  useMenuSound(open);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] text-muted hover:bg-surface/80 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <SlidersHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
        <span>Settings</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Display settings"
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ transformOrigin: "bottom left" }}
            className="menu-modal fixed bottom-16 left-4 z-50 w-[248px] p-3 lg:absolute lg:right-0 lg:bottom-full lg:left-0 lg:mb-2 lg:w-full"
          >
            <p className="px-2 pb-2 text-[12px] font-medium text-muted">
              Settings
            </p>
            <div className="flex items-center justify-between gap-3 rounded-[12px] px-2 py-2 hover:bg-surface-hover/70">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">
                  Card details
                </p>
                <p className="text-[12px] text-muted">Show text below cards</p>
              </div>
              <AnimatedToggle
                checked={showCardLabels}
                onChange={toggleCardLabels}
                label="Show text below cards"
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-[12px] px-2 py-2 hover:bg-surface-hover/70">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">
                  Sound effects
                </p>
                <p className="text-[12px] text-muted">Click &amp; menu audio</p>
              </div>
              <AnimatedToggle
                checked={soundEnabled}
                onChange={toggleSound}
                label="Enable sound effects"
              />
            </div>
            <div className="mt-1 border-t border-border pt-1">
              <Link
                href="/settings"
                onClick={() => setOpen(false)}
                className="pressable flex w-full items-center justify-between rounded-[10px] px-2 py-2 text-[13.5px] font-medium text-foreground hover:bg-surface-hover/70"
              >
                <span>Account settings</span>
                <span aria-hidden="true" className="text-muted">
                  →
                </span>
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NavContent({
  activeCategory,
  activePage = "gallery",
  onSelectCategory,
  onGoHome,
  onCloseMobile,
}: SidebarProps & { onCloseMobile?: () => void }) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";

  function pickCategory(category: SkillCategory | "All") {
    onSelectCategory(category);
    onCloseMobile?.();
  }

  function goHomeTop() {
    if (onGoHome) {
      onGoHome();
    } else {
      onSelectCategory("All");
    }
    onCloseMobile?.();
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header row aligned with fixed top navbar stroke (h-16 border-b) */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-4 lg:px-5">
        <button
          type="button"
          onClick={goHomeTop}
          className="pressable inline-flex items-center gap-2.5 text-left text-[15px] font-medium tracking-tight text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <LogoMark />
          <span>Skills Gallery</span>
        </button>
        {onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close menu"
            className="pressable inline-flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <X size={21} strokeWidth={1.85} aria-hidden="true" />
          </button>
        ) : (
          <div className="hidden lg:block">
            <ThemeToggle />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between overflow-y-auto px-4 py-5">
        <div className="space-y-6">
          <nav aria-label="Browse categories" className="space-y-0.5">
            <p className="px-2.5 pb-1.5 text-[12px] font-medium text-muted">
              Browse
            </p>
            <button
              type="button"
              onClick={() => pickCategory("All")}
              aria-current={
                activePage === "gallery" && activeCategory === "All"
                  ? "true"
                  : undefined
              }
              className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                activePage === "gallery" && activeCategory === "All"
                  ? "bg-surface font-medium text-nav-active-fg"
                  : "text-muted hover:bg-surface/80 hover:text-foreground"
              }`}
            >
              <Compass size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>All skills</span>
            </button>
            {SKILL_CATEGORIES.map((category) => {
              const selected =
                activePage === "gallery" && activeCategory === category;
              const Icon = CATEGORY_ICONS[category];
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => pickCategory(category)}
                  aria-current={selected ? "true" : undefined}
                  className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    selected
                      ? "bg-surface font-medium text-nav-active-fg"
                      : "text-muted hover:bg-surface/80 hover:text-foreground"
                  }`}
                >
                  <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>{category}</span>
                </button>
              );
            })}
          </nav>

          <nav aria-label="Workspace" className="space-y-0.5 border-t border-border pt-4">
            <Link
              href="/library"
              onClick={() => onCloseMobile?.()}
              aria-current={activePage === "library" ? "page" : undefined}
              className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                activePage === "library"
                  ? "bg-surface font-medium text-nav-active-fg"
                  : "text-muted hover:bg-surface/80 hover:text-foreground"
              }`}
            >
              <Bookmark size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Library</span>
            </Link>
            <Link
              href="/create"
              onClick={() => onCloseMobile?.()}
              aria-current={activePage === "create" ? "page" : undefined}
              className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                activePage === "create"
                  ? "bg-surface font-medium text-nav-active-fg"
                  : "text-muted hover:bg-surface/80 hover:text-foreground"
              }`}
            >
              <Wand2 size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Create a skill</span>
            </Link>
            <Link
              href="/submit"
              onClick={() => onCloseMobile?.()}
              aria-current={activePage === "submit" ? "page" : undefined}
              className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                activePage === "submit"
                  ? "bg-surface font-medium text-nav-active-fg"
                  : "text-muted hover:bg-surface/80 hover:text-foreground"
              }`}
            >
              <FilePlus2 size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Submit a skill</span>
            </Link>
            <Link
              href="/about"
              onClick={() => onCloseMobile?.()}
              aria-current={activePage === "about" ? "page" : undefined}
              className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                activePage === "about"
                  ? "bg-surface font-medium text-nav-active-fg"
                  : "text-muted hover:bg-surface/80 hover:text-foreground"
              }`}
            >
              <Info size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>About</span>
            </Link>
            {isAdmin && (
              <Link
                href="/admin"
                onClick={() => onCloseMobile?.()}
                aria-current={activePage === "admin" ? "page" : undefined}
                className={`pressable flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-1.5 text-left text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  activePage === "admin"
                    ? "bg-surface font-medium text-nav-active-fg"
                    : "text-muted hover:bg-surface/80 hover:text-foreground"
                }`}
              >
                <ShieldCheck size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Admin dashboard</span>
              </Link>
            )}
            <SettingsMenu />
          </nav>
        </div>

        {/* Sponsor corner (empty state) matching recent.design reference */}
        <div className="mt-6 min-h-[172px] shrink-0 space-y-4">
          <div className="space-y-2.5 border-t border-border pt-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-border bg-surface text-muted">
                <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[13.5px] font-medium text-foreground">
                  Sponsor us
                </p>
                <p className="truncate text-[12px] text-muted">Skills Gallery</p>
              </div>
            </div>
            <p className="text-[12.5px] leading-relaxed text-muted">
              No sponsors yet. Reach AI builders browsing reusable skills.
            </p>
            <Link
              href="/about#sponsor"
              onClick={() => onCloseMobile?.()}
              className="btn-secondary inline-flex items-center justify-center px-3 py-1.5 text-[12.5px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Become a sponsor
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[12px] text-muted">
            <span>© 2026</span>
            <div className="flex items-center gap-2.5">
              <Link
                href="/privacy"
                onClick={() => onCloseMobile?.()}
                className="hover:text-foreground"
              >
                Privacy
              </Link>
              <Link
                href="/terms"
                onClick={() => onCloseMobile?.()}
                className="hover:text-foreground"
              >
                Terms
              </Link>
              <Link
                href="/about"
                onClick={() => onCloseMobile?.()}
                className="hover:text-foreground"
              >
                Info
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const MENU_ROW_EASE = [0.22, 1, 0.36, 1] as const;

function MobileMenuItem({
  index,
  children,
}: {
  index: number;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, filter: "blur(6px)", y: 8 }}
      animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
      exit={{ opacity: 0, filter: "blur(4px)", y: -4 }}
      transition={{
        duration: 0.34,
        delay: Math.min(index * 0.028, 0.42),
        ease: MENU_ROW_EASE,
      }}
    >
      {children}
    </motion.div>
  );
}

function MobileMenuOverlay({
  activeCategory,
  activePage,
  onSelectCategory,
  onClose,
}: {
  activeCategory: SkillCategory | "All";
  activePage: NonNullable<SidebarProps["activePage"]>;
  onSelectCategory: (category: SkillCategory | "All") => void;
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  let rowIndex = 0;

  function pick(category: SkillCategory | "All") {
    onSelectCategory(category);
    onClose();
  }

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col bg-background lg:hidden"
    >
      {/* Top bar aligned identically with mobile header so X replaces hamburger in place */}
      <div className="flex h-[60px] shrink-0 items-center justify-between px-4">
        <span className="text-[12.5px] font-medium text-muted">Browse</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="pressable inline-flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <X size={21} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      {/* Borderless airy vertical navigation stack matching recent.design stagger */}
      <div className="flex-1 overflow-y-auto px-4 pb-10">
        <nav aria-label="Browse categories" className="space-y-1.5">
          <MobileMenuItem index={rowIndex++}>
            <button
              type="button"
              onClick={() => pick("All")}
              className={`flex w-full items-center gap-3 py-1 text-left text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                activePage === "gallery" && activeCategory === "All"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted hover:text-foreground"
              }`}
            >
              <Compass size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>All skills</span>
            </button>
          </MobileMenuItem>

          {SKILL_CATEGORIES.map((category) => {
            const active =
              activePage === "gallery" && activeCategory === category;
            const Icon = CATEGORY_ICONS[category];
            return (
              <MobileMenuItem key={category} index={rowIndex++}>
                <button
                  type="button"
                  onClick={() => pick(category)}
                  className={`flex w-full items-center gap-3 py-1 text-left text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                    active
                      ? "font-semibold text-foreground"
                      : "font-normal text-muted hover:text-foreground"
                  }`}
                >
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                  <span>{category}</span>
                </button>
              </MobileMenuItem>
            );
          })}
        </nav>

        {/* Resources */}
        <div className="mt-7 space-y-1.5">
          <MobileMenuItem index={rowIndex++}>
            <p className="pb-0.5 text-[12.5px] font-medium text-muted/80">
              Resources
            </p>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/library"
              onClick={onClose}
              className={`flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                activePage === "library"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted hover:text-foreground"
              }`}
            >
              <Bookmark size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Library</span>
            </Link>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/create"
              onClick={onClose}
              className={`flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                activePage === "create"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted hover:text-foreground"
              }`}
            >
              <Wand2 size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Create a skill</span>
            </Link>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/submit"
              onClick={onClose}
              className={`flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                activePage === "submit"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted hover:text-foreground"
              }`}
            >
              <FilePlus2 size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Submit a skill</span>
            </Link>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/settings"
              onClick={onClose}
              className="flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] font-normal text-muted transition-colors hover:text-foreground"
            >
              <SlidersHorizontal size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Settings</span>
            </Link>
          </MobileMenuItem>

          {isAdmin && (
            <MobileMenuItem index={rowIndex++}>
              <Link
                href="/admin"
                onClick={onClose}
                className={`flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                  activePage === "admin"
                    ? "font-semibold text-foreground"
                    : "font-normal text-muted hover:text-foreground"
                }`}
              >
                <ShieldCheck size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                <span>Admin dashboard</span>
              </Link>
            </MobileMenuItem>
          )}
        </div>

        {/* Company */}
        <div className="mt-7 space-y-1.5">
          <MobileMenuItem index={rowIndex++}>
            <p className="pb-0.5 text-[12.5px] font-medium text-muted/80">
              Info
            </p>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/about"
              onClick={onClose}
              className={`flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] transition-colors ${
                activePage === "about"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted hover:text-foreground"
              }`}
            >
              <Info size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>About</span>
            </Link>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/privacy"
              onClick={onClose}
              className="flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] font-normal text-muted transition-colors hover:text-foreground"
            >
              <Shield size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Privacy</span>
            </Link>
          </MobileMenuItem>

          <MobileMenuItem index={rowIndex++}>
            <Link
              href="/terms"
              onClick={onClose}
              className="flex items-center gap-3 py-1 text-[17px] leading-snug tracking-[-0.01em] font-normal text-muted transition-colors hover:text-foreground"
            >
              <FileText size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              <span>Terms</span>
            </Link>
          </MobileMenuItem>
        </div>
      </div>
    </motion.div>
  );
}

export function Sidebar({
  activeCategory,
  activePage = "gallery",
  onSelectCategory,
  onGoHome,
  onNotice,
}: SidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const lastScrollYRef = useRef(0);
  const headerHiddenRef = useRef(false);
  useMenuSound(mobileOpen);

  useEffect(() => {
    const root = document.documentElement;
    function setHidden(hidden: boolean) {
      if (headerHiddenRef.current === hidden) return;
      headerHiddenRef.current = hidden;
      root.style.setProperty("--mobile-header-shift", hidden ? "-60px" : "0px");
    }

    if (mobileOpen) {
      setHidden(false);
      return;
    }

    lastScrollYRef.current = window.scrollY;
    let ticking = false;

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = Math.max(0, window.scrollY);
        const delta = y - lastScrollYRef.current;

        if (y <= 48) {
          setHidden(false);
        } else if (delta > 8) {
          // Scrolling down the page (thumb swiping up): hide navbar, keep search & filters at top
          setHidden(true);
        } else if (delta < -8) {
          // Scrolling back up toward the top (thumb swiping down): reveal navbar
          setHidden(false);
        }

        if (Math.abs(delta) > 8 || y <= 48) {
          lastScrollYRef.current = y;
        }
        ticking = false;
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      root.style.setProperty("--mobile-header-shift", "0px");
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <>
      {/* Desktop fixed left sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[268px] lg:flex-col lg:border-r lg:border-border lg:bg-background">
        <NavContent
          activeCategory={activeCategory}
          activePage={activePage}
          onSelectCategory={onSelectCategory}
          onGoHome={onGoHome}
          onNotice={onNotice}
        />
      </aside>

      {/* Mobile & tablet sticky top header (auto-hides on scroll deeper, reveals on scroll toward top) */}
      <header className="mobile-header-slide sticky top-0 z-30 flex h-[60px] items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onSelectCategory("All");
            }
            if (typeof window !== "undefined") {
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
          className="pressable inline-flex items-center gap-2 text-[15.5px] font-semibold tracking-tight text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <LogoMark />
          <span>Skills Gallery</span>
        </button>

        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            className="pressable inline-flex h-10 w-10 items-center justify-center rounded-full text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Menu size={21} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Full-screen blur-stagger mobile menu matching recent.design */}
      <AnimatePresence>
        {mobileOpen && (
          <MobileMenuOverlay
            activeCategory={activeCategory}
            activePage={activePage}
            onSelectCategory={onSelectCategory}
            onClose={() => setMobileOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
