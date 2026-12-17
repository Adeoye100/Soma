import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import winston from 'winston';
import { sanitizeFileName } from '@/shared/utils/pathUtils';

export interface FileValidationConfig {
  maxFileSize: number;
  allowedMimeTypes: Map<string, string[]>;
  allowedExtensions: string[];
  scanForMalware: boolean;
  malwareScanEndpoint?: string;
  malwareScanApiKey?: string;
  useLocalClamAv?: boolean;
  requireFullMalwareScan?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  metadata?: {
    mimeType: string;
    detectedMimeType: string;
    extension: string;
    size: number;
    checksum: string;
    scanResult?: MalwareScanResult;
  };
}

export type MalwareScanEngine = 'clamav' | 'cloud-endpoint' | 'signature-heuristics';

export interface MalwareScanResult {
  scanned: boolean;
  clean: boolean;
  scanEngine?: MalwareScanEngine;
  threats?: string[];
  error?: string;
}

export function assertSafeScannerEndpoint(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid MALWARE_SCAN_ENDPOINT URL');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host.startsWith('169.254.') || host === 'metadata.google.internal') {
    throw new Error('MALWARE_SCAN_ENDPOINT cannot target cloud metadata hosts');
  }

  const isProd = process.env.NODE_ENV === 'production';
  const allowInsecure = process.env.ALLOW_INSECURE_SCANNER_ENDPOINT === 'true';
  if (parsed.protocol !== 'https:' && (isProd && !allowInsecure)) {
    throw new Error('MALWARE_SCAN_ENDPOINT must use HTTPS in production');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('MALWARE_SCAN_ENDPOINT must use HTTP or HTTPS');
  }

  return parsed.toString();
}

export interface UploadLogEntry {
  timestamp: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  result: 'success' | 'rejected' | 'error';
  reason?: string;
  userId?: string;
  correlationId?: string;
}

export class FileSecurityValidator {
  private config: FileValidationConfig;
  private logger: winston.Logger;
  private mime: typeof import('mime-types');

  constructor(config: FileValidationConfig) {
    this.config = config;
    const isDev = process.env.NODE_ENV !== 'production';
    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.File({ filename: 'logs/file-upload.log' })
      ]
    });
    if (this.logger.transports.length === 0 || isDev) {
      this.logger.add(new winston.transports.Console({
        format: winston.format.combine(winston.format.colorize(), winston.format.simple())
      }));
    }

    this.mime = require('mime-types');
  }

  async validate(filePath: string, originalName: string, userId?: string, correlationId?: string): Promise<ValidationResult> {
    const logEntry: Partial<UploadLogEntry> = {
      timestamp: new Date().toISOString(),
      fileName: originalName,
      userId,
      correlationId
    };

    try {
      const stats = await fs.stat(filePath);
      const fileSize = stats.size;
      logEntry.fileSize = fileSize;

      const extension = path.extname(originalName).toLowerCase();
      logEntry.fileType = extension;

      if (fileSize > this.config.maxFileSize) {
        const error = {
          code: 'FILE_TOO_LARGE',
          message: `This file is too large. Please upload a file smaller than ${Math.round(this.config.maxFileSize / (1024 * 1024))} MB.`,
          details: { maxSize: this.config.maxFileSize, actualSize: fileSize }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      if (!this.config.allowedExtensions.includes(extension)) {
        const error = {
          code: 'INVALID_EXTENSION',
          message: 'We do not support this file type yet. Please upload a PDF, Word doc, text file, or image.',
          details: { extension, allowedExtensions: this.config.allowedExtensions }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      const declaredMimeType = this.mime.lookup(originalName) || 'application/octet-stream';
      const detectedMimeType = await this.detectMimeType(filePath);
      logEntry.fileType = detectedMimeType;

      const isMimeAllowed = this.isMimeTypeAllowed(detectedMimeType, extension);
      if (!isMimeAllowed) {
        const error = {
          code: 'MIME_TYPE_MISMATCH',
          message: 'This file does not match its file extension. Try saving it again or uploading another copy.',
          details: { declaredMimeType, detectedMimeType, extension }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      if (this.config.scanForMalware) {
        const scanResult = await this.scanForMalware(filePath, originalName);
        if (!scanResult.clean) {
          const error = {
            code: 'MALWARE_DETECTED',
            message: 'This file did not pass our safety check. Please upload a different file.',
            details: { threats: scanResult.threats }
          };
          logEntry.result = 'rejected';
          logEntry.reason = 'MALWARE_DETECTED';
          await this.logUpload(logEntry as UploadLogEntry);
          return { valid: false, error };
        }
      }

      const checksum = await this.calculateChecksum(filePath);

      logEntry.result = 'success';
      await this.logUpload(logEntry as UploadLogEntry);

      return {
        valid: true,
        metadata: {
          mimeType: declaredMimeType,
          detectedMimeType,
          extension,
          size: fileSize,
          checksum
        }
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logEntry.result = 'error';
      logEntry.reason = errorMessage;
      await this.logUpload(logEntry as UploadLogEntry);

      return {
        valid: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: errorMessage,
          details: { originalError: error instanceof Error ? error.stack : String(error) }
        }
      };
    }
  }

  async validateBuffer(buffer: Buffer, originalName: string, userId?: string, correlationId?: string): Promise<ValidationResult> {
    const logEntry: Partial<UploadLogEntry> = {
      timestamp: new Date().toISOString(),
      fileName: originalName,
      fileSize: buffer.length,
      userId,
      correlationId
    };

    try {
      const extension = path.extname(originalName).toLowerCase();
      logEntry.fileType = extension;

      if (buffer.length > this.config.maxFileSize) {
        const error = {
          code: 'FILE_TOO_LARGE',
          message: `This file is too large. Please upload a file smaller than ${Math.round(this.config.maxFileSize / (1024 * 1024))} MB.`,
          details: { maxSize: this.config.maxFileSize, actualSize: buffer.length }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      if (!this.config.allowedExtensions.includes(extension)) {
        const error = {
          code: 'INVALID_EXTENSION',
          message: 'We do not support this file type yet. Please upload a PDF, Word doc, text file, or image.',
          details: { extension, allowedExtensions: this.config.allowedExtensions }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      const declaredMimeType = this.mime.lookup(originalName) || 'application/octet-stream';
      const detectedMimeType = this.detectMimeTypeFromBuffer(buffer);
      logEntry.fileType = detectedMimeType;

      const isMimeAllowed = this.isMimeTypeAllowed(detectedMimeType, extension);
      if (!isMimeAllowed) {
        const error = {
          code: 'MIME_TYPE_MISMATCH',
          message: 'This file does not match its file extension. Try saving it again or uploading another copy.',
          details: { declaredMimeType, detectedMimeType, extension }
        };
        logEntry.result = 'rejected';
        logEntry.reason = error.code;
        await this.logUpload(logEntry as UploadLogEntry);
        return { valid: false, error };
      }

      let scanResult: MalwareScanResult | undefined;
      if (this.config.scanForMalware) {
        scanResult = await this.scanBufferForMalware(buffer, originalName);
        if (!scanResult.clean) {
          const error = {
            code: 'MALWARE_DETECTED',
            message: 'This file did not pass our safety check. Please upload a different file.',
            details: { threats: scanResult.threats, scanEngine: scanResult.scanEngine }
          };
          logEntry.result = 'rejected';
          logEntry.reason = 'MALWARE_DETECTED';
          await this.logUpload(logEntry as UploadLogEntry);
          return { valid: false, error };
        }
      }

      const checksum = crypto.createHash('sha256').update(buffer).digest('hex');

      logEntry.result = 'success';
      await this.logUpload(logEntry as UploadLogEntry);

      return {
        valid: true,
        metadata: {
          mimeType: declaredMimeType,
          detectedMimeType,
          extension,
          size: buffer.length,
          checksum,
          scanResult
        }
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logEntry.result = 'error';
      logEntry.reason = errorMessage;
      await this.logUpload(logEntry as UploadLogEntry);

      return {
        valid: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: errorMessage,
          details: { originalError: error instanceof Error ? error.stack : String(error) }
        }
      };
    }
  }

  private isMimeTypeAllowed(mimeType: string, extension: string): boolean {
    const allowedMimes = this.config.allowedMimeTypes.get(extension);
    if (!allowedMimes) {
      return false;
    }
    return allowedMimes.includes(mimeType);
  }

  private async detectMimeType(filePath: string): Promise<string> {
    const buffer = await fs.readFile(filePath);
    return this.detectMimeTypeFromBuffer(buffer);
  }

  private detectMimeTypeFromBuffer(buffer: Buffer): string {
    if (buffer.length === 0) {
      return 'application/octet-stream';
    }

    // PDF spec permits %PDF- header anywhere within the first 1024 bytes (e.g. leading BOM or whitespace)
    if (buffer.subarray(0, Math.min(buffer.length, 1024)).indexOf(Buffer.from('%PDF-')) !== -1) {
      return 'application/pdf';
    }

    // WebP: RIFF....WEBP
    if (
      buffer.length >= 12 &&
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
    ) {
      return 'image/webp';
    }

    if (buffer.length >= 4) {
      const signatures: Array<{ magic: number[]; mime: string; mask?: number[] }> = [
        { magic: [0x50, 0x4B, 0x03, 0x04], mime: 'application/zip' },
        { magic: [0x50, 0x4B, 0x05, 0x06], mime: 'application/zip' },
        { magic: [0x50, 0x4B, 0x07, 0x08], mime: 'application/zip' },
        { magic: [0x89, 0x50, 0x4E, 0x47], mime: 'image/png' },
        { magic: [0xFF, 0xD8, 0xFF, 0xE0], mime: 'image/jpeg' },
        { magic: [0xFF, 0xD8, 0xFF, 0xE1], mime: 'image/jpeg' },
        { magic: [0xFF, 0xD8, 0xFF, 0xE8], mime: 'image/jpeg' },
        { magic: [0xFF, 0xD8, 0xFF, 0xDB], mime: 'image/jpeg' },
        { magic: [0xFF, 0xD8, 0xFF, 0xEE], mime: 'image/jpeg' },
        { magic: [0xD0, 0xCF, 0x11, 0xE0], mime: 'application/vnd.ms-office' },
      ];

      for (const sig of signatures) {
        const mask = sig.mask || [];
        let match = true;
        for (let i = 0; i < sig.magic.length; i++) {
          const expected = sig.magic[i];
          const actual = buffer[i];
          const maskVal = mask[i] || 0xFF;
          if (actual === undefined || expected === undefined) {
            throw new Error(
              'FileSecurityValidator: magic byte lookup returned undefined — ' +
              'file header validation cannot proceed'
            );
          }
          if ((actual & maskVal) !== (expected & maskVal)) {
            match = false;
            break;
          }
        }
        if (match) {
          return sig.mime;
        }
      }
    }

    // UTF-16 LE/BE BOM plain text files
    if (
      buffer.length >= 2 &&
      ((buffer[0] === 0xFF && buffer[1] === 0xFE) || (buffer[0] === 0xFE && buffer[1] === 0xFF))
    ) {
      return 'text/plain';
    }

    // Reject Windows PE executable header (MZ) before plain-text fallback
    if (buffer.length >= 2 && buffer[0] === 0x4D && buffer[1] === 0x5A) {
      return 'application/octet-stream';
    }

    // If no binary magic signature matched, check if it is plain text (no null bytes)
    const isText = !buffer.subarray(0, Math.min(buffer.length, 1024)).includes(0x00);
    if (isText) {
      return 'text/plain';
    }

    return 'application/octet-stream';
  }

  /**
   * Fast deterministic signature & active-content scan that runs on every uploaded buffer
   * before invoking external scanners or parsers.
   */
  private scanBufferSignatures(buffer: Buffer, originalName?: string): MalwareScanResult {
    const threats: string[] = [];

    // 1. EICAR standard antivirus test signature (check first 64 KB)
    const headLatin = buffer.subarray(0, Math.min(buffer.length, 65_536)).toString('latin1');
    if (headLatin.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE')) {
      threats.push('EICAR_TEST_SIGNATURE');
    }

    // 2. Disguised executable or script headers
    if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
      threats.push('EXECUTABLE_PE_HEADER');
    }
    if (
      buffer.length >= 4 &&
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46
    ) {
      threats.push('EXECUTABLE_ELF_HEADER');
    }
    if (
      buffer.length >= 4 &&
      ((buffer[0] === 0xcf && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe) ||
        (buffer[0] === 0xce && buffer[1] === 0xfa && buffer[2] === 0xed && buffer[3] === 0xfe) ||
        (buffer[0] === 0xca && buffer[1] === 0xfe && buffer[2] === 0xba && buffer[3] === 0xbe))
    ) {
      threats.push('EXECUTABLE_MACHO_HEADER');
    }

    // 3. Dangerous active-script triggers inside PDFs
    const ext = originalName ? path.extname(originalName).toLowerCase() : '';
    const isPdf = ext === '.pdf' || headLatin.startsWith('%PDF-');
    if (isPdf) {
      const scanSlice = buffer.subarray(0, Math.min(buffer.length, 2 * 1024 * 1024)).toString('latin1');
      if (/\/(?:JavaScript|JS|Launch|RichMedia|OpenAction|AA|SubmitForm|GoToR)\b/i.test(scanSlice)) {
        threats.push('PDF_ACTIVE_CONTENT');
      }
    }

    // 4. Active SVG/XML script or XXE payloads disguised as text/markdown/images
    if (/<svg[\s>][\s\S]{0,4096}(?:<script\b|on(?:load|error|click)\s*=)/i.test(headLatin)) {
      threats.push('ACTIVE_SVG_SCRIPT');
    }
    if (/<!ENTITY\s+\S+\s+(?:SYSTEM|PUBLIC)\b/i.test(headLatin)) {
      threats.push('XML_EXTERNAL_ENTITY');
    }

    if (threats.length > 0) {
      return { scanned: true, clean: false, scanEngine: 'signature-heuristics', threats };
    }
    return { scanned: true, clean: true, scanEngine: 'signature-heuristics' };
  }

  private async scanForMalware(filePath: string, originalName?: string): Promise<MalwareScanResult> {
    const fileBuffer = await fs.readFile(filePath);
    const sigResult = this.scanBufferSignatures(fileBuffer, originalName || filePath);
    if (!sigResult.clean) {
      return sigResult;
    }

    if (this.config.malwareScanEndpoint) {
      try {
        return await this.cloudMalwareScan(filePath);
      } catch (error) {
        this.logger.error('Malware scan failed', { error });
        return { scanned: true, clean: false, scanEngine: 'cloud-endpoint', threats: ['Malware scan service unavailable'] };
      }
    }

    if (this.config.useLocalClamAv) {
      return this.localMalwareScan(filePath);
    }

    if (this.config.requireFullMalwareScan) {
      this.logger.error('Full malware scan required (REQUIRE_FULL_MALWARE_SCAN=true) but no scanner is configured');
      return {
        scanned: false,
        clean: false,
        scanEngine: 'signature-heuristics',
        threats: ['Full malware scanner required but not configured'],
      };
    }

    return sigResult;
  }

  private async scanBufferForMalware(buffer: Buffer, originalName?: string): Promise<MalwareScanResult> {
    const sigResult = this.scanBufferSignatures(buffer, originalName);
    if (!sigResult.clean) {
      return sigResult;
    }

    if (this.config.malwareScanEndpoint) {
      try {
        return await this.cloudBufferMalwareScan(buffer);
      } catch (error) {
        this.logger.error('Malware scan failed', { error });
        return { scanned: true, clean: false, scanEngine: 'cloud-endpoint', threats: ['Malware scan service unavailable'] };
      }
    }

    if (this.config.useLocalClamAv) {
      return this.localBufferMalwareScan(buffer);
    }

    if (this.config.requireFullMalwareScan) {
      this.logger.error('Full malware scan required (REQUIRE_FULL_MALWARE_SCAN=true) but no scanner is configured');
      return {
        scanned: false,
        clean: false,
        scanEngine: 'signature-heuristics',
        threats: ['Full malware scanner required but not configured'],
      };
    }

    return sigResult;
  }

  private async localMalwareScan(filePath: string): Promise<MalwareScanResult> {
    try {
      const { execFile } = require('child_process');
      const { promisify } = require('util');
      const execFileAsync = promisify(execFile);
      const { stdout } = await execFileAsync('clamscan', ['--no-summary', '--infected', filePath], {
        encoding: 'utf-8',
        timeout: 30_000,
      });
      const infected = typeof stdout === 'string' && stdout.includes('FOUND');
      return { scanned: true, clean: !infected, scanEngine: 'clamav', threats: infected ? [stdout.trim()] : undefined };
    } catch (error: any) {
      // ClamAV exit code 1 explicitly indicates an infected file
      if (error?.code === 1 || error?.status === 1) {
        const output = String(error?.stdout || error?.message || 'Threat detected').trim();
        return { scanned: true, clean: false, scanEngine: 'clamav', threats: [output] };
      }
      // Fail closed on any scanner outage, missing binary, or timeout
      this.logger.error('Local ClamAV malware scan failed (failing closed)', {
        code: error?.code,
        message: error?.message,
      });
      return {
        scanned: true,
        clean: false,
        scanEngine: 'clamav',
        threats: ['Malware scanner unavailable'],
        error: error?.message,
      };
    }
  }

  private async localBufferMalwareScan(buffer: Buffer): Promise<MalwareScanResult> {
    const tempFile = `/tmp/malware_scan_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.writeFile(tempFile, buffer, { mode: 0o600 });
      const result = await this.localMalwareScan(tempFile);
      await fs.unlink(tempFile).catch(() => {});
      return result;
    } catch (error: any) {
      await fs.unlink(tempFile).catch(() => {});
      this.logger.error('Local buffer malware scan failed (failing closed)', {
        message: error?.message,
      });
      return {
        scanned: true,
        clean: false,
        threats: ['Malware scanner unavailable'],
        error: error?.message,
      };
    }
  }

  private async cloudMalwareScan(filePath: string): Promise<MalwareScanResult> {
    const endpoint = assertSafeScannerEndpoint(this.config.malwareScanEndpoint || '');
    const FormData = require('form-data');
    const fsx = require('fs');
    const axios = require('axios');

    const form = new FormData();
    form.append('file', fsx.createReadStream(filePath));

    const authHeaders: Record<string, string> = {};
    const apiKey = (this.config.malwareScanApiKey || process.env.MALWARE_SCAN_API_KEY || '').trim();
    if (apiKey) {
      authHeaders.Authorization = `Bearer ${apiKey}`;
    }

    const response = await axios.post(endpoint, form, {
      headers: { ...form.getHeaders(), ...authHeaders },
      timeout: 30000,
      maxRedirects: 0,
    });

    const isExplicitlyClean = response.data?.clean === true;
    return {
      scanned: true,
      clean: isExplicitlyClean,
      scanEngine: 'cloud-endpoint',
      threats: isExplicitlyClean ? undefined : (response.data?.threats || ['Malware scan did not confirm clean status'])
    };
  }

  private async cloudBufferMalwareScan(buffer: Buffer): Promise<MalwareScanResult> {
    const endpoint = assertSafeScannerEndpoint(this.config.malwareScanEndpoint || '');
    const axios = require('axios');

    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    const apiKey = (this.config.malwareScanApiKey || process.env.MALWARE_SCAN_API_KEY || '').trim();
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await axios.post(endpoint, buffer, {
      headers,
      timeout: 30000,
      maxRedirects: 0,
    });

    const isExplicitlyClean = response.data?.clean === true;
    return {
      scanned: true,
      clean: isExplicitlyClean,
      scanEngine: 'cloud-endpoint',
      threats: isExplicitlyClean ? undefined : (response.data?.threats || ['Malware scan did not confirm clean status'])
    };
  }

  private async calculateChecksum(filePath: string): Promise<string> {
    const fileBuffer = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(fileBuffer).digest('hex');
  }

  private async logUpload(entry: UploadLogEntry): Promise<void> {
    this.logger.info('File upload attempt', entry);
  }
}

export function createFileValidationConfig(
  maxFileSize: number = 10 * 1024 * 1024,
  scanEnabled: boolean = true,
  options?: {
    malwareScanEndpoint?: string;
    malwareScanApiKey?: string;
    useLocalClamAv?: boolean;
    requireFullMalwareScan?: boolean;
  }
): FileValidationConfig {
  const allowedMimeTypes = new Map<string, string[]>();
  allowedMimeTypes.set('.pdf', ['application/pdf']);
  allowedMimeTypes.set('.docx', ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip']);
  allowedMimeTypes.set('.pptx', ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/zip']);
  allowedMimeTypes.set('.txt', ['text/plain', 'text/markdown']);
  allowedMimeTypes.set('.md', ['text/markdown', 'text/plain']);
  allowedMimeTypes.set('.png', ['image/png']);
  allowedMimeTypes.set('.jpg', ['image/jpeg']);
  allowedMimeTypes.set('.jpeg', ['image/jpeg']);
  allowedMimeTypes.set('.webp', ['image/webp', 'image/jpeg', 'image/png']);

  return {
    maxFileSize,
    allowedMimeTypes,
    allowedExtensions: ['.pdf', '.docx', '.pptx', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp'],
    scanForMalware: scanEnabled,
    malwareScanEndpoint: options?.malwareScanEndpoint || undefined,
    malwareScanApiKey: options?.malwareScanApiKey || process.env.MALWARE_SCAN_API_KEY || undefined,
    useLocalClamAv: options?.useLocalClamAv ?? false,
    requireFullMalwareScan: options?.requireFullMalwareScan ?? false,
  };
}

export default FileSecurityValidator;
