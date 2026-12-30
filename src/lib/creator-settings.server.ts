import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import {
  CREATOR_SETTINGS_KEY,
  DEFAULT_CREATOR_SETTINGS,
  sanitizeCreatorSettings,
  type CreatorAboutSettings,
} from "@/lib/creator-settings";

/**
 * Server-only cached loader for customizable About the creator settings.
 * Falls back cleanly to defaults if the site_settings migration hasn't been run yet.
 */
export async function getCreatorAboutSettings(): Promise<CreatorAboutSettings> {
  "use cache";
  cacheLife("minutes");
  cacheTag("creator-about");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return DEFAULT_CREATOR_SETTINGS;

  try {
    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false },
    });
    const { data, error } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", CREATOR_SETTINGS_KEY)
      .maybeSingle();

    if (error || !data?.value) return DEFAULT_CREATOR_SETTINGS;
    return sanitizeCreatorSettings(
      data.value as Partial<CreatorAboutSettings>
    );
  } catch {
    return DEFAULT_CREATOR_SETTINGS;
  }
}
