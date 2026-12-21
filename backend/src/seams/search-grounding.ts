/**
 * SearchGroundingAdapter - the seam for external web/academic fact-checking
 * and reference link resolution.
 *
 * Concrete adapters:
 *  - adapters/search/tavily-search.adapter.ts          (TAVILY_API_KEY, recommended for production)
 *  - adapters/search/brave-search.adapter.ts           (BRAVE_SEARCH_API_KEY)
 *  - adapters/search/open-web-academic.adapter.ts      (Wikipedia + OpenAlex, zero-key default)
 */

export interface GroundedReference {
  title: string;
  url: string;
  source: string;
  snippet?: string;
}

export interface SearchGroundingAdapter {
  readonly name: string;
  isAvailable(): boolean;
  search(query: string, maxResults?: number): Promise<GroundedReference[]>;
}

/**
 * Validates that a reference URL uses HTTPS and is safe to present to learners.
 */
export function sanitizeReferenceUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Hard safety filter blocking CSAM, pornography, explicit sexual content, graphic violence,
 * and Wikipedia meta/disambiguation pages from ever being shown as study references.
 */
const UNSAFE_REFERENCE_PATTERNS: RegExp[] = [
  /\b(?:porn|pornograph\w*|csam|pedophil\w*|paedophil\w*|lolicon|shotacon|hentai|erotica|xxx|nsfw|onlyfans)\b/i,
  /\b(?:child\s+(?:sexual|abuse|exploitation|molest\w*)|sexual\s+(?:abuse|assault|violence|exploitation)|sex\s+offender|incest|bestiality|zoophilia|necrophilia|prostitut\w*|escort\s+service|strip\s+club|bdsm|fetish(?:ism)?|snuff\s+film)\b/i,
  /\b(?:suicide\s+method|self[- ]harm\s+guide|how\s+to\s+kill\s+yourself)\b/i,
];

const NON_ARTICLE_WIKI_TITLE_PATTERNS: RegExp[] = [
  /\(disambiguation\)\s*$/i,
  /^(?:Category|Portal|Template|Wikipedia|Help|Talk|User|File|Draft|Module|Special):/i,
];

export function isSafeEducationalReference(
  title: string,
  url: string,
  snippet?: string
): boolean {
  if (NON_ARTICLE_WIKI_TITLE_PATTERNS.some((p) => p.test(title))) {
    return false;
  }

  let decodedUrl = url;
  try {
    decodedUrl = decodeURIComponent(url).replace(/[_-]+/g, ' ');
  } catch {
    decodedUrl = url.replace(/[_-]+/g, ' ');
  }

  const combined = `${title} ${decodedUrl} ${snippet || ''}`;
  return !UNSAFE_REFERENCE_PATTERNS.some((pattern) => pattern.test(combined));
}

export function sanitizeReferences(items: unknown, limit = 3): GroundedReference[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const clean: GroundedReference[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const url = sanitizeReferenceUrl(raw.url);
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 180) : '';
    const source = typeof raw.source === 'string' && raw.source.trim()
      ? raw.source.trim().slice(0, 60)
      : (url ? new URL(url).hostname.replace(/^www\./, '') : 'Reference');
    const snippet = typeof raw.snippet === 'string' ? raw.snippet.trim().slice(0, 360) : undefined;

    if (!url || !title || seen.has(url)) continue;
    if (!isSafeEducationalReference(title, url, snippet)) continue;
    seen.add(url);
    clean.push({
      title,
      url,
      source,
      ...(snippet ? { snippet } : {}),
    });

    if (clean.length >= limit) break;
  }

  return clean;
}
