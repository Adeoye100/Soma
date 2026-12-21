import {
  GroundedReference,
  SearchGroundingAdapter,
  sanitizeReferences,
} from '@/seams/search-grounding';
import { TavilySearchAdapter } from '@/adapters/search/tavily-search.adapter';
import { BraveSearchAdapter } from '@/adapters/search/brave-search.adapter';
import { OpenWebAcademicSearchAdapter } from '@/adapters/search/open-web-academic.adapter';
import { logger } from '@/shared/utils/logger';

export interface MaterialFactCheckResult {
  references: GroundedReference[];
  promptContext: string;
  providerUsed: string | null;
}

export interface FactCheckQuestionLike {
  question_text: string;
  correct_answer: string;
  topic?: string;
  subject?: string;
  references?: GroundedReference[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'what', 'which',
  'when', 'where', 'does', 'have', 'been', 'were', 'they', 'their', 'there', 'would',
  'could', 'should', 'between', 'following', 'statement', 'correctly', 'describes',
  'according', 'material', 'materials', 'notes', 'study', 'lecture', 'chapter', 'section',
  'general', 'true', 'false', 'none', 'above', 'below', 'most', 'best', 'used', 'using',
  'called', 'known', 'given', 'single', 'located', 'very', 'top', 'bottom', 'designation',
  'child', 'children', 'parent', 'parents', 'item', 'items', 'thing', 'things', 'example',
  'examples', 'figure', 'diagram', 'slide', 'page', 'introduction', 'overview', 'summary',
  'conclusion', 'definition', 'types', 'basic', 'basics', 'part', 'unit', 'week', 'course',
  'module', 'content', 'question', 'answer', 'correct', 'option', 'options',
]);

function extractKeyTokens(text: string, maxTerms = 8): string[] {
  const tokens = text
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !STOP_WORDS.has(t.toLowerCase()));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(token);
    if (unique.length >= maxTerms) break;
  }
  return unique;
}

function extractKeyTerms(text: string, maxTerms = 5): string {
  return extractKeyTokens(text, maxTerms).join(' ');
}

const GENERIC_DOMAIN_WORDS = new Set([
  'data', 'structure', 'system', 'process', 'method', 'theory', 'concept', 'model',
  'analysis', 'design', 'function', 'value', 'type', 'form', 'level', 'state', 'group',
  'order', 'class', 'object', 'element', 'number', 'line', 'point', 'time', 'space',
]);

function normalizeStem(word: string): string {
  const lower = word.toLowerCase();
  if (lower.length > 4 && lower.endsWith('ies')) return `${lower.slice(0, -3)}y`;
  if (lower.length > 4 && lower.endsWith('es')) return lower.slice(0, -2);
  if (lower.length > 3 && lower.endsWith('s')) return lower.slice(0, -1);
  return lower;
}

function tokenizeNormalized(text: string): string[] {
  const raw = text
    .replace(/[^\w\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of raw) {
    if (w === 'the' || w === 'and' || w === 'for' || w === 'with' || w === 'from' || w === 'into') continue;
    const stem = normalizeStem(w);
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push(stem);
  }
  return out;
}

/**
 * Checks whether a candidate reference genuinely overlaps with the academic context
 * (subject + topic + question + answer) so off-topic hits (e.g. "Materials and Structures"
 * for a Binary Tree question) are discarded instead of attached.
 */
export function isReferenceRelevantToContext(
  ref: GroundedReference,
  contextText: string
): boolean {
  const contextStems = new Set(
    extractKeyTokens(contextText, 24).map(normalizeStem)
  );
  if (contextStems.size === 0) return false;

  // Keep all meaningful words in the article title (without dropping words like "materials")
  // and deduplicate by stem so "structure"/"structures" can never be double-counted.
  const titleStems = tokenizeNormalized(ref.title);
  const snippetStems = new Set(
    extractKeyTokens(ref.snippet || '', 40).map(normalizeStem)
  );

  const matchedTitleStems = titleStems.filter((stem) => contextStems.has(stem));
  const specificTitleMatches = matchedTitleStems.filter(
    (stem) => !GENERIC_DOMAIN_WORDS.has(stem)
  );
  const matchedSnippetStems = Array.from(snippetStems).filter((stem) =>
    contextStems.has(stem)
  );
  const specificSnippetMatches = matchedSnippetStems.filter(
    (stem) => !GENERIC_DOMAIN_WORDS.has(stem)
  );

  // At least 2 distinct matched stems in the title, with at least 1 specific domain term
  if (matchedTitleStems.length >= 2 && specificTitleMatches.length >= 1) {
    return true;
  }

  // 1 specific domain term in the title (e.g. "InnoDB", "Recursion", "Mitosis")
  if (specificTitleMatches.length >= 1) {
    const combinedSpecific = new Set([...specificTitleMatches, ...specificSnippetMatches]);
    if (combinedSpecific.size >= 2) return true;
    if (titleStems.length === 1 && specificTitleMatches[0].length >= 5) return true;
  }

  // Fallback: snippet strongly grounded in at least 3 distinct specific terms
  return specificSnippetMatches.length >= 3;
}

function extractMaterialQueries(materialText: string, subject?: string): string[] {
  const queries: string[] = [];
  const cleanSubject = (subject || '').trim();
  const hasRealSubject = Boolean(cleanSubject && cleanSubject.toLowerCase() !== 'general');
  if (hasRealSubject) {
    queries.push(cleanSubject);
  }

  // Extract heading-like short lines from the material, requiring >= 2 meaningful terms
  // so bare diagram labels (e.g. "Child", "Node") never trigger off-topic searches.
  const lines = materialText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s#*\-•\d.)]+/, '').trim())
    .filter((l) => l.length >= 8 && l.length <= 80 && !/[.?!]$/.test(l));

  for (const line of lines) {
    if (queries.length >= 3) break;
    const meaningful = extractKeyTokens(line, 6);
    if (meaningful.length < 2) continue;
    const anchored =
      hasRealSubject && !line.toLowerCase().includes(cleanSubject.toLowerCase())
        ? `${cleanSubject} ${line}`
        : line;
    const normalized = anchored.toLowerCase();
    if (!queries.some((q) => q.toLowerCase() === normalized)) {
      queries.push(anchored);
    }
  }

  if (queries.length < 2) {
    const keyTerms = extractKeyTerms(materialText.slice(0, 2500), 6);
    if (keyTerms) {
      const combined = hasRealSubject && !keyTerms.toLowerCase().includes(cleanSubject.toLowerCase())
        ? `${cleanSubject} ${keyTerms}`
        : keyTerms;
      queries.push(combined);
    }
  }

  return queries.slice(0, 3);
}

/**
 * FactCheckModule - deep module owning material pre-check grounding and
 * per-question verified reference link attachment.
 *
 * Callers cross a 2-method interface (`buildFactCheckedContext`, `attachAnswerReferences`);
 * adapter selection (Tavily -> Brave -> Wikipedia/OpenAlex), query deduplication, caching,
 * URL sanitization, and graceful timeouts stay hidden inside.
 */
export class FactCheckModule {
  private readonly adapters: SearchGroundingAdapter[];
  private readonly queryCache = new Map<string, { refs: GroundedReference[]; provider: string | null; expiresAt: number }>();
  private readonly cacheTtlMs = 15 * 60 * 1000;

  constructor(adapters?: SearchGroundingAdapter[]) {
    this.adapters =
      adapters && adapters.length > 0
        ? adapters
        : [
            new TavilySearchAdapter(),
            new BraveSearchAdapter(),
            new OpenWebAcademicSearchAdapter(),
          ];
  }

  private async searchWithFailover(
    query: string,
    maxResults = 2
  ): Promise<{ refs: GroundedReference[]; provider: string | null }> {
    const normalizedKey = `${query.trim().toLowerCase()}::${maxResults}`;
    const cached = this.queryCache.get(normalizedKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { refs: cached.refs, provider: cached.provider };
    }

    for (const adapter of this.adapters) {
      if (!adapter.isAvailable()) continue;
      try {
        const refs = sanitizeReferences(await adapter.search(query, maxResults), maxResults);
        if (refs.length > 0) {
          this.queryCache.set(normalizedKey, {
            refs,
            provider: adapter.name,
            expiresAt: Date.now() + this.cacheTtlMs,
          });
          return { refs, provider: adapter.name };
        }
      } catch (err: any) {
        logger.warn(`[FactCheckModule] Adapter "${adapter.name}" failed`, { error: err?.message });
      }
    }

    return { refs: [], provider: null };
  }

  /**
   * Pre-generation step: searches external trusted sources for key concepts in the
   * uploaded study material and returns concise verified snippets for the exam prompt.
   */
  async buildFactCheckedContext(
    materialText: string,
    subject?: string
  ): Promise<MaterialFactCheckResult> {
    if (process.env.DISABLE_FACT_CHECK === 'true') {
      return { references: [], promptContext: '', providerUsed: null };
    }

    const queries = extractMaterialQueries(materialText, subject);
    if (queries.length === 0) {
      return { references: [], promptContext: '', providerUsed: null };
    }

    const results = await Promise.allSettled(
      queries.map((q) => this.searchWithFailover(q, 2))
    );

    const collected: GroundedReference[] = [];
    let providerUsed: string | null = null;
    for (const res of results) {
      if (res.status === 'fulfilled') {
        if (!providerUsed && res.value.provider) {
          providerUsed = res.value.provider;
        }
        collected.push(...res.value.refs);
      }
    }

    const references = sanitizeReferences(collected, 5);
    if (references.length === 0) {
      return { references: [], promptContext: '', providerUsed };
    }

    const lines = references.map((ref, idx) => {
      const snippetPart = ref.snippet ? `: ${ref.snippet}` : '';
      return `[${idx + 1}] ${ref.title} (${ref.source})${snippetPart}`;
    });

    const promptContext = [
      '=== FACT-CHECKED EXTERNAL REFERENCE CONTEXT ===',
      'Use these verified reference facts to cross-check claims in the study material before writing questions and answer keys.',
      'If the uploaded study notes contain a clear factual error, typo, or outdated claim that conflicts with verified knowledge, prefer the factually accurate answer and briefly note the correction in the explanation field.',
      ...lines,
      '=== END FACT-CHECKED CONTEXT ===',
    ].join('\n');

    return { references, promptContext, providerUsed };
  }

  /**
   * Post-generation step: attaches 1 to 2 verified, clickable external reference links
   * to each generated question so learners can verify every answer after completing the exam.
   */
  async attachAnswerReferences<T extends FactCheckQuestionLike>(
    questions: T[],
    fallbackRefs: GroundedReference[] = [],
    subject?: string
  ): Promise<Array<T & { references: GroundedReference[] }>> {
    if (!Array.isArray(questions) || questions.length === 0) {
      return [];
    }

    if (process.env.DISABLE_FACT_CHECK === 'true') {
      return questions.map((q) => ({ ...q, references: sanitizeReferences(fallbackRefs, 2) }));
    }

    const safeFallbacks = sanitizeReferences(fallbackRefs, 5);

    // Build a concept-anchored query per question and cover up to 15 unique queries
    // so later questions (e.g. #7-#10) get their own targeted lookup instead of unrelated fallbacks.
    const queryPerQuestion = questions.map((q) => {
      const topic = (q.topic || '').trim();
      const subj = (q.subject || subject || '').trim();
      const hasTopic = Boolean(topic && topic.toLowerCase() !== 'general');
      const hasSubj = Boolean(subj && subj.toLowerCase() !== 'general');
      const answerTerms = extractKeyTerms(q.correct_answer || '', 3);
      const questionTerms = extractKeyTerms(q.question_text || '', 4);

      if (hasTopic) {
        const prefix =
          hasSubj && !topic.toLowerCase().includes(subj.toLowerCase())
            ? `${subj} ${topic}`
            : topic;
        return answerTerms ? `${prefix} ${answerTerms}` : prefix;
      }
      if (hasSubj) {
        return questionTerms ? `${subj} ${questionTerms}` : subj;
      }
      return questionTerms || answerTerms || '';
    });

    const uniqueQueries = Array.from(new Set(queryPerQuestion.filter(Boolean))).slice(0, 15);
    const queryMap = new Map<string, GroundedReference[]>();

    // Execute in small parallel batches of 5 to keep latency low without flooding upstream APIs
    for (let i = 0; i < uniqueQueries.length; i += 5) {
      const batch = uniqueQueries.slice(i, i + 5);
      await Promise.allSettled(
        batch.map(async (qStr) => {
          const { refs } = await this.searchWithFailover(qStr, 3);
          queryMap.set(qStr, refs);
        })
      );
    }

    return questions.map((q, idx) => {
      const query = queryPerQuestion[idx];
      const contextText = [
        q.subject || subject || '',
        q.topic || '',
        q.question_text || '',
        q.correct_answer || '',
      ].join(' ');

      const matched = (queryMap.get(query) ?? []).filter((ref) =>
        isReferenceRelevantToContext(ref, contextText)
      );
      const relevantFallbacks = safeFallbacks.filter((ref) =>
        isReferenceRelevantToContext(ref, contextText)
      );

      // Prefer relevant per-question hits; only fall back to material-level refs that
      // are demonstrably relevant to this question. Showing 0 links is always safer than an off-topic link.
      const refs = sanitizeReferences(
        matched.length > 0 ? matched : relevantFallbacks,
        2
      );
      return {
        ...q,
        references: refs,
      };
    });
  }
}

export const factCheckModule = new FactCheckModule();
