import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { SKILL_CATEGORIES, type SkillCategory } from "@/types/database";
import {
  classifyAgentCompatibility,
  isPermissiveLicense,
} from "@/lib/ingest/compatibility";
import {
  MAX_BINARY_FILE_BYTES,
  MAX_BUNDLE_FILES,
  MAX_TEXT_FILE_BYTES,
  inferMimeType,
  type BundleFileRecord,
} from "@/lib/skill-draft";
import { isAllowedSkillPath, sanitizeRelativePath } from "@/lib/skill-validator";

const MAX_SUBMISSIONS_PER_24H = 5;
const MAX_AUTHOR_NAME_LENGTH = 80;

function toSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || "skill"}-${suffix}`;
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Please sign in to submit a skill." },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  const categoryRaw = typeof body.category === "string" ? body.category : "";
  const instructions =
    typeof body.instructions === "string" ? body.instructions.trim() : "";
  const exampleOutput =
    typeof body.example_output === "string"
      ? body.example_output.trim() || null
      : null;
  const sourceUrlRaw =
    typeof body.source_url === "string" ? body.source_url.trim() : "";
  const license =
    typeof body.license === "string" && body.license.trim()
      ? body.license.trim().slice(0, 120)
      : null;
  const previewUrlRaw =
    typeof body.preview_url === "string" ? body.preview_url.trim() : "";
  const authorNameRaw =
    typeof body.author_name === "string" ? body.author_name.trim() : "";
  const authorName =
    authorNameRaw.slice(0, MAX_AUTHOR_NAME_LENGTH) ||
    (user.user_metadata?.full_name as string | undefined)?.trim() ||
    (user.user_metadata?.name as string | undefined)?.trim() ||
    user.email?.split("@")[0] ||
    null;

  // Enforce right_to_share checkbox when passed (explicit false or submit form requires true)
  if (body.right_to_share === false) {
    return NextResponse.json(
      { error: "Please confirm you have the right to share this skill." },
      { status: 400 }
    );
  }

  const tags = Array.isArray(body.tags)
    ? body.tags
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim().toLowerCase().slice(0, 32))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  const declaredTools = Array.isArray(body.compatible_tools)
    ? Array.from(
        new Set(
          body.compatible_tools
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim().slice(0, 40))
            .filter(Boolean)
        )
      ).slice(0, 14)
    : [];

  if (title.length < 3 || title.length > 100) {
    return NextResponse.json(
      { error: "Title must be between 3 and 100 characters." },
      { status: 400 }
    );
  }

  if (description.length < 10 || description.length > 300) {
    return NextResponse.json(
      { error: "Summary must be between 10 and 300 characters." },
      { status: 400 }
    );
  }

  if (!SKILL_CATEGORIES.includes(categoryRaw as SkillCategory)) {
    return NextResponse.json(
      { error: "Please choose a valid category." },
      { status: 400 }
    );
  }

  if (instructions.length < 20 || instructions.length > 50000) {
    return NextResponse.json(
      { error: "Instructions must be between 20 and 50,000 characters." },
      { status: 400 }
    );
  }

  if (sourceUrlRaw && !isValidHttpsUrl(sourceUrlRaw)) {
    return NextResponse.json(
      { error: "Source URL must start with https://." },
      { status: 400 }
    );
  }

  if (previewUrlRaw && !isValidHttpsUrl(previewUrlRaw)) {
    return NextResponse.json(
      { error: "Preview image URL must start with https://." },
      { status: 400 }
    );
  }

  const derivedSourceRepo =
    sourceUrlRaw.match(/github\.com\/([^/?#]+\/[^/?#]+)/i)?.[1]?.replace(/\.git$/i, "") ||
    null;

  // Validate optional supporting bundle files (never execute uploaded scripts)
  const rawBundleFiles = Array.isArray(body.bundle_files) ? body.bundle_files : [];
  if (rawBundleFiles.length > MAX_BUNDLE_FILES) {
    return NextResponse.json(
      { error: `Too many supporting files (max ${MAX_BUNDLE_FILES}).` },
      { status: 400 }
    );
  }

  const slug = toSlug(title);
  const storedBundleFiles: BundleFileRecord[] = [];
  const uploadedStoragePaths: string[] = [];
  const seenPaths = new Set<string>();
  let needsScripts = false;

  for (const raw of rawBundleFiles) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.path !== "string") continue;

    const safePath = sanitizeRelativePath(rec.path);
    if (!safePath) {
      return NextResponse.json(
        { error: `Unsafe file path blocked: "${rec.path}".` },
        { status: 400 }
      );
    }

    const allowed = isAllowedSkillPath(safePath);
    if (!allowed.ok || safePath === "SKILL.md") {
      return NextResponse.json(
        { error: allowed.reason || `Disallowed supporting file path: "${safePath}".` },
        { status: 400 }
      );
    }

    if (seenPaths.has(safePath)) continue;
    seenPaths.add(safePath);

    if (safePath.startsWith("scripts/")) {
      needsScripts = true;
    }

    const mimeType =
      typeof rec.mimeType === "string" && rec.mimeType.trim()
        ? rec.mimeType.trim().slice(0, 80)
        : inferMimeType(safePath);

    if (rec.kind === "binary") {
      if (!safePath.startsWith("assets/")) {
        return NextResponse.json(
          { error: `Binary files are only allowed inside assets/ ("${safePath}").` },
          { status: 400 }
        );
      }
      if (typeof rec.dataBase64 !== "string" || !rec.dataBase64) {
        continue;
      }

      const fileBuffer = Buffer.from(rec.dataBase64, "base64");
      if (fileBuffer.byteLength > MAX_BINARY_FILE_BYTES) {
        return NextResponse.json(
          {
            error: `Binary asset "${safePath}" exceeds ${Math.round(
              MAX_BINARY_FILE_BYTES / 1000
            )} KB limit.`,
          },
          { status: 400 }
        );
      }

      const storagePath = `${user.id}/${slug}/${safePath}`;
      const { error: uploadErr } = await supabase.storage
        .from("skill-bundles")
        .upload(storagePath, fileBuffer, {
          contentType: mimeType,
          upsert: false,
        });

      if (uploadErr) {
        // Clean up any files uploaded earlier in this request
        if (uploadedStoragePaths.length > 0) {
          await supabase.storage.from("skill-bundles").remove(uploadedStoragePaths);
        }
        return NextResponse.json(
          {
            error: `Could not store asset "${safePath}": ${uploadErr.message}. Run migration 0005_skill_bundle_files.sql in Supabase first.`,
          },
          { status: 500 }
        );
      }

      uploadedStoragePaths.push(storagePath);
      storedBundleFiles.push({
        path: safePath,
        type: mimeType,
        size: fileBuffer.byteLength,
        kind: "binary",
        storage_path: storagePath,
      });
    } else {
      const content = typeof rec.content === "string" ? rec.content : "";
      const sizeBytes = Buffer.byteLength(content, "utf8");
      if (sizeBytes > MAX_TEXT_FILE_BYTES) {
        return NextResponse.json(
          {
            error: `File "${safePath}" exceeds ${Math.round(
              MAX_TEXT_FILE_BYTES / 1000
            )} KB limit.`,
          },
          { status: 400 }
        );
      }
      storedBundleFiles.push({
        path: safePath,
        type: mimeType,
        size: sizeBytes,
        kind: "text",
        content,
      });
    }
  }

  // Per-user rate limit: max 5 submissions in the last 24 hours
  const dayAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: recentCount, error: countErr } = await supabase
    .from("skills")
    .select("id", { count: "exact", head: true })
    .eq("author_id", user.id)
    .gte("created_at", dayAgoIso);

  if (!countErr && (recentCount ?? 0) >= MAX_SUBMISSIONS_PER_24H) {
    if (uploadedStoragePaths.length > 0) {
      await supabase.storage.from("skill-bundles").remove(uploadedStoragePaths);
    }
    return NextResponse.json(
      {
        error: `Rate limit reached: you can submit up to ${MAX_SUBMISSIONS_PER_24H} skills per 24 hours.`,
      },
      { status: 429 }
    );
  }

  const compatibility = classifyAgentCompatibility({
    rawMarkdown: instructions,
    description,
    declaredTools,
    repoFiles: storedBundleFiles.map((f) => f.path),
  });

  const insertRow: Record<string, unknown> = {
    title,
    slug,
    description,
    summary: description,
    category: categoryRaw as SkillCategory,
    tags,
    instructions,
    example_output: exampleOutput,
    preview_url: previewUrlRaw || null,
    preview_type: previewUrlRaw ? "image" : "artwork",
    compatible_tools: declaredTools,
    agent_compatibility: compatibility,
    author_id: user.id,
    author_name: authorName,
    source_repo: derivedSourceRepo,
    source_url: sourceUrlRaw || null,
    license,
    license_allows_full: isPermissiveLicense(license),
    needs_scripts: needsScripts,
    status: "pending",
    is_sample: false,
    catalog_source: "community",
  };

  if (storedBundleFiles.length > 0) {
    insertRow.bundle_files = storedBundleFiles;
  }

  const { data, error } = await supabase
    .from("skills")
    .insert(insertRow)
    .select("id, slug, status")
    .single();

  if (error) {
    if (uploadedStoragePaths.length > 0) {
      await supabase.storage.from("skill-bundles").remove(uploadedStoragePaths);
    }
    if (error.message.includes("bundle_files")) {
      return NextResponse.json(
        {
          error:
            "Supporting files storage isn't set up in the database yet. Run supabase/migrations/0005_skill_bundle_files.sql once in your Supabase SQL Editor, then try submitting again.",
        },
        { status: 500 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, skill: data }, { status: 201 });
}
