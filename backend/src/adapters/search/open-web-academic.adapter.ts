import { GroundedReference, SearchGroundingAdapter, sanitizeReferences } from '@/seams/search-grounding';
import { logger } from '@/shared/utils/logger';

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * OpenWebAcademicSearchAdapter - zero-key production fallback combining
 * Wikipedia's encyclopedia search API and OpenAlex's scholarly works index.
 */
export class OpenWebAcademicSearchAdapter implements SearchGroundingAdapter {
  readonly name = 'wikipedia-openalex';

  isAvailable(): boolean {
    return true;
  }

  async search(query: string, maxResults = 3): Promise<GroundedReference[]> {
    const cleanQuery = query.trim().slice(0, 180);
    if (!cleanQuery) return [];

    const [wikiResult, openAlexResult] = await Promise.allSettled([
      this.searchWikipedia(cleanQuery, Math.min(maxResults, 2)),
      this.searchOpenAlex(cleanQuery, 1),
    ]);

    const combined: GroundedReference[] = [];
    if (wikiResult.status === 'fulfilled') {
      combined.push(...wikiResult.value);
    }
    if (openAlexResult.status === 'fulfilled') {
      combined.push(...openAlexResult.value);
    }

    return sanitizeReferences(combined, maxResults);
  }

  private async searchWikipedia(query: string, limit: number): Promise<GroundedReference[]> {
    try {
      const fetchLimit = Math.min(Math.max(limit * 3, 5), 8);
      const url = new URL('https://en.wikipedia.org/w/api.php');
      url.searchParams.set('action', 'query');
      url.searchParams.set('list', 'search');
      url.searchParams.set('srsearch', query);
      url.searchParams.set('srlimit', String(fetchLimit));
      url.searchParams.set('format', 'json');
      url.searchParams.set('utf8', '1');

      const response = await fetch(url.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SomaStudyPartner/1.0 (https://soma-study-partner.vercel.app)',
        },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(3500) : undefined,
      });

      if (!response.ok) return [];
      const data = (await response.json()) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      };

      const hits = data.query?.search ?? [];
      const candidates = hits
        .filter((hit) => typeof hit.title === 'string' && hit.title.trim().length > 0)
        .filter((hit) => !/\(disambiguation\)\s*$/i.test(hit.title!.trim()))
        .map((hit) => {
          const title = hit.title!.trim();
          const slug = encodeURIComponent(title.replace(/\s+/g, '_'));
          return {
            title,
            url: `https://en.wikipedia.org/wiki/${slug}`,
            source: 'Wikipedia',
            snippet: hit.snippet ? stripHtmlTags(hit.snippet) : undefined,
          };
        });
      return sanitizeReferences(candidates, Math.max(1, limit));
    } catch (err: any) {
      logger.debug('[OpenWebAcademicSearchAdapter] Wikipedia search skipped', { error: err?.message });
      return [];
    }
  }

  private async searchOpenAlex(query: string, limit: number): Promise<GroundedReference[]> {
    try {
      const url = new URL('https://api.openalex.org/works');
      url.searchParams.set('search', query);
      url.searchParams.set('per-page', String(Math.max(1, limit)));
      url.searchParams.set('select', 'display_name,doi,id,primary_location');

      const response = await fetch(url.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SomaStudyPartner/1.0 (mailto:adeptswe@gmail.com)',
        },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(3500) : undefined,
      });

      if (!response.ok) return [];
      const data = (await response.json()) as {
        results?: Array<{
          display_name?: string;
          doi?: string;
          id?: string;
          primary_location?: { landing_page_url?: string };
        }>;
      };

      return (data.results ?? [])
        .map((work) => {
          const landingUrl = work.primary_location?.landing_page_url || work.doi || work.id || '';
          return {
            title: (work.display_name || 'Academic Reference').trim(),
            url: landingUrl,
            source: 'OpenAlex',
          };
        })
        .filter((ref) => Boolean(ref.url));
    } catch (err: any) {
      logger.debug('[OpenWebAcademicSearchAdapter] OpenAlex search skipped', { error: err?.message });
      return [];
    }
  }
}
