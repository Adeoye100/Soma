export interface BrowserExtractionResult {
  text: string;
  method: string;
  pages: number;
  confidence: number;
  warnings: string[];
  processingTimeMs: number;
}

const MIN_BROWSER_EXTRACTED_CHARS = 50;

/**
 * Auto-detect a standard university course code from a filename or title
 * (e.g. "CSC 301 Lecture Note 1a.pdf" -> "CSC 301").
 */
export function extractCourseCodeFromText(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const normalized = raw.toUpperCase().replace(/[_.\-/]+/g, ' ');
  const match = normalized.match(/\b([A-Z]{2,5})\s*(\d{3}[A-Z]?)\b/);
  if (!match) return '';
  return `${match[1]} ${match[2]}`;
}

/**
 * Browser-first extraction for text PDFs, DOCX, TXT, and Markdown files.
 * Keeps large files (50-300 MB) in browser IndexedDB without uploading full binaries
 * to Render's 512 MB RAM container. Returns null for images or scanned PDFs (< 50 chars)
 * so the caller falls back cleanly to the backend OCR pipeline.
 */
export async function tryExtractDocumentInBrowser(
  file: File
): Promise<BrowserExtractionResult | null> {
  const start = Date.now();
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  try {
    if (ext === 'txt' || ext === 'md' || file.type === 'text/plain' || file.type === 'text/markdown') {
      const text = (await file.text()).trim();
      if (text.length < MIN_BROWSER_EXTRACTED_CHARS) return null;
      return {
        text,
        method: 'browser-text',
        pages: Math.max(1, Math.ceil(text.length / 2500)),
        confidence: 1,
        warnings: [],
        processingTimeMs: Date.now() - start,
      };
    }

    if (
      ext === 'docx' ||
      file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      const mammothMod: any = await import('mammoth');
      const mammoth = mammothMod?.default || mammothMod;
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer });
      const text = (result?.value || '').trim();
      if (text.length < MIN_BROWSER_EXTRACTED_CHARS) return null;
      return {
        text,
        method: 'browser-docx',
        pages: Math.max(1, Math.ceil(text.length / 2500)),
        confidence: 0.98,
        warnings: [],
        processingTimeMs: Date.now() - start,
      };
    }

    if (ext === 'pdf' || file.type === 'application/pdf') {
      const pdfjs = await import('pdfjs-dist');
      const arrayBuffer = await file.arrayBuffer();
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(arrayBuffer),
        useWorkerFetch: false,
        isEvalSupported: false,
      } as any);
      const pdf = await loadingTask.promise;
      const maxPagesToRead = Math.min(pdf.numPages, 150);
      const pageChunks: string[] = [];

      for (let pageNum = 1; pageNum <= maxPagesToRead; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item: any) => (typeof item?.str === 'string' ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (pageText) {
          pageChunks.push(pageText);
        }
      }

      const combined = pageChunks.join('\n\n').trim();
      // If PDF has almost no embedded text, it's likely a scanned PDF -> fall back to backend OCR
      if (combined.length < MIN_BROWSER_EXTRACTED_CHARS) {
        return null;
      }

      return {
        text: combined,
        method: 'browser-pdf-text',
        pages: pdf.numPages,
        confidence: 0.98,
        warnings:
          pdf.numPages > maxPagesToRead
            ? [`Extracted the first ${maxPagesToRead} of ${pdf.numPages} pages locally.`]
            : [],
        processingTimeMs: Date.now() - start,
      };
    }
  } catch {
    // Gracefully fall back to backend extraction if browser parsing fails
    return null;
  }

  return null;
}
