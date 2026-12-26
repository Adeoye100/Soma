import crypto from 'crypto';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { AuthenticationError } from '@/shared/errors';
import { logger } from '@/shared/utils/logger';

export interface ClerkVerifiedUser {
  id: string;
  email: string;
  username?: string;
  full_name?: string;
  role: string;
}

interface JwkKey {
  kid?: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

interface JwksResponse {
  keys: JwkKey[];
}

interface JwksCacheEntry {
  keys: JwkKey[];
  fetchedAt: number;
}

const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const jwksCache = new Map<string, JwksCacheEntry>();

export interface ClerkResolvedProfile {
  email?: string;
  username?: string;
  full_name?: string;
}

const CLERK_PROFILE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const clerkProfileCache = new Map<string, { profile: ClerkResolvedProfile; fetchedAt: number }>();

/**
 * Look up a Clerk user's primary email, username, and full name via the Clerk Backend API
 * with a 15-minute in-memory cache. Never exposes raw Clerk secrets; skips in unit tests.
 */
export async function resolveClerkUserProfile(sub: string): Promise<ClerkResolvedProfile | null> {
  if (!sub || typeof sub !== 'string') return null;
  const cached = clerkProfileCache.get(sub);
  if (cached && Date.now() - cached.fetchedAt < CLERK_PROFILE_CACHE_TTL_MS) {
    return cached.profile;
  }

  const secretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!secretKey || process.env.NODE_ENV === 'test') {
    return null;
  }

  try {
    const response = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(sub)}`, {
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json',
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(4000) : undefined,
    });
    if (!response.ok) {
      return null;
    }

    const user = (await response.json()) as {
      username?: string | null;
      first_name?: string | null;
      last_name?: string | null;
      primary_email_address_id?: string;
      email_addresses?: Array<{ id?: string; email_address?: string }>;
    };

    const primary = user.email_addresses?.find((e) => e.id === user.primary_email_address_id);
    const resolvedEmail = (primary?.email_address || user.email_addresses?.[0]?.email_address || '')
      .trim()
      .toLowerCase();
    const resolvedUsername = typeof user.username === 'string' && user.username.trim()
      ? user.username.trim()
      : undefined;
    const fullNameParts = [user.first_name, user.last_name]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .map((part) => part.trim());
    const resolvedFullName = fullNameParts.length > 0 ? fullNameParts.join(' ') : undefined;

    const profile: ClerkResolvedProfile = {
      email: resolvedEmail || undefined,
      username: resolvedUsername,
      full_name: resolvedFullName,
    };

    clerkProfileCache.set(sub, { profile, fetchedAt: Date.now() });
    return profile;
  } catch (err: any) {
    logger.warn('[ClerkAuthVerifier] Failed to look up Clerk user profile:', { sub, error: err?.message });
  }

  return null;
}

/**
 * Decode a Clerk publishable key (pk_test_... / pk_live_...) into its Frontend API host.
 */
export function deriveClerkFrontendApiHost(publishableKey?: string): string | null {
  if (!publishableKey) return null;
  const match = publishableKey.trim().match(/^pk_(?:test|live)_(.+)$/);
  if (!match) return null;

  try {
    const decoded = Buffer.from(match[1], 'base64').toString('utf8').replace(/\$$/, '').trim();
    if (!decoded || !decoded.includes('.')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function isClerkConfigured(): boolean {
  return Boolean(
    process.env.CLERK_JWT_KEY ||
    process.env.CLERK_JWKS_URL ||
    process.env.PUBLIC_CLERK_PUBLISHABLE_KEY ||
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.CLERK_SECRET_KEY
  );
}

/**
 * Quickly inspect the unverified JWT header to see if this token is an RS256 Clerk-style token.
 */
export function isClerkTokenCandidate(token: string): boolean {
  if (!isClerkConfigured()) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return header?.alg === 'RS256';
  } catch {
    return false;
  }
}

const PRIVATE_OR_METADATA_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe80:/i,
];

/**
 * Guard against SSRF via misconfigured CLERK_JWKS_URL: require HTTPS and block loopback/private/metadata hosts.
 */
export function assertSafeClerkJwksUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AuthenticationError('Invalid CLERK_JWKS_URL configuration');
  }

  if (parsed.protocol !== 'https:') {
    throw new AuthenticationError('CLERK_JWKS_URL must use HTTPS');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_METADATA_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
    throw new AuthenticationError('CLERK_JWKS_URL cannot target private or loopback addresses');
  }

  return parsed.toString();
}

export interface ClerkTrustPolicy {
  configured: boolean;
  expectedIssuer?: string;
  allowedIssuers: string[];
  expectedAudience?: string;
  requireAudience: boolean;
}

export function resolveClerkTrustPolicy(): ClerkTrustPolicy {
  const configured = isClerkConfigured();
  const explicitIssuer = process.env.CLERK_ISSUER?.trim().replace(/\/+$/, '');
  const explicitProxyUrl = process.env.CLERK_PROXY_URL?.trim().replace(/\/+$/, '');
  const publishableKey = process.env.PUBLIC_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY;
  const derivedHost = deriveClerkFrontendApiHost(publishableKey);

  const allowedIssuers: string[] = [];
  if (explicitIssuer) {
    for (const entry of explicitIssuer.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)) {
      if (!allowedIssuers.includes(entry)) allowedIssuers.push(entry);
    }
  } else {
    if (explicitProxyUrl && !allowedIssuers.includes(explicitProxyUrl)) {
      allowedIssuers.push(explicitProxyUrl);
    }
    if (derivedHost) {
      const fapiIssuer = `https://${derivedHost}`;
      if (!allowedIssuers.includes(fapiIssuer)) allowedIssuers.push(fapiIssuer);

      // When a live Clerk key targets a *.vercel.app host via Frontend API Proxy,
      // Clerk stamps https://<app>.vercel.app/__clerk as the JWT `iss` claim.
      const vercelSubdomainMatch = derivedHost.match(/^clerk\.(.+\.vercel\.app)$/i);
      if (vercelSubdomainMatch) {
        const proxyIssuer = `https://${vercelSubdomainMatch[1]}/__clerk`;
        if (!allowedIssuers.includes(proxyIssuer)) allowedIssuers.push(proxyIssuer);
      }
    }
  }

  const expectedIssuer = allowedIssuers[0];
  const expectedAudience = process.env.CLERK_AUDIENCE?.trim() || undefined;
  const requireAudience = process.env.CLERK_REQUIRE_AUDIENCE === 'true';

  return {
    configured,
    expectedIssuer,
    allowedIssuers,
    expectedAudience,
    requireAudience,
  };
}

async function fetchJwksKeys(forceRefresh = false): Promise<JwkKey[]> {
  const publishableKey = process.env.PUBLIC_CLERK_PUBLISHABLE_KEY || process.env.CLERK_PUBLISHABLE_KEY;
  const frontendHost = deriveClerkFrontendApiHost(publishableKey);

  const explicitJwksUrl = process.env.CLERK_JWKS_URL?.trim();
  const secretKey = process.env.CLERK_SECRET_KEY?.trim();

  // Prefer Clerk's global Backend JWKS endpoint when CLERK_SECRET_KEY is configured:
  // it always resolves reliably even when the frontend uses a /__clerk proxy on *.vercel.app
  // where `clerk.<app>.vercel.app` has no DNS CNAME record.
  const jwksUrl = assertSafeClerkJwksUrl(
    explicitJwksUrl
      || (secretKey ? 'https://api.clerk.com/v1/jwks' : undefined)
      || (frontendHost ? `https://${frontendHost}/.well-known/jwks.json` : 'https://api.clerk.com/v1/jwks')
  );

  const cached = jwksCache.get(jwksUrl);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.keys;
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (jwksUrl === 'https://api.clerk.com/v1/jwks' && secretKey) {
    headers.Authorization = `Bearer ${secretKey}`;
  }

  const response = await fetch(jwksUrl, { headers });
  if (!response.ok) {
    throw new AuthenticationError(`Failed to fetch Clerk JWKS (${response.status})`);
  }

  const body = (await response.json()) as JwksResponse;
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new AuthenticationError('Clerk JWKS endpoint returned no signing keys');
  }

  jwksCache.set(jwksUrl, { keys: body.keys, fetchedAt: Date.now() });
  return body.keys;
}

const ALLOWED_TOKEN_ROLES = new Set(['student', 'educator']);

function normalizeTokenRole(rawRole: unknown): string {
  if (typeof rawRole !== 'string') return 'student';
  const normalized = rawRole.trim().toLowerCase();
  return ALLOWED_TOKEN_ROLES.has(normalized) ? normalized : 'student';
}

function buildUserFromPayload(payload: JwtPayload): ClerkVerifiedUser {
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub) {
    throw new AuthenticationError('Clerk token missing subject claim');
  }

  const email =
    (typeof payload.email === 'string' && payload.email) ||
    (typeof payload.primary_email === 'string' && payload.primary_email) ||
    `${sub}@clerk.local`;

  const rawRole =
    (typeof payload.role === 'string' && payload.role) ||
    (typeof (payload.metadata as Record<string, unknown> | undefined)?.role === 'string'
      ? ((payload.metadata as Record<string, unknown>).role as string)
      : 'student');

  return {
    id: sub,
    email,
    username: typeof payload.username === 'string' ? payload.username : undefined,
    full_name: typeof payload.name === 'string' ? payload.name : undefined,
    role: normalizeTokenRole(rawRole),
  };
}

async function resolveSigningKey(token: string): Promise<string | crypto.KeyObject> {
  const staticPem = process.env.CLERK_JWT_KEY?.replace(/\\n/g, '\n').trim();
  if (staticPem) {
    return staticPem;
  }

  const decodedComplete = jwt.decode(token, { complete: true });
  const kid = decodedComplete && typeof decodedComplete === 'object' ? decodedComplete.header?.kid : undefined;

  let keys = await fetchJwksKeys(false);
  let matchingJwk = kid ? keys.find((k) => k.kid === kid) : keys[0];

  if (!matchingJwk && kid) {
    // Key rotation: force-refresh JWKS once and retry lookup
    keys = await fetchJwksKeys(true);
    matchingJwk = keys.find((k) => k.kid === kid);
  }

  if (!matchingJwk) {
    throw new AuthenticationError('Unable to find matching Clerk signing key');
  }

  return crypto.createPublicKey({ key: matchingJwk as crypto.JsonWebKey, format: 'jwk' });
}

/**
 * Cryptographically verify a Clerk RS256 session JWT using either CLERK_JWT_KEY (PEM)
 * or the Clerk JWKS endpoint derived from PUBLIC_CLERK_PUBLISHABLE_KEY / CLERK_SECRET_KEY.
 */
export async function verifyClerkToken(token: string): Promise<ClerkVerifiedUser> {
  const signingKey = await resolveSigningKey(token);

  const isProd = process.env.NODE_ENV === 'production';
  const trustPolicy = resolveClerkTrustPolicy();
  const explicitTestIssuer = process.env.CLERK_ISSUER?.trim().replace(/\/+$/, '') || undefined;
  const allowedIssuers =
    process.env.NODE_ENV === 'test'
      ? (explicitTestIssuer ? [explicitTestIssuer] : [])
      : trustPolicy.allowedIssuers;
  const expectedAudience = trustPolicy.expectedAudience;

  // M-01: Fail closed in production if Clerk issuer cannot be enforced.
  if (isProd && allowedIssuers.length === 0) {
    logger.error('[ClerkAuthVerifier] Production token rejected: CLERK_ISSUER or PUBLIC_CLERK_PUBLISHABLE_KEY is required');
    throw new AuthenticationError('Authentication trust policy is incomplete');
  }
  if (isProd && trustPolicy.requireAudience && !expectedAudience) {
    logger.error('[ClerkAuthVerifier] Production token rejected: CLERK_AUDIENCE is required when CLERK_REQUIRE_AUDIENCE=true');
    throw new AuthenticationError('Authentication audience policy is incomplete');
  }

  const issuerOption: string | [string, ...string[]] | undefined =
    allowedIssuers.length === 0
      ? undefined
      : allowedIssuers.length === 1
        ? allowedIssuers[0]
        : [allowedIssuers[0], ...allowedIssuers.slice(1)];

  const verifyOptions: jwt.VerifyOptions = {
    algorithms: ['RS256'],
    clockTolerance: 10,
    ...(issuerOption ? { issuer: issuerOption } : {}),
    ...(expectedAudience ? { audience: expectedAudience } : {}),
  };

  try {
    const payload = jwt.verify(token, signingKey, verifyOptions) as JwtPayload;
    const verifiedUser = buildUserFromPayload(payload);

    // Default Clerk session JWTs omit email, username, and full name claims; resolve them
    // via Clerk Backend API (cached) so admin exemptions and Marketplace creator names work.
    if (
      verifiedUser.email.endsWith('@clerk.local') ||
      (!verifiedUser.full_name && !verifiedUser.username)
    ) {
      const profile = await resolveClerkUserProfile(verifiedUser.id);
      if (profile) {
        if (profile.email && verifiedUser.email.endsWith('@clerk.local')) {
          verifiedUser.email = profile.email;
        }
        if (profile.username && !verifiedUser.username) {
          verifiedUser.username = profile.username;
        }
        if (profile.full_name && !verifiedUser.full_name) {
          verifiedUser.full_name = profile.full_name;
        }
      }
    }

    return verifiedUser;
  } catch (err: any) {
    logger.warn('[ClerkAuthVerifier] Token verification failed:', { error: err?.message });
    throw new AuthenticationError(err?.message || 'Invalid or expired Clerk token');
  }
}
