import { createClient, RedisClientType } from 'redis';
import type { IncrementResponse, Options, Store } from 'express-rate-limit';
import { config } from '@/config';
import { logger } from '@/shared/utils/logger';

export interface RateLimitPosture {
  mode: 'redis' | 'memory-single-instance';
  redisEnabled: boolean;
  redisReady: boolean;
  distributedRequired: boolean;
}

/**
 * Redis-backed express-rate-limit Store with atomic INCR + PEXPIRE windows.
 * Falls back to a local bounded Map when Redis is disabled (single-instance mode)
 * or fails closed when REQUIRE_DISTRIBUTED_RATE_LIMIT=true.
 */
export class DistributedRateLimitStore implements Store {
  private windowMs = 15 * 60 * 1000;
  public readonly prefix: string;
  private readonly requireDistributed: boolean;
  private redisClient?: RedisClientType;
  private readonly memoryHits = new Map<string, { totalHits: number; resetTimeMs: number }>();

  constructor(options?: {
    prefix?: string;
    requireDistributed?: boolean;
    redisClient?: RedisClientType;
  }) {
    this.prefix = options?.prefix || 'soma:rl:';
    this.requireDistributed =
      options?.requireDistributed ?? process.env.REQUIRE_DISTRIBUTED_RATE_LIMIT === 'true';

    if (options?.redisClient) {
      this.redisClient = options.redisClient;
    } else if (config.redisEnabled && config.redisUrl) {
      void this.connectRedis();
    }
  }

  private async connectRedis(): Promise<void> {
    try {
      const client: RedisClientType = createClient({
        url: config.redisUrl,
        pingInterval: 60_000,
        socket: {
          reconnectStrategy: (retries) => Math.min(retries * 200, 5000),
        },
      });

      client.on('error', (err) => {
        logger.warn('[RateLimitStore] Redis error', { error: err?.message });
      });

      await client.connect();
      this.redisClient = client;
      logger.info('[RateLimitStore] Connected to Redis for distributed rate limiting');
    } catch (err: any) {
      logger.warn('[RateLimitStore] Redis connection failed; using memory fallback unless strict', {
        error: err?.message,
      });
    }
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  getPosture(): RateLimitPosture {
    const redisReady = Boolean(this.redisClient?.isReady);
    return {
      mode: redisReady ? 'redis' : 'memory-single-instance',
      redisEnabled: config.redisEnabled,
      redisReady,
      distributedRequired: this.requireDistributed,
    };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const namespacedKey = `${this.prefix}${key}`;

    if (this.redisClient?.isReady) {
      try {
        const totalHits = await this.redisClient.incr(namespacedKey);
        if (totalHits === 1) {
          await this.redisClient.pExpire(namespacedKey, this.windowMs);
        }
        const ttlMs = await this.redisClient.pTTL(namespacedKey);
        const remainingMs = ttlMs > 0 ? ttlMs : this.windowMs;
        return {
          totalHits,
          resetTime: new Date(Date.now() + remainingMs),
        };
      } catch (err: any) {
        logger.warn('[RateLimitStore] Redis increment failed', { error: err?.message });
        if (this.requireDistributed) {
          throw new Error('Distributed rate-limit store unavailable');
        }
      }
    } else if (this.requireDistributed) {
      throw new Error('Distributed rate-limit store required but Redis is not connected');
    }

    const now = Date.now();
    // Bound memory map size against high-cardinality IP flood attacks
    if (this.memoryHits.size > 10_000) {
      for (const [k, entry] of this.memoryHits) {
        if (entry.resetTimeMs <= now) {
          this.memoryHits.delete(k);
        }
      }
      if (this.memoryHits.size > 10_000) {
        const oldestKey = this.memoryHits.keys().next().value;
        if (oldestKey) this.memoryHits.delete(oldestKey);
      }
    }

    const existing = this.memoryHits.get(namespacedKey);
    if (!existing || existing.resetTimeMs <= now) {
      const resetTimeMs = now + this.windowMs;
      this.memoryHits.set(namespacedKey, { totalHits: 1, resetTimeMs });
      return { totalHits: 1, resetTime: new Date(resetTimeMs) };
    }

    existing.totalHits += 1;
    return { totalHits: existing.totalHits, resetTime: new Date(existing.resetTimeMs) };
  }

  async decrement(key: string): Promise<void> {
    const namespacedKey = `${this.prefix}${key}`;
    if (this.redisClient?.isReady) {
      await this.redisClient.decr(namespacedKey).catch(() => {});
      return;
    }
    const existing = this.memoryHits.get(namespacedKey);
    if (existing && existing.totalHits > 0) {
      existing.totalHits -= 1;
    }
  }

  async resetKey(key: string): Promise<void> {
    const namespacedKey = `${this.prefix}${key}`;
    if (this.redisClient?.isReady) {
      await this.redisClient.del(namespacedKey).catch(() => {});
    }
    this.memoryHits.delete(namespacedKey);
  }

  async shutdown(): Promise<void> {
    if (this.redisClient?.isOpen) {
      await this.redisClient.quit().catch(() => {});
    }
  }
}

export const globalRateLimitStore = new DistributedRateLimitStore({ prefix: 'soma:global-rl:' });
