-- Update Remove-ai-slop skill URL slug and link to its GitHub repository.
-- Run once in the Supabase SQL Editor.

update public.skills
set
  slug = 'remove-ai-slop',
  source_url = 'https://github.com/abhishek1734/remove-ai-slop',
  source_repo = 'abhishek1734/remove-ai-slop',
  skill_path = 'SKILL.md',
  updated_at = now()
where id = '963506c6-d35f-4b2d-9355-fa86aa3684fb'
   or slug = 'remove-ai-slop-nwbnw';
