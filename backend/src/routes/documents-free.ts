import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '@/middleware/errorHandler';
import { authMiddleware, AuthenticatedRequest } from '@/middleware/auth';
import { DistributedRateLimitStore } from '@/middleware/distributedRateLimit';
import { freeOcrService, ExtractionResult } from '@/services/file-processing/FreeOcrService';
import { FileSecurityValidator, createFileValidationConfig } from '@/services/file-processing/FileSecurityValidator';
import {
  dailyExamLimitService,
  STANDARD_MAX_FILE_SIZE_BYTES,
  ADMIN_MAX_FILE_SIZE_BYTES,
  STANDARD_MAX_FILE_SIZE_MB,
  ADMIN_MAX_FILE_SIZE_MB,
} from '@/services/dailyExamLimitService';
import { materialReplicaService } from '@/services/materialReplicaService';
import { walletService } from '@/services/walletService';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';

const router = Router();
const MAX_CONCURRENT_EXTRACTIONS_PER_USER = 2;
const activeUserExtractions = new Map<string, number>();

// File upload rate limiter: max 40 uploads per hour per authenticated user (distributed when Redis is enabled; SEC-009)
const uploadRateLimitStore = new DistributedRateLimitStore({ prefix: 'upload-rl:' });
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 40,
  message: { error: 'You have uploaded several files in a short time. Wait a bit and try again.' },
  standardHeaders: true,
  legacyHeaders: false,
  store: uploadRateLimitStore,
  keyGenerator: (req) => (req as AuthenticatedRequest).user?.id || req.ip || 'anonymous',
  skip: (req) => dailyExamLimitService.isExemptUser((req as AuthenticatedRequest).user),
});

const uploadFileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  const allowed = ['pdf', 'docx', 'txt', 'md', 'png', 'jpg', 'jpeg', 'webp'];
  const ext = file.originalname.split('.').pop()?.toLowerCase();
  if (allowed.includes(ext ?? '')) {
    cb(null, true);
  } else if (ext === 'pptx' || ext === 'ppt') {
    cb(new Error('PowerPoint uploads are temporarily paused. Save your slides as a PDF, or upload a Word doc, text file, or image instead.'));
  } else {
    cb(new Error('We cannot read this file type yet. Please upload a PDF, Word doc, text file, or image (PNG, JPG, or WEBP).'));
  }
};

const UPLOAD_TMP_DIR = path.join(os.tmpdir(), 'soma-uploads');
try {
  fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
} catch {
  // Handled lazily by multer destination callback
}

// Disk-backed streaming storage avoids loading large uploads into Render's 512 MB RAM before validation.
const diskUploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
      cb(null, UPLOAD_TMP_DIR);
    } catch (err: any) {
      cb(err, UPLOAD_TMP_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 12).replace(/[^a-zA-Z0-9.]/g, '');
    cb(null, `upload_${crypto.randomUUID()}${ext}`);
  },
});

const standardUpload = multer({
  storage: diskUploadStorage,
  limits: { fileSize: STANDARD_MAX_FILE_SIZE_BYTES },
  fileFilter: uploadFileFilter,
});

const adminUpload = multer({
  storage: diskUploadStorage,
  limits: { fileSize: ADMIN_MAX_FILE_SIZE_BYTES },
  fileFilter: uploadFileFilter,
});

const validatorScanOpts = {
  malwareScanEndpoint: config.fileUpload.malwareScanEndpoint || undefined,
  malwareScanApiKey: process.env.MALWARE_SCAN_API_KEY || undefined,
  useLocalClamAv: process.env.STRICT_CLAMAV_SCAN === 'true',
  requireFullMalwareScan: process.env.REQUIRE_FULL_MALWARE_SCAN === 'true',
};

const standardValidator = new FileSecurityValidator(
  createFileValidationConfig(STANDARD_MAX_FILE_SIZE_BYTES, true, validatorScanOpts)
);
const adminValidator = new FileSecurityValidator(
  createFileValidationConfig(ADMIN_MAX_FILE_SIZE_BYTES, true, validatorScanOpts)
);

const handleSingleUpload = (req: Request, res: Response, next: (err?: any) => void) => {
  const user = (req as AuthenticatedRequest).user;
  const isExempt = dailyExamLimitService.isExemptUser(user);

  void (async () => {
    const tierState = user?.id ? await walletService.getTierState(user.id) : null;
    const maxFileSizeMb = isExempt
      ? Math.max(ADMIN_MAX_FILE_SIZE_MB, tierState?.maxFileSizeMb ?? ADMIN_MAX_FILE_SIZE_MB)
      : (tierState?.maxFileSizeMb ?? STANDARD_MAX_FILE_SIZE_MB);
    const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
    const dynamicUpload = multer({
      storage: diskUploadStorage,
      limits: { fileSize: maxFileSizeBytes },
      fileFilter: uploadFileFilter,
    });
    (req as any).resolvedMaxFileSizeBytes = maxFileSizeBytes;

    dynamicUpload.single('file')(req, res, (err: any) => {
      if (!err) return next();
      logger.warn('[documents/extract-text] Upload rejected', {
        code: err?.code,
        field: err?.field,
        message: err?.message,
        userId: user?.id,
        isExempt,
        maxFileSizeMb,
        ip: req.ip,
      });
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          error: `That file is larger than ${maxFileSizeMb} MB for your current tier. Upgrade in Wallet for up to 300 MB uploads.`,
          code: 'FILE_TOO_LARGE',
        });
      }
      return res.status(400).json({
        success: false,
        error: err.message || 'We could not accept that file. Please choose another one.',
        code: 'UPLOAD_REJECTED',
      });
    });
  })().catch(next);
};

/**
 * @route   POST /api/documents/extract-text
 * @desc    Extract text from uploaded file securely and store a compressed database replica
 * @access  Private
 */
router.post(
  '/extract-text',
  authMiddleware,
  uploadLimiter,
  handleSingleUpload,
  asyncHandler(async (req: Request, res: Response): Promise<any> => {
    const processingStartTime = Date.now();
    const user = (req as AuthenticatedRequest).user;
    const userId = user?.id;
    const concurrencyKey = userId || req.ip || 'anonymous';
    const inFlight = activeUserExtractions.get(concurrencyKey) ?? 0;

    if (inFlight >= MAX_CONCURRENT_EXTRACTIONS_PER_USER) {
      logger.warn('[documents/extract-text] Per-user extraction concurrency limit reached', {
        userId,
        inFlight,
      });
      return res.status(429).json({
        success: false,
        error: 'You already have files being read right now. Wait a moment for them to finish before uploading another.',
        code: 'CONCURRENT_UPLOAD_LIMIT',
      });
    }

    activeUserExtractions.set(concurrencyKey, inFlight + 1);

    const uploadedFile = (req as any).file;
    const tempFilePath: string | undefined = uploadedFile?.path;

    try {
      const file = uploadedFile;
      const isExempt = dailyExamLimitService.isExemptUser(user);
      const resolvedMaxBytes = Number((req as any).resolvedMaxFileSizeBytes) || (isExempt ? ADMIN_MAX_FILE_SIZE_BYTES : STANDARD_MAX_FILE_SIZE_BYTES);
      const activeValidator =
        resolvedMaxBytes > ADMIN_MAX_FILE_SIZE_BYTES
          ? new FileSecurityValidator(createFileValidationConfig(resolvedMaxBytes, true, validatorScanOpts))
          : (isExempt ? adminValidator : standardValidator);

      let fileBuffer: Buffer | undefined = file?.buffer;
      if (!fileBuffer && tempFilePath) {
        fileBuffer = await fs.promises.readFile(tempFilePath);
      }

      if (!file || !fileBuffer || fileBuffer.length === 0) {
        logger.warn('[documents/extract-text] Empty file upload received', { userId, ip: req.ip });
        return res.status(400).json({
          success: false,
          error: 'No file was uploaded, or the file is empty. Please choose a file and try again.',
        });
      }

      // Security check: validate magic bytes, MIME type, and size
      const validation = await activeValidator.validateBuffer(fileBuffer, file.originalname, userId);
      if (!validation.valid) {
        logger.warn('[documents/extract-text] Security validation failed', {
          fileName: file.originalname,
          error: validation.error,
          userId
        });
        return res.status(400).json({
          success: false,
          error: validation.error?.message || 'We could not accept that file format.',
          code: validation.error?.code || 'VALIDATION_FAILED'
        });
      }

      const resolvedMimeType = validation.metadata?.detectedMimeType || file.mimetype;
      logger.info(`[documents] Processing verified file: ${file.originalname}`, {
        mimeType: resolvedMimeType,
        size: file.size,
        userId,
        isExempt,
      });

      // Extract text using robust multi-step extraction ladder
      const extractionResult: ExtractionResult = await freeOcrService.extractText(
        fileBuffer,
        file.originalname,
        resolvedMimeType
      );

      const processingTime = Date.now() - processingStartTime;

      // Save gzip-compressed replica in the database while the original file lives in browser storage
      let replicaSummary: {
        id: string;
        compressedBytes: number;
        uncompressedBytes: number;
        sha256: string;
      } | null = null;

      if (userId && extractionResult.text) {
        try {
          const saved = await materialReplicaService.saveReplica({
            userId,
            fileName: file.originalname,
            mimeType: resolvedMimeType,
            originalFileSize: file.size,
            extractedText: extractionResult.text,
            metadata: {
              method: extractionResult.method,
              confidence: extractionResult.confidence,
              pages: extractionResult.pages,
              warnings: extractionResult.warnings || [],
              processingTimeMs: processingTime,
            },
          });
          if (saved) {
            replicaSummary = {
              id: saved.id,
              compressedBytes: saved.compressedBytes,
              uncompressedBytes: saved.uncompressedBytes,
              sha256: saved.sha256,
            };
          }
        } catch (replicaErr: any) {
          logger.error('[documents/extract-text] Failed to persist compressed replica', {
            userId,
            fileName: file.originalname,
            error: replicaErr?.message,
            stack: replicaErr?.stack,
          });
        }
      }

      return res.status(200).json({
        success: true,
        extractedText: extractionResult.text,
        data: {
          text: extractionResult.text,
          fileName: file.originalname,
          fileSize: file.size,
          method: extractionResult.method,
          confidence: extractionResult.confidence,
          pages: extractionResult.pages,
          warnings: extractionResult.warnings || [],
          processingTimeMs: processingTime,
          replica: replicaSummary,
          replicaStatus: replicaSummary ? 'saved' : 'unavailable',
        }
      });

    } catch (err: any) {
      const processingTime = Date.now() - processingStartTime;
      logger.error('[documents/extract-text] Extraction error:', {
        error: err.message,
        stack: err.stack,
        processingTimeMs: processingTime
      });

      const statusCode = Number(err?.statusCode) || 500;
      const isKnownOperationalError = statusCode >= 400 && statusCode < 600 && err?.code;
      const message = isKnownOperationalError
        ? err.message
        : 'We could not read that file. Make sure it opens cleanly on your device, or try a different copy.';

      // Send a clear, sanitized operational error message to the browser.
      return res.status(statusCode).json({
        success: false,
        error: message,
        code: isKnownOperationalError ? err.code : 'EXTRACTION_ERROR'
      });
    } finally {
      if (tempFilePath) {
        void fs.promises.unlink(tempFilePath).catch(() => {});
      }
      const current = activeUserExtractions.get(concurrencyKey) ?? 1;
      if (current <= 1) {
        activeUserExtractions.delete(concurrencyKey);
      } else {
        activeUserExtractions.set(concurrencyKey, current - 1);
      }
    }
  })
);

/**
 * @route   POST /api/documents/replicas/sync
 * @desc    Store an ultra-compressed cross-device text replica extracted client-side in the browser
 *          (keeps full 50-300 MB files in browser IndexedDB with near-zero backend RAM usage)
 * @access  Private
 */
router.post(
  '/replicas/sync',
  authMiddleware,
  uploadLimiter,
  asyncHandler(async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Please sign in to continue.' });
    }

    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 180) : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().slice(0, 120) : 'text/plain';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const originalSizeBytes = Number(req.body?.originalSizeBytes) || Buffer.byteLength(content, 'utf8');
    const pages = Number.isFinite(Number(req.body?.pages)) ? Math.max(1, Math.min(500, Number(req.body.pages))) : 1;
    const method = typeof req.body?.method === 'string' ? req.body.method.trim().slice(0, 60) : 'browser-extract';

    if (!fileName || content.length < 20) {
      return res.status(400).json({
        success: false,
        error: 'Extracted text was too short to sync.',
      });
    }

    // Cap synced text payload to 1.5 MB uncompressed (~100-250 KB gzipped)
    const boundedContent = content.slice(0, 1_500_000);
    const saved = await materialReplicaService.saveReplica({
      userId,
      fileName,
      mimeType,
      originalFileSize: Math.max(0, Math.round(originalSizeBytes)),
      extractedText: boundedContent,
      metadata: {
        method,
        pages,
        confidence: 0.98,
      },
    });

    return res.status(200).json({
      success: true,
      replica: saved
        ? {
            id: saved.id,
            compressedBytes: saved.compressedBytes,
            uncompressedBytes: saved.uncompressedBytes,
            sha256: saved.sha256,
          }
        : null,
      replicaStatus: saved ? 'saved' : 'unavailable',
    });
  })
);

/**
 * @route   GET /api/documents/replicas
 * @desc    List metadata for the user's compressed study material replicas
 * @access  Private
 */
router.get(
  '/replicas',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Please sign in to continue.' });
    }
    const rawLimit = parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50;
    const replicas = await materialReplicaService.listReplicas(userId, limit);
    return res.status(200).json({ success: true, replicas });
  })
);

/**
 * @route   GET /api/documents/replicas/:id
 * @desc    Retrieve and decompress a saved study material replica owned by the user
 * @access  Private
 */
router.get(
  '/replicas/:id',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    const userId = req.user?.id;
    const id = String(req.params.id || '').trim();
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Please sign in to continue.' });
    }
    if (!id) {
      return res.status(400).json({ success: false, error: 'We could not find that study file.' });
    }

    const replica = await materialReplicaService.getReplicaWithContent(id, userId);
    if (!replica) {
      return res.status(404).json({
        success: false,
        error: 'We could not find a saved copy of that study file.',
      });
    }

    return res.status(200).json({ success: true, replica });
  })
);

/**
 * @route   DELETE /api/documents/replicas/:id
 * @desc    Delete a saved study material replica owned by the user
 * @access  Private
 */
router.delete(
  '/replicas/:id',
  authMiddleware,
  asyncHandler(async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    const userId = req.user?.id;
    const id = String(req.params.id || '').trim();
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Please sign in to continue.' });
    }
    if (!id) {
      return res.status(400).json({ success: false, error: 'We could not find that study file.' });
    }

    const deleted = await materialReplicaService.deleteReplica(id, userId);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        deleted: false,
        error: 'We could not find a saved copy of that study file.',
      });
    }
    return res.status(200).json({ success: true, deleted: true });
  })
);

/**
 * @route   GET /api/documents/health
 * @desc    Public minimal liveness check (no internal processor or binary disclosure)
 * @access  Public
 */
router.get('/health', (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    status: 'healthy',
  });
});

export default router;
