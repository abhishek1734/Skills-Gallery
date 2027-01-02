-- Rename Design System Builder to Design System Architect, set clean slug,
-- link GitHub repository, and mark MIT license so full SKILL.md and download work.
-- Run once in the Supabase SQL Editor.

update public.skills
set
  title = 'Design System Architect',
  slug = 'design-system-architect',
  source_url = 'https://github.com/abhishek1734/design-system-architect',
  source_repo = 'abhishek1734/design-system-architect',
  skill_path = 'SKILL.md',
  license = 'MIT',
  license_allows_full = true,
  updated_at = now()
where id = 'e17518fb-2681-4c37-9828-b10d94230144'
   or slug = 'design-system-builder-qgco3';
