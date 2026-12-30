import type { Metadata } from "next";
import Link from "next/link";
import { FadeIn } from "@/components/FadeIn";
import { PageShell } from "@/components/PageShell";
import { getCreatorAboutSettings } from "@/lib/creator-settings.server";

export const metadata: Metadata = {
  title: "About — Skills Gallery",
  description:
    "Learn what Skills Gallery is and how to share a reusable AI skill.",
};

export default async function AboutPage() {
  const creator = await getCreatorAboutSettings();

  return (
    <PageShell activePage="about">
      <FadeIn>
        <article className="mx-auto max-w-2xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <h1 className="text-[28px] font-medium leading-tight tracking-tight text-foreground">
            About Skills Gallery
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted">
            Skills Gallery is a curated collection of reusable AI skills and
            prompts for writing, coding, design, research, marketing, and
            productivity. Each entry works across AI agents and can be copied or
            downloaded as Markdown in one click.
          </p>

          <section className="mt-10 border-t border-border pt-8">
            <h2 className="text-[18px] font-medium text-foreground">
              How skills are shared
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Every skill in the gallery is reviewed before it becomes public.
              Only publish instructions you wrote or have permission to share,
              and always credit the original author and license.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/"
                className="btn-primary inline-flex items-center px-4 py-2 text-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Browse skills
              </Link>
              <Link
                href="/submit#guidelines"
                className="btn-secondary inline-flex items-center px-4 py-2 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Submission guidelines
              </Link>
            </div>
          </section>

          <section className="mt-10 border-t border-border pt-8">
            <h2 className="text-[18px] font-medium text-foreground">
              Using a skill
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] leading-relaxed text-muted">
              <li>Open a skill card to read its instructions and example output.</li>
              <li>
                Click <strong className="font-medium text-foreground">Copy skill</strong> or{" "}
                <strong className="font-medium text-foreground">Download .md</strong>.
              </li>
              <li>Paste the instructions into your AI agent or save the file into your skills folder.</li>
            </ol>
          </section>

          {creator.visible && (
            <section className="mt-10 border-t border-border pt-8">
              <h2 className="text-[18px] font-medium text-foreground">
                About the creator
              </h2>
              <div className="mt-4 flex flex-col gap-4 rounded-[14px] border border-border bg-surface/50 p-5 sm:flex-row sm:items-start">
                {creator.avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={creator.avatarUrl}
                    alt={creator.name}
                    width={64}
                    height={64}
                    className="h-16 w-16 shrink-0 rounded-[14px] border border-border object-cover"
                  />
                )}
                <div className="min-w-0 space-y-2">
                  <div>
                    <h3 className="text-[16px] font-semibold text-foreground">
                      {creator.name}
                    </h3>
                    <p className="text-[13px] text-muted">@{creator.handle}</p>
                  </div>
                  {creator.bio && (
                    <p className="text-[14px] leading-relaxed text-muted">
                      {creator.bio}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {creator.githubUrl && (
                      <a
                        href={creator.githubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex items-center px-3.5 py-1.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        GitHub profile
                      </a>
                    )}
                    {creator.websiteUrl && (
                      <a
                        href={creator.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex items-center px-3.5 py-1.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        Website
                      </a>
                    )}
                    {creator.twitterHandle && (
                      <a
                        href={`https://x.com/${encodeURIComponent(creator.twitterHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex items-center px-3.5 py-1.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        X (@{creator.twitterHandle})
                      </a>
                    )}
                    <Link
                      href={`/authors/${encodeURIComponent(creator.authorSlug)}`}
                      className="btn-secondary inline-flex items-center px-3.5 py-1.5 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {creator.skillsButtonLabel || "Creator's skills"}
                    </Link>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section id="sponsor" className="mt-10 scroll-mt-20 border-t border-border pt-8">
            <h2 className="text-[18px] font-medium text-foreground">
              Sponsor Skills Gallery
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Skills Gallery currently has no sponsors. If you build AI tools or
              developer products and want to appear in the sidebar sponsor slot,
              reach out through the GitHub repository to reserve a spot.
            </p>
            <div className="mt-5">
              <a
                href="https://github.com/abhishek1734/Skills-Gallery"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex items-center px-4 py-2 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Get in touch on GitHub
              </a>
            </div>
          </section>
        </article>
      </FadeIn>
    </PageShell>
  );
}
