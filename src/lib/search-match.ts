export interface SearchableSkillFields {
  title: string;
  slug?: string | null;
  author_name?: string | null;
  source_repo?: string | null;
  summary?: string | null;
  description?: string | null;
  tags?: string[] | null;
}

/**
 * Normalizes text for search: lowercases and treats hyphens, underscores,
 * slashes, and punctuation as spaces so "remove ai slop" matches "Remove-ai-slop".
 */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[-_/.,:;()[\]{}'"`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits a raw search query into normalized tokens. */
export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  return normalized.split(" ").filter(Boolean);
}

/**
 * Returns true if `a` and `b` are within Damerau-Levenshtein edit distance 1
 * (single substitution, insertion, deletion, or adjacent transposition).
 * Runs in O(n) with zero allocations.
 */
export function isWithinEditDistance1(a: string, b: string): boolean {
  if (a === b) return true;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;

  // Same length: allow 1 substitution OR 1 adjacent transposition
  if (lenA === lenB) {
    let i = 0;
    while (i < lenA && a[i] === b[i]) i++;
    if (i === lenA) return true;

    // Adjacent transposition: a[i] === b[i+1] && a[i+1] === b[i]
    if (i + 1 < lenA && a[i] === b[i + 1] && a[i + 1] === b[i]) {
      let j = i + 2;
      while (j < lenA && a[j] === b[j]) j++;
      return j === lenA;
    }

    // Single substitution
    let j = i + 1;
    while (j < lenA && a[j] === b[j]) j++;
    return j === lenA;
  }

  // Length differs by 1: allow 1 insertion/deletion
  const shorter = lenA < lenB ? a : b;
  const longer = lenA < lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Returns true if a single query token matches a normalized field string or its words.
 * - Tokens <= 3 chars require an exact word match (so "ui" doesn't match "build").
 * - Tokens >= 4 chars allow substring match OR edit-distance <= 1 against any word.
 */
function tokenMatchesWords(
  token: string,
  normalizedText: string,
  words: string[]
): boolean {
  if (!normalizedText) return false;

  if (token.length <= 3) {
    return words.some((w) => w === token);
  }

  if (normalizedText.includes(token)) return true;

  // Lightweight 1-letter typo tolerance for words of length >= 4
  return words.some((w) => {
    if (w.length < 3 || Math.abs(w.length - token.length) > 1) return false;
    return isWithinEditDistance1(token, w);
  });
}

function buildSearchHaystack(skill: SearchableSkillFields) {
  const titleNorm = normalizeSearchText(skill.title || "");
  const slugNorm = normalizeSearchText(skill.slug || "");
  const authorNorm = normalizeSearchText(skill.author_name || "");
  const repoNorm = normalizeSearchText(skill.source_repo || "");
  const descNorm = normalizeSearchText(
    `${skill.summary || ""} ${skill.description || ""}`
  );
  const tagsNorm = (skill.tags ?? [])
    .map((t) => normalizeSearchText(t))
    .filter(Boolean)
    .join(" ");

  const primaryNorm = `${titleNorm} ${slugNorm} ${tagsNorm} ${authorNorm} ${repoNorm}`.trim();
  const fullNorm = `${primaryNorm} ${descNorm}`.trim();
  const primaryWords = primaryNorm ? primaryNorm.split(" ") : [];
  const fullWords = fullNorm ? fullNorm.split(" ") : [];

  return {
    titleNorm,
    slugNorm,
    authorNorm,
    repoNorm,
    descNorm,
    tagsNorm,
    fullNorm,
    primaryWords,
    fullWords,
  };
}

/**
 * Checks whether a skill matches a normal search query with:
 * - hyphen/underscore normalization ("remove ai slop" -> "Remove-ai-slop")
 * - per-word matching across title, slug, tags, author, repo, summary, description
 * - lightweight 1-edit typo tolerance for words >= 4 chars ("slope" -> "slop")
 */
export function matchesNormalizedSearch(
  skill: SearchableSkillFields,
  rawQuery: string
): boolean {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return true;

  const h = buildSearchHaystack(skill);
  if (h.fullNorm.includes(normalizedQuery)) return true;

  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return true;

  return tokens.every((token) =>
    tokenMatchesWords(token, h.fullNorm, h.fullWords)
  );
}

/**
 * Scores a matching skill so exact title/slug/phrase matches rank above
 * partial or typo-tolerant matches. Returns 0 when the skill does not match.
 */
export function scoreNormalizedSearch(
  skill: SearchableSkillFields,
  rawQuery: string
): number {
  const normalizedQuery = normalizeSearchText(rawQuery);
  if (!normalizedQuery) return 0;

  const h = buildSearchHaystack(skill);
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) return 0;

  let score = 0;

  // Phrase-level bonuses (normalized, so hyphens match spaces)
  if (h.titleNorm === normalizedQuery) score += 100;
  else if (h.titleNorm.includes(normalizedQuery)) score += 60;
  else if (h.slugNorm.includes(normalizedQuery)) score += 50;
  else if (h.tagsNorm.includes(normalizedQuery)) score += 35;
  else if (h.authorNorm.includes(normalizedQuery) || h.repoNorm.includes(normalizedQuery)) score += 28;
  else if (h.descNorm.includes(normalizedQuery)) score += 18;

  // Token-level scoring (every token must match to count)
  let matchedAll = true;
  for (const token of tokens) {
    let tokenScore = 0;
    if (h.titleNorm.includes(token)) tokenScore = Math.max(tokenScore, 14);
    else if (h.slugNorm.includes(token)) tokenScore = Math.max(tokenScore, 12);
    else if (h.tagsNorm.includes(token)) tokenScore = Math.max(tokenScore, 10);
    else if (h.authorNorm.includes(token) || h.repoNorm.includes(token)) tokenScore = Math.max(tokenScore, 8);
    else if (h.descNorm.includes(token)) tokenScore = Math.max(tokenScore, 5);
    else if (token.length >= 4 && tokenMatchesWords(token, h.fullNorm, h.fullWords)) {
      // Fuzzy 1-edit match — lower weight than exact substring
      tokenScore = tokenMatchesWords(token, `${h.titleNorm} ${h.slugNorm}`, `${h.titleNorm} ${h.slugNorm}`.split(" "))
        ? 7
        : 3;
    }

    if (tokenScore === 0) {
      matchedAll = false;
      break;
    }
    score += tokenScore;
  }

  return matchedAll ? score : 0;
}

/**
 * Extracts safe PostgREST search terms for fetching candidate rows from Supabase.
 * Includes normalized tokens plus trimmed stems for words >= 5 chars so typos like
 * "slope" still retrieve "slop" rows from Postgres for exact JS fuzzy scoring.
 */
export function buildSupabaseCandidateTerms(rawQuery: string): string[] {
  const tokens = tokenizeSearchQuery(rawQuery);
  const terms = new Set<string>();

  for (const token of tokens) {
    const clean = token.replace(/[^a-z0-9]/gi, "");
    if (clean.length < 2) continue;
    terms.add(clean);
    if (clean.length >= 5) {
      terms.add(clean.slice(0, -1));
    }
  }

  // Keep terms capped to avoid overly large PostgREST OR clauses
  return Array.from(terms).slice(0, 6);
}

/**
 * Returns per-token synonym/stem groups so /api/skills can chain `.or()` (SQL AND)
 * across tokens. This prevents common words like "ai" or "design" from filling up
 * the candidate pool and hiding newer skills with 0 installs (e.g. "Remove-ai-slop").
 */
export function buildSupabaseTokenGroups(rawQuery: string): string[][] {
  const tokens = tokenizeSearchQuery(rawQuery);
  const groups: string[][] = [];

  for (const token of tokens) {
    const clean = token.replace(/[^a-z0-9]/gi, "");
    if (clean.length < 2) continue;
    const group = new Set<string>([clean]);
    if (clean.length >= 5) {
      group.add(clean.slice(0, -1));
    }
    groups.push(Array.from(group));
    if (groups.length >= 5) break;
  }

  return groups;
}
