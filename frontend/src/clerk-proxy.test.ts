import { describe, it, expect, vi } from 'vitest';
import { buildUpstreamUrl, buildProxyHeaders, proxyClerkRequest } from '../api/clerk-proxy';

describe('Vercel Clerk Frontend API Proxy (/api/clerk-proxy)', () => {
  it('reconstructs upstream URL from direct /__clerk paths and preserves query params', () => {
    const url = buildUpstreamUrl(
      'https://soma-study-partner.vercel.app/__clerk/npm/@clerk/clerk-js@6/dist/clerk.browser.js?v=1'
    );
    expect(url).toBe(
      'https://frontend-api.clerk.dev/npm/@clerk/clerk-js@6/dist/clerk.browser.js?v=1'
    );
  });

  it('reconstructs upstream URL from Vercel rewrite /api/clerk-proxy?__clerk_path=... without leaking __clerk_path', () => {
    const url = buildUpstreamUrl(
      'https://soma-study-partner.vercel.app/api/clerk-proxy?__clerk_path=v1/oauth_callback&code=abc123&state=xyz'
    );
    expect(url).toBe(
      'https://frontend-api.clerk.dev/v1/oauth_callback?code=abc123&state=xyz'
    );
  });

  it('strips __clerk_path even when Vercel preserves both /__clerk pathname and rewrite query param', () => {
    const url = buildUpstreamUrl(
      'https://soma-study-partner.vercel.app/__clerk/v1/client/sign_ins?__clerk_api_version=2026-11-18&_clerk_js_version=6.50.6&__clerk_path=v1%2Fclient%2Fsign_ins'
    );
    expect(url).toBe(
      'https://frontend-api.clerk.dev/v1/client/sign_ins?__clerk_api_version=2026-11-18&_clerk_js_version=6.50.6'
    );
    expect(url).not.toContain('__clerk_path');
  });

  it('injects required Clerk-Proxy-Url, Clerk-Secret-Key, and X-Forwarded-For headers while stripping host', () => {
    const req = new Request('https://soma-study-partner.vercel.app/__clerk/v1/environment', {
      method: 'GET',
      headers: {
        host: 'soma-study-partner.vercel.app',
        'x-forwarded-for': '198.51.100.14',
        cookie: '__client=test-cookie',
      },
    });

    const headers = buildProxyHeaders(req, { CLERK_SECRET_KEY: 'sk_live_test_secret' });
    expect(headers.get('Clerk-Proxy-Url')).toBe('https://soma-study-partner.vercel.app/__clerk');
    expect(headers.get('Clerk-Secret-Key')).toBe('sk_live_test_secret');
    expect(headers.get('X-Forwarded-For')).toBe('198.51.100.14');
    expect(headers.get('cookie')).toBe('__client=test-cookie');
    expect(headers.get('host')).toBeNull();
  });

  it('returns 500 with clear message when CLERK_SECRET_KEY is missing', async () => {
    const req = new Request('https://soma-study-partner.vercel.app/__clerk/v1/environment');
    const res = await proxyClerkRequest(req, {});
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.message).toMatch(/CLERK_SECRET_KEY/);
  });

  it('forwards POST body with redirect: manual and preserves Location and multiple Set-Cookie headers', async () => {
    const mockFetch = vi.fn().mockImplementation(async () => {
      const headers = new Headers({
        location: 'https://soma-study-partner.vercel.app/',
        'content-type': 'application/json',
        'content-encoding': 'gzip',
      });
      headers.append('set-cookie', '__client=aaa; Path=/; HttpOnly; Secure');
      headers.append('set-cookie', '__session=bbb; Path=/; Secure');
      return new Response('{"ok":true}', { status: 302, headers });
    });

    const req = new Request(
      'https://soma-study-partner.vercel.app/api/clerk-proxy?__clerk_path=v1/client/sign_ins',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': '203.0.113.5',
        },
        body: 'identifier=student%40example.com',
      }
    );

    const res = await proxyClerkRequest(
      req,
      { CLERK_SECRET_KEY: 'sk_live_test_secret' },
      mockFetch as unknown as typeof fetch
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0];
    expect(calledUrl).toBe('https://frontend-api.clerk.dev/v1/client/sign_ins');
    expect(calledInit.redirect).toBe('manual');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://soma-study-partner.vercel.app/');
    expect(res.headers.get('content-encoding')).toBeNull();
    expect(res.headers.get('x-somma-clerk-proxy')).toBe('1');
    const cookies = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain('__client=aaa');
    expect(cookies[1]).toContain('__session=bbb');
  });
});
