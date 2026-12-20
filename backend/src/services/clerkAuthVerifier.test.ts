import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { resolveClerkTrustPolicy, verifyClerkToken } from './clerkAuthVerifier';

describe('clerkAuthVerifier proxy mode support', () => {
  const originalEnv = { ...process.env };
  let publicKeyPem: string;
  let privateKeyPem: string;

  beforeAll(() => {
    const pair = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    publicKeyPem = pair.publicKey;
    privateKeyPem = pair.privateKey;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('derives both FAPI and /__clerk proxy issuers for live *.vercel.app publishable keys', () => {
    delete process.env.CLERK_ISSUER;
    delete process.env.CLERK_PROXY_URL;
    const encoded = Buffer.from('clerk.soma-study-partner.vercel.app$').toString('base64');
    process.env.PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_live_${encoded}`;

    const policy = resolveClerkTrustPolicy();
    expect(policy.allowedIssuers).toContain('https://clerk.soma-study-partner.vercel.app');
    expect(policy.allowedIssuers).toContain('https://soma-study-partner.vercel.app/__clerk');
  });

  it('accepts a production JWT with /__clerk proxy issuer and rejects unrelated issuers', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.CLERK_ISSUER;
    delete process.env.CLERK_PROXY_URL;
    const encoded = Buffer.from('clerk.soma-study-partner.vercel.app$').toString('base64');
    process.env.PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_live_${encoded}`;
    process.env.CLERK_JWT_KEY = publicKeyPem;

    const validProxyToken = jwt.sign(
      { sub: 'user_prod_123', email: 'student@somma.app' },
      privateKeyPem,
      {
        algorithm: 'RS256',
        issuer: 'https://soma-study-partner.vercel.app/__clerk',
        expiresIn: '5m',
      }
    );

    const verified = await verifyClerkToken(validProxyToken);
    expect(verified.id).toBe('user_prod_123');
    expect(verified.email).toBe('student@somma.app');

    const attackerToken = jwt.sign(
      { sub: 'user_evil', email: 'evil@other.vercel.app' },
      privateKeyPem,
      {
        algorithm: 'RS256',
        issuer: 'https://evil.vercel.app/__clerk',
        expiresIn: '5m',
      }
    );

    await expect(verifyClerkToken(attackerToken)).rejects.toThrow(/issuer/i);
  });
});
