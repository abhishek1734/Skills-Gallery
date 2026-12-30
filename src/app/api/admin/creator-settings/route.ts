import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import {
  CREATOR_SETTINGS_KEY,
  DEFAULT_CREATOR_SETTINGS,
  sanitizeCreatorSettings,
  type CreatorAboutSettings,
} from "@/lib/creator-settings";
import { createClient } from "@/lib/supabase/server";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { supabase, error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== "admin") {
    return { supabase, error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { supabase, error: null };
}

export async function GET() {
  const { supabase, error } = await requireAdmin();
  if (error) return error;

  const { data, error: queryErr } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", CREATOR_SETTINGS_KEY)
    .maybeSingle();

  if (queryErr) {
    return NextResponse.json({
      ok: true,
      settings: DEFAULT_CREATOR_SETTINGS,
      needsMigration: true,
    });
  }

  return NextResponse.json({
    ok: true,
    settings: data?.value
      ? sanitizeCreatorSettings(data.value as Partial<CreatorAboutSettings>)
      : DEFAULT_CREATOR_SETTINGS,
    needsMigration: false,
  });
}

export async function PUT(req: Request) {
  const { supabase, error } = await requireAdmin();
  if (error) return error;

  const body = (await req.json()) as Partial<CreatorAboutSettings>;
  const settings = sanitizeCreatorSettings(body);

  const { error: upsertErr } = await supabase.from("site_settings").upsert(
    {
      key: CREATOR_SETTINGS_KEY,
      value: settings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );

  if (upsertErr) {
    if (upsertErr.message.includes("site_settings")) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Run supabase/migrations/0006_site_settings.sql once in your Supabase SQL Editor to enable saving About page settings.",
        },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { ok: false, error: upsertErr.message },
      { status: 500 }
    );
  }

  revalidateTag("creator-about", "max");
  return NextResponse.json({ ok: true, settings });
}
