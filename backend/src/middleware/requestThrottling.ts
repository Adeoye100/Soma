import { Request, Response, NextFunction } from 'express';
import { createClient, RedisClientType } from 'redis';
import winston from 'winston';
import { config } from '@/config';

export interface ThrottlingOptions {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Maximum requests per window
  blockOnExceed?: boolean; // Whether to block requests that exceed the limit
  failClosedOnError?: boolean; // Fail closed (503) when the throttle store throws
  name?: string; // Diagnostic identifier for health reporting
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
  onThrottleTriggered?: (req: any, retryAfter: number, reason: string) => void;
}

interface ThrottlerHealthEntry {
  degraded: boolean;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
}

const throttlerHealthRegistry = new Map<string, ThrottlerHealthEntry>();

export function getThrottlingHealth(): {
  degraded: boolean;
  throttlers: Record<string, ThrottlerHealthEntry>;
} {
  const throttlers: Record<string, ThrottlerHealthEntry> = {};
  let degraded = false;
  for (const [key, entry] of throttlerHealthRegistry.entries()) {
    throttlers[key] = { ...entry };
    if (entry.degraded) degraded = true;
  }
  return { degraded, throttlers };
}

interface ThrottlingInfo {
  limit: number;
  remaining: number;
  reset: number;
  retryAfter?: number;
  blocked: boolean;
  reason?: string;
}

interface RequestRecord {
  userId: string;
  contentHash: string;
  timestamp: number;
  content: string;
}

export class RequestThrottler {
  private redisClient?: RedisClientType;
  private memoryStore = new Map<string, { count: number; resetTime: number; requests: RequestRecord[] }>();
  private options: ThrottlingOptions;
  private logger = winston.createLogger({
    level: 'info',
    format: winston.format.simple(),
    transports: [new winston.transports.Console()]
  });

  constructor(options: ThrottlingOptions) {
    this.options = options;
    this.initializeRedis();
  }

  /**
   * Initialize Redis connection for distributed throttling
   */
  private async initializeRedis(): Promise<void> {
    if (!config.redisEnabled) {
      this.logger.info('Redis disabled via REDIS_ENABLED=false, throttling using memory store');
      return;
    }

    if (!config.redisUrl) {
      this.logger.warn('Redis URL not configured, using memory store for request throttling');
      return;
    }

    try {
      this.redisClient = createClient({
        url: config.redisUrl,
        socket: {
          reconnectStrategy: (retries) => {
            if (retries > 3) return false;
            return Math.min(retries * 50, 500);
          }
        }
      });

      this.redisClient.on('error', (err) => {
        // Suppress all Redis errors — memory fallback handles it
      });

      await this.redisClient.connect();
      this.logger.info('Redis connected successfully for request throttling');
    } catch (error) {
      this.logger.warn('Redis connection failed for throttling, falling back to memory store');
    }
  }

  /**
   * Generate content hash for request deduplication
   */
  private generateContentHash(content: string): string {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(content.trim().toLowerCase()).digest('hex');
  }

  /**
   * Check if request should be throttled
   */
  async checkThrottle(req: any): Promise<ThrottlingInfo> {
    const userId = req.user?.id || req.ip || 'anonymous';
    const now = Date.now();
    const windowStart = now - this.options.windowMs;
    
    // Check for empty content
    const content = JSON.stringify(req.body) || '';
    if (content.trim() === '' || content === '{}') {
      const retryAfter = Math.ceil(this.options.windowMs / 1000);
      return {
        limit: this.options.maxRequests,
        remaining: 0,
        reset: now + this.options.windowMs,
        retryAfter,
        blocked: true,
        reason: 'empty_content'
      };
    }

    // Generate content hash for duplicate detection
    const contentHash = this.generateContentHash(content);
    
    let currentCount = 0;
    let resetTime = now + this.options.windowMs;
    let requests: RequestRecord[] = [];

    if (this.redisClient?.isReady) {
      // Atomic Redis distributed throttling (safe under concurrent horizontal instances)
      const userKey = `throttle:cnt:${userId}`;
      const contentKey = `content:${userId}:${contentHash}`;

      // Atomically claim content hash for deduplication within window
      const contentClaimed = await this.redisClient.set(contentKey, '1', {
        PX: this.options.windowMs,
        NX: true,
      });
      if (!contentClaimed) {
        const retryAfter = Math.ceil(this.options.windowMs / 1000);
        return {
          limit: this.options.maxRequests,
          remaining: 0,
          reset: now + this.options.windowMs,
          retryAfter,
          blocked: true,
          reason: 'duplicate_content'
        };
      }

      // Atomically increment request count and set TTL on first hit
      currentCount = await this.redisClient.incr(userKey);
      if (currentCount === 1) {
        await this.redisClient.pExpire(userKey, this.options.windowMs);
      }
      const ttlMs = await this.redisClient.pTTL(userKey);
      resetTime = now + (ttlMs > 0 ? ttlMs : this.options.windowMs);

      if (currentCount > this.options.maxRequests) {
        const retryAfter = Math.max(1, Math.ceil((resetTime - now) / 1000));
        if (this.options.onThrottleTriggered) {
          this.options.onThrottleTriggered(req, retryAfter, 'rate_limit_exceeded');
        }
        this.logger.warn(`Request throttling triggered for user ${userId}`, {
          count: currentCount,
          limit: this.options.maxRequests,
          reason: 'rate_limit_exceeded',
          retryAfter
        });
        return {
          limit: this.options.maxRequests,
          remaining: 0,
          reset: resetTime,
          retryAfter,
          blocked: true,
          reason: 'rate_limit_exceeded'
        };
      }
    } else if (process.env.REQUIRE_DISTRIBUTED_RATE_LIMIT === 'true') {
      const retryAfter = Math.ceil(this.options.windowMs / 1000);
      this.logger.error('Distributed request throttling required but Redis is not connected (failing closed)');
      return {
        limit: this.options.maxRequests,
        remaining: 0,
        reset: now + this.options.windowMs,
        retryAfter,
        blocked: true,
        reason: 'distributed_throttle_unavailable'
      };
    } else {
      // Use memory store for single-instance throttling
      const record = this.memoryStore.get(userId);
      
      if (!record || record.resetTime <= now) {
        // Reset or create new record
        currentCount = 1;
        resetTime = now + this.options.windowMs;
        requests = [{
          userId,
          contentHash,
          timestamp: now,
          content: content.substring(0, 100)
        }];
      } else {
        // Check for duplicate content in existing requests
        const hasDuplicate = record.requests.some(r => 
          r.contentHash === contentHash && r.timestamp > windowStart
        );
        
        if (hasDuplicate) {
          const retryAfter = Math.ceil(this.options.windowMs / 1000);
          return {
            limit: this.options.maxRequests,
            remaining: 0,
            reset: resetTime,
            retryAfter,
            blocked: true,
            reason: 'duplicate_content'
          };
        }

        // Check rate limit
        if (record.count >= this.options.maxRequests) {
          const retryAfter = Math.ceil((record.resetTime - now) / 1000);
          
          if (this.options.onThrottleTriggered) {
            this.options.onThrottleTriggered(req, retryAfter, 'rate_limit_exceeded');
          }
          
          this.logger.warn(`Request throttling triggered for user ${userId}`, {
            count: record.count,
            limit: this.options.maxRequests,
            reason: 'rate_limit_exceeded',
            retryAfter
          });
          
          return {
            limit: this.options.maxRequests,
            remaining: 0,
            reset: record.resetTime,
            retryAfter,
            blocked: true,
            reason: 'rate_limit_exceeded'
          };
        }

        // Increment and add new request
        currentCount = record.count + 1;
        resetTime = record.resetTime;
        requests = [...record.requests, {
          userId,
          contentHash,
          timestamp: now,
          content: content.substring(0, 100)
        }].filter(r => r.timestamp > windowStart);
      }
      
      this.memoryStore.set(userId, { count: currentCount, resetTime, requests });
      
      // Clean up expired entries periodically
      if (Math.random() < 0.01) { // 1% chance
        this.cleanupMemoryStore();
      }
    }

    const remaining = Math.max(0, this.options.maxRequests - currentCount);
    
    return {
      limit: this.options.maxRequests,
      remaining,
      reset: resetTime,
      blocked: false
    };
  }

  /**
   * Get throttling headers
   */
  getThrottlingHeaders(info: ThrottlingInfo): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Throttle-Limit': info.limit.toString(),
      'X-Throttle-Remaining': info.remaining.toString(),
      'X-Throttle-Reset': Math.ceil(info.reset / 1000).toString()
    };

    if (info.retryAfter) {
      headers['Retry-After'] = info.retryAfter.toString();
      headers['X-Throttle-Retry-After'] = info.retryAfter.toString();
    }

    if (info.blocked && info.reason) {
      headers['X-Throttle-Reason'] = info.reason;
    }

    return headers;
  }

  /**
   * Clean up expired memory store entries
   */
  private cleanupMemoryStore(): void {
    const now = Date.now();
    for (const [key, record] of this.memoryStore.entries()) {
      if (record.resetTime <= now) {
        this.memoryStore.delete(key);
      }
    }
  }

  /**
   * Reset throttling for a specific user
   */
  async resetThrottle(userId: string): Promise<void> {
    if (this.redisClient?.isReady) {
      await this.redisClient.del(`throttle:${userId}`);
      // Note: We don't delete content keys here as they expire naturally
    } else {
      this.memoryStore.delete(userId);
    }
  }

  /**
   * Get current throttling statistics
   */
  async getStats(): Promise<{
    memoryStoreSize: number;
    redisConnected: boolean;
    options: ThrottlingOptions;
  }> {
    return {
      memoryStoreSize: this.memoryStore.size,
      redisConnected: this.redisClient?.isReady || false,
      options: this.options
    };
  }

  /**
   * Shutdown throttler
   */
  async shutdown(): Promise<void> {
    if (this.redisClient?.isReady) {
      await this.redisClient.quit();
    }
    this.memoryStore.clear();
  }
}

/**
 * Create throttling middleware factory
 */
export function createThrottlingMiddleware(
  options: ThrottlingOptions,
  throttlerOverride?: RequestThrottler
) {
  const throttler = throttlerOverride ?? new RequestThrottler(options);
  const throttlerKey = options.name || `throttler_${options.windowMs}_${options.maxRequests}`;
  const failClosed = options.failClosedOnError ?? Boolean(options.blockOnExceed);

  throttlerHealthRegistry.set(throttlerKey, {
    degraded: false,
    lastErrorAt: null,
    lastErrorMessage: null,
  });

  return async (req: any, res: any, next: any) => {
    try {
      const info = await throttler.checkThrottle(req);

      // Clear degraded health state upon normal recovery
      const currentHealth = throttlerHealthRegistry.get(throttlerKey);
      if (currentHealth?.degraded) {
        throttlerHealthRegistry.set(throttlerKey, {
          degraded: false,
          lastErrorAt: currentHealth.lastErrorAt,
          lastErrorMessage: null,
        });
      }

      // Set throttling headers
      const headers = throttler.getThrottlingHeaders(info);
      Object.entries(headers).forEach(([key, value]) => {
        res.setHeader(key, value);
      });

      if (info.blocked) {
        const errorMessages = {
          empty_content: 'Request content cannot be empty. Please provide valid input.',
          duplicate_content: 'This request appears to be identical to a recent one. Please wait before submitting again.',
          rate_limit_exceeded: `Too many requests. Please wait ${info.retryAfter} seconds before making another request.`,
          distributed_throttle_unavailable: 'Rate limiting backend is temporarily unavailable. Please try again shortly.'
        };

        const message = errorMessages[info.reason as keyof typeof errorMessages] || 
                       'Request throttled. Please try again later.';

        res.status(info.reason === 'distributed_throttle_unavailable' ? 503 : 429).json({
          error: 'Request Throttled',
          message,
          code: info.reason || 'THROTTLED',
          retryAfter: info.retryAfter,
          throttling: {
            limit: info.limit,
            remaining: info.remaining,
            reset: info.reset,
            reason: info.reason
          }
        });
        return;
      }

      next();
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error);
      throttlerHealthRegistry.set(throttlerKey, {
        degraded: true,
        lastErrorAt: new Date().toISOString(),
        lastErrorMessage: errMessage.slice(0, 200),
      });
      winston.error('Request throttling error:', error);

      // SEC-002: Fail closed on AI and protected throttlers when the backing store throws
      if (failClosed) {
        const retryAfter = Math.max(1, Math.ceil(options.windowMs / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        res.status(503).json({
          error: 'Throttling Service Unavailable',
          message: 'Request throttling is temporarily unavailable. Please try again shortly.',
          code: 'THROTTLER_DEGRADED',
          retryAfter,
        });
        return;
      }

      next();
    }
  };
}

/**
 * Specialized throttling configurations
 */

const isDev = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';

// [NOTE] Throttle is environment-aware.
// Development: 100 requests/60s — for testing only.
// Production:  1 request/1s    — enforced strictly.
// Never disable throttle entirely — it is a security boundary.
const userWindowMs    = isDev ? parseInt(process.env.THROTTLE_USER_WINDOW_MS    ?? '60000') : 10000;
const userMaxRequests = isDev ? parseInt(process.env.THROTTLE_USER_MAX_REQUESTS ?? '100')   : 1;

const aiWindowMs      = isDev ? parseInt(process.env.THROTTLE_AI_WINDOW_MS      ?? '60000') : 15000;
const aiMaxRequests   = isDev ? parseInt(process.env.THROTTLE_AI_MAX_REQUESTS   ?? '100')   : 1;

const searchWindowMs  = isDev ? parseInt(process.env.THROTTLE_SEARCH_WINDOW_MS   ?? '60000') : 5000;
const searchMaxReqs   = isDev ? parseInt(process.env.THROTTLE_SEARCH_MAX_REQUESTS ?? '50')   : 3;

// User request throttling (5-10 seconds between requests)
export const userRequestThrottler = createThrottlingMiddleware({
  name: 'user_request_throttler',
  windowMs: userWindowMs,
  maxRequests: userMaxRequests,
  blockOnExceed: true,
  failClosedOnError: true,
  onThrottleTriggered: (req, retryAfter, reason) => {
    winston.warn(`User request throttling triggered for ${req.user?.id || req.ip}`, {
      reason,
      retryAfter,
      userId: req.user?.id,
      ip: req.ip
    });
  }
});

// AI generation specific throttling (stricter for AI endpoints)
export const aiGenerationThrottler = createThrottlingMiddleware({
  name: 'ai_generation_throttler',
  windowMs: aiWindowMs,
  maxRequests: aiMaxRequests,
  blockOnExceed: true,
  failClosedOnError: true,
  onThrottleTriggered: (req, retryAfter, reason) => {
    winston.warn(`AI generation throttling triggered for ${req.user?.id || req.ip}`, {
      reason,
      retryAfter,
      endpoint: req.path,
      userId: req.user?.id
    });
  }
});

// Search/thinking throttling (more lenient for search operations)
export const searchThrottler = createThrottlingMiddleware({
  name: 'search_throttler',
  windowMs: searchWindowMs,
  maxRequests: searchMaxReqs,
  blockOnExceed: true,
  failClosedOnError: true,
  onThrottleTriggered: (req, retryAfter, reason) => {
    winston.warn(`Search throttling triggered for ${req.user?.id || req.ip}`, {
      reason,
      retryAfter,
      endpoint: req.path
    });
  }
});

export default RequestThrottler;