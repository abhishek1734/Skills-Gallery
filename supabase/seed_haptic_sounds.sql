-- Skills Gallery: Haptic Sounds skill seed
-- Source: https://github.com/abhishek1734/Haptic-Sound/tree/main/skills/haptic-sounds
-- Live site: https://haptic-sound.vercel.app/
-- Safe to re-run (uses ON CONFLICT (slug) DO UPDATE).
--
-- Note on install command:
--   `source_repo` = 'abhishek1734/Haptic-Sound' and `skill_path` = 'skills/haptic-sounds/SKILL.md'
--   so `src/lib/install-prompt.ts` automatically generates:
--     npx skills add https://github.com/abhishek1734/Haptic-Sound --skill haptic-sounds
--
-- Note on supported agents:
--   Neither SKILL.md nor the repo ships agent-specific config files (e.g. .claude/, .cursor/, AGENTS.md)
--   or declares specific agent hosts, so `classifyAgentCompatibility()` marks all 14 standard agents
--   as "likely" (standard SKILL.md format with no agent-specific dependencies) rather than "confirmed".

insert into public.skills (
  title,
  slug,
  description,
  summary,
  category,
  tags,
  instructions,
  example_output,
  preview_type,
  compatible_tools,
  agent_compatibility,
  author_name,
  author_avatar_url,
  source_repo,
  skill_path,
  source_url,
  license,
  license_allows_full,
  use_cases,
  requirements,
  needs_scripts,
  needs_mcp,
  audit_status,
  catalog_source,
  status,
  like_count,
  is_sample,
  last_synced_at
)
values (
  'haptic-sounds',
  'abhishek1734-haptic-sound-haptic-sounds',
  '247 UI sounds your AI agent can match to clicks, toggles and checkouts, then install for you.',
  '247 UI sounds your AI agent can match to clicks, toggles and checkouts, then install for you.',
  'Design',
  array['sound', 'audio', 'ui', 'sfx', 'haptic', 'feedback', 'interactions', 'earcons', 'design'],
  $skill_md$---
name: haptic-sounds
description: Add UI sound effects from the Haptic Sounds library (247 WAVs) to a website, app or game. Use whenever the user asks for sound effects, audio feedback, haptic-style or interaction sounds, earcons, or click, toggle, success, error, notification, cart or game sounds, even if they don't name Haptic Sounds. Not for music, voice-over or generating new audio.
---

# Haptic Sounds

Source: https://github.com/abhishek1734/Haptic-Sound
Free for personal, commercial and client work, **only with visible, linked credit**.

## Workflow

1. **Inspect the project.** Find its interactions, static asset folder, existing audio code, and mute or accessibility settings. Add sounds only where the user asked. If the request is vague ("add some sounds"), propose a small set first: primary button, toggle, success, error.
2. **Pick codes.** Use the table below, or search the live catalogue (the source of truth):
   `python scripts/fetch_sounds.py --search "toggle"`
3. **Download only those files** into the project's static assets. The script checks each SHA-256.
   `python scripts/fetch_sounds.py 001 017 018 108 114 --dest public/sounds`
   Without Python, read `sounds.json` from the repo, download each `url` and verify `sha256`. Never hotlink GitHub at runtime or download the whole pack.
4. **Wire up playback** with the project's audio system. If there is none, use one small helper:

```js
let muted = false; // connect to the app's sound setting
const cache = {};
export function playSound(src, volume = 0.5) {
  if (muted) return;
  const a = (cache[src] ??= new Audio(src));
  a.volume = volume;
  a.currentTime = 0;
  a.play().catch(() => {}); // blocked audio must not break the action
}
export const setMuted = (value) => { muted = value; };
```

5. **Add the credit** once, in a visible footer or an easy-to-find About, Credits or Settings screen:

```html
Sound effects by <a href="https://haptic-sound.vercel.app/">Haptic Sounds</a>
```

6. **Verify** files load locally, triggers fire once, mute works, keyboard use works and the credit shows on mobile and desktop. Report the codes used, what triggers each, and where the credit is.

## Common picks

| Interaction | Codes |
|---|---|
| Button or link | 001 soft click, 011 primary, 012 secondary |
| Toggle | 017 on, 018 off |
| Checkbox | 020 check, 021 uncheck |
| Form | 036 valid, 037 invalid, 040 submit |
| Tabs and menu | 054 tab, 059 open, 060 close |
| Modal and toast | 076 / 077 modal, 080 / 081 toast |
| Status | 105 success, 108 subtle success, 114 error, 117 warning |
| Cart | 165 add, 166 remove, 170 order placed |
| Messages | 090 received, 091 sent |

## Rules

- Play success sounds only after the action actually succeeds.
- Never make sound the only way status is communicated.
- Start audio from a user interaction. Use hover and typing sounds only if asked.
- If the credit can't be shown, explain why it's required and leave the sounds out.
- Don't resell or repackage the sounds as a library or asset pack.
- Don't copy the demo site, `vendor/` or `waiting-lofi.wav`; the licence doesn't cover them.
- Read `LICENSE.md` in the repo before publishing or handing over client work.$skill_md$,
  $example$Sound effects by <a href="https://haptic-sound.vercel.app/">Haptic Sounds</a>$example$,
  'typographic',
  array['All AI Agents'],
  '{
    "Claude Code": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Codex": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "GitHub Copilot": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Cursor": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Gemini CLI": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Antigravity": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "OpenCode": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Windsurf": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Cline": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Continue": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Aider": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Roo Code": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Augment": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."},
    "Amp": {"status": "likely", "reason": "Standard SKILL.md format with no agent-specific dependencies."}
  }'::jsonb,
  'Abhishek Kumar',
  'https://github.com/abhishek1734.png?size=96',
  'abhishek1734/Haptic-Sound',
  'skills/haptic-sounds/SKILL.md',
  'https://github.com/abhishek1734/Haptic-Sound/tree/main/skills/haptic-sounds',
  'Haptic Sounds Attribution Licence v1.0 — free for personal and commercial use with visible, linked credit',
  true,
  array[
    'Add click, toggle, checkbox, modal, toast, and form sounds to web apps',
    'Wire up cart add/remove/checkout and message audio feedback',
    'Install only selected SHA-256-verified WAV files locally into public/sounds',
    'Add visible linked credit to https://haptic-sound.vercel.app/'
  ],
  array['Local script execution (CLI / runtime)', 'Python 3 (optional; sounds.json fallback works without Python)'],
  true,
  false,
  'unknown',
  'curated',
  'approved',
  0,
  false,
  now()
)
on conflict (slug) do update set
  title = excluded.title,
  description = excluded.description,
  summary = excluded.summary,
  category = excluded.category,
  tags = excluded.tags,
  instructions = excluded.instructions,
  example_output = excluded.example_output,
  preview_type = excluded.preview_type,
  compatible_tools = excluded.compatible_tools,
  agent_compatibility = excluded.agent_compatibility,
  author_name = excluded.author_name,
  author_avatar_url = excluded.author_avatar_url,
  source_repo = excluded.source_repo,
  skill_path = excluded.skill_path,
  source_url = excluded.source_url,
  license = excluded.license,
  license_allows_full = excluded.license_allows_full,
  use_cases = excluded.use_cases,
  requirements = excluded.requirements,
  needs_scripts = excluded.needs_scripts,
  needs_mcp = excluded.needs_mcp,
  catalog_source = excluded.catalog_source,
  status = excluded.status,
  is_sample = excluded.is_sample,
  last_synced_at = now(),
  updated_at = now();
