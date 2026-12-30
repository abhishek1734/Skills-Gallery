"use client";

import { Check, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { AnimatedToggle } from "@/components/reactbits/AnimatedToggle";
import {
  DEFAULT_CREATOR_SETTINGS,
  type CreatorAboutSettings,
} from "@/lib/creator-settings";

const INPUT_CLASS =
  "min-h-[40px] w-full rounded-[10px] border border-input-border bg-background px-3 py-2 text-[13.5px] text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function CreatorAboutSettingsCard() {
  const [form, setForm] = useState<CreatorAboutSettings>(
    DEFAULT_CREATOR_SETTINGS
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/creator-settings")
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          ok?: boolean;
          settings?: CreatorAboutSettings;
          needsMigration?: boolean;
        };
      })
      .then((data) => {
        if (!active || !data?.settings) return;
        setForm(data.settings);
        setNeedsMigration(Boolean(data.needsMigration));
      })
      .catch(() => {
        // keep defaults
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/creator-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        settings?: CreatorAboutSettings;
      };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || "Could not save creator settings.");
      }
      if (payload.settings) setForm(payload.settings);
      setNeedsMigration(false);
      setNotice("About page creator details saved.");
      window.setTimeout(() => setNotice(null), 3500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save creator settings."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="creator-about-settings-heading"
      className="rounded-[16px] border border-border bg-background p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="creator-about-settings-heading"
              className="text-[16px] font-semibold tracking-tight text-foreground"
            >
              About page creator card
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold text-primary">
              <ShieldCheck size={11} strokeWidth={2.2} aria-hidden="true" />
              <span>Admin</span>
            </span>
          </div>
          <p className="text-[13px] text-muted">
            Customize how your profile appears in the &ldquo;About the
            creator&rdquo; section on the About tab.
          </p>
        </div>

        <Link
          href="/about"
          className="btn-secondary inline-flex min-h-[36px] items-center gap-1.5 px-3 text-[12.5px] font-medium"
        >
          <span>Preview /about</span>
          <ExternalLink size={12.5} aria-hidden="true" />
        </Link>
      </div>

      {needsMigration && (
        <div
          role="status"
          className="mt-4 rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-800 dark:text-amber-300"
        >
          To persist changes, run{" "}
          <code className="font-mono">
            supabase/migrations/0006_site_settings.sql
          </code>{" "}
          once in your Supabase SQL Editor.
        </div>
      )}

      {loading ? (
        <p className="mt-4 text-[13px] text-muted">Loading creator settings…</p>
      ) : (
        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div className="flex items-center justify-between gap-4 rounded-[12px] bg-surface/60 px-4 py-3">
            <div>
              <p className="text-[13.5px] font-medium text-foreground">
                Show &ldquo;About the creator&rdquo; section
              </p>
              <p className="text-[12px] text-muted">
                Toggle visibility of your creator card on the About page.
              </p>
            </div>
            <AnimatedToggle
              checked={form.visible}
              onChange={() =>
                setForm((prev) => ({ ...prev, visible: !prev.visible }))
              }
              label="Show About the creator section"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Display name
              </span>
              <input
                type="text"
                maxLength={80}
                value={form.name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="Abhishek Kumar"
                className={INPUT_CLASS}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Handle
              </span>
              <input
                type="text"
                maxLength={50}
                value={form.handle}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, handle: e.target.value }))
                }
                placeholder="abhishek1734"
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-foreground">
              Creator bio
            </span>
            <textarea
              rows={3}
              maxLength={600}
              value={form.bio}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, bio: e.target.value }))
              }
              placeholder="Tell visitors who built Skills Gallery and why."
              className={INPUT_CLASS}
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Avatar URL
              </span>
              <input
                type="url"
                value={form.avatarUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, avatarUrl: e.target.value }))
                }
                placeholder="https://github.com/abhishek1734.png?size=160"
                className={INPUT_CLASS}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                GitHub profile URL
              </span>
              <input
                type="url"
                value={form.githubUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, githubUrl: e.target.value }))
                }
                placeholder="https://github.com/abhishek1734"
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Website URL <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                type="url"
                value={form.websiteUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, websiteUrl: e.target.value }))
                }
                placeholder="https://yoursite.com"
                className={INPUT_CLASS}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                X / Twitter handle{" "}
                <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                type="text"
                maxLength={50}
                value={form.twitterHandle}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    twitterHandle: e.target.value,
                  }))
                }
                placeholder="abhishek1734"
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Author page slug
              </span>
              <input
                type="text"
                maxLength={60}
                value={form.authorSlug}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, authorSlug: e.target.value }))
                }
                placeholder="abhishek1734"
                className={INPUT_CLASS}
              />
              <span className="block text-[11.5px] text-muted">
                Links to <code className="font-mono">/authors/{form.authorSlug || "abhishek1734"}</code>
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-foreground">
                Skills button label
              </span>
              <input
                type="text"
                maxLength={40}
                value={form.skillsButtonLabel}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    skillsButtonLabel: e.target.value,
                  }))
                }
                placeholder="Creator's skills"
                className={INPUT_CLASS}
              />
            </label>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-[10px] border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-700 dark:text-red-300"
            >
              {error}
            </p>
          )}

          {notice && (
            <p
              role="status"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-300"
            >
              <Check size={14} aria-hidden="true" />
              <span>{notice}</span>
            </p>
          )}

          <div className="pt-1">
            <button
              type="submit"
              disabled={saving}
              className="btn-primary inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-[13.5px] font-medium disabled:opacity-60"
            >
              {saving && (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              )}
              <span>{saving ? "Saving…" : "Save creator details"}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
