const DEFAULT_CLERK_FAPI_ORIGIN = 'https://frontend-api.clerk.dev';

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'accept-encoding',
  'forwarded',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-matched-path',
  'cdn-loop',
]);

function shouldStripRequestHeader(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    STRIPPED_REQUEST_HEADERS.has(lower) ||
    lower.startsWith('x-vercel-') ||
    lower.startsWith('x-invoke-') ||
    lower.startsWith('cf-')
  );
}

const STRIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'set-cookie',
]);

export interface ClerkProxyEnv {
  CLERK_SECRET_KEY?: string;
  CLERK_PROXY_URL?: string;
  CLERK_FRONTEND_API_URL?: string;
}

/**
 * Reconstruct the upstream Clerk Frontend API URL and path cleanly whether the request
 * arrives directly at `/__clerk/...` or via Vercel's rewrite `/api/clerk-proxy?__clerk_path=...`.
 */
export function buildUpstreamUrl(requestUrl: string, fapiOrigin = DEFAULT_CLERK_FAPI_ORIGIN): string {
  const incoming = new URL(requestUrl);
  const cleanOrigin = fapiOrigin.trim().replace(/\/+$/, '') || DEFAULT_CLERK_FAPI_ORIGIN;

  const forwardParams = new URLSearchParams(incoming.searchParams);
  const rewrittenPath = forwardParams.get('__clerk_path') ?? '';
  // Always strip the internal Vercel rewrite param, even when Vercel preserves the
  // original `/__clerk/...` pathname alongside the rewritten query string.
  forwardParams.delete('__clerk_path');

  let upstreamPath: string;
  if (incoming.pathname === '/__clerk' || incoming.pathname.startsWith('/__clerk/')) {
    upstreamPath = incoming.pathname.slice('/__clerk'.length) || '/';
  } else {
    upstreamPath = rewrittenPath
      ? `/${rewrittenPath.replace(/^\/+/, '')}`
      : '/';
  }

  const query = forwardParams.toString();
  return `${cleanOrigin}${upstreamPath}${query ? `?${query}` : ''}`;
}

/**
 * Build outgoing headers for Clerk's Frontend API Proxy specification:
 * requires Clerk-Proxy-Url, Clerk-Secret-Key, and X-Forwarded-For.
 */
export function buildProxyHeaders(
  req: Request,
  env: ClerkProxyEnv
): Headers {
  const incomingUrl = new URL(req.url);
  const publicHost = (
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    incomingUrl.host
  );
  const publicProto = (
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    incomingUrl.protocol.replace(/:$/, '') ||
    'https'
  );
  const proxyUrl = (
    env.CLERK_PROXY_URL?.trim().replace(/\/+$/, '') ||
    `${publicProto}://${publicHost}/__clerk`
  );

  const outgoing = new Headers();
  req.headers.forEach((value, key) => {
    if (!shouldStripRequestHeader(key)) {
      outgoing.set(key, value);
    }
  });

  outgoing.set('Clerk-Proxy-Url', proxyUrl);
  outgoing.set('Clerk-Secret-Key', (env.CLERK_SECRET_KEY || '').trim());

  const forwardedFor = (
    req.headers.get('x-vercel-forwarded-for') ||
    req.headers.get('x-forwarded-for') ||
    req.headers.get('x-real-ip') ||
    req.headers.get('cf-connecting-ip') ||
    '127.0.0.1'
  );
  outgoing.set('X-Forwarded-For', forwardedFor);

  return outgoing;
}

export async function proxyClerkRequest(
  req: Request,
  env: ClerkProxyEnv = (typeof process !== 'undefined' ? (process.env as ClerkProxyEnv) : {}),
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const secretKey = env.CLERK_SECRET_KEY?.trim();
  if (!secretKey) {
    return new Response(
      JSON.stringify({
        error: 'Clerk proxy misconfigured',
        message: 'CLERK_SECRET_KEY environment variable is missing on Vercel.',
      }),
      {
        status: 500,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'x-somma-clerk-proxy': 'missing-secret',
        },
      }
    );
  }

  const targetUrl = buildUpstreamUrl(req.url, env.CLERK_FRONTEND_API_URL || DEFAULT_CLERK_FAPI_ORIGIN);
  const outgoingHeaders = buildProxyHeaders(req, env);

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const rawBody = hasBody ? await req.arrayBuffer() : undefined;

  const upstream = await fetchImpl(targetUrl, {
    method: req.method,
    headers: outgoingHeaders,
    body: rawBody && rawBody.byteLength > 0 ? new Uint8Array(rawBody) : undefined,
    redirect: 'manual',
  });

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.append(key, value);
    }
  });
  responseHeaders.set('x-somma-clerk-proxy', '1');

  // Preserve every Set-Cookie header individually (Clerk issues multiple auth cookies).
  const getSetCookie = (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === 'function') {
    for (const cookie of getSetCookie.call(upstream.headers)) {
      responseHeaders.append('set-cookie', cookie);
    }
  } else {
    const fallbackCookie = upstream.headers.get('set-cookie');
    if (fallbackCookie) {
      responseHeaders.append('set-cookie', fallbackCookie);
    }
  }

  const responseBody = req.method === 'HEAD' ? null : await upstream.arrayBuffer();

  return new Response(responseBody, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

async function handle(req: Request): Promise<Response> {
  try {
    return await proxyClerkRequest(req);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown proxy error';
    return new Response(
      JSON.stringify({
        error: 'Clerk proxy error',
        message,
      }),
      {
        status: 502,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'x-somma-clerk-proxy': 'error',
        },
      }
    );
  }
}

// Vercel Node.js Web Standard Function exports (supported natively for Vite projects)
export async function GET(req: Request): Promise<Response> {
  return handle(req);
}

export async function POST(req: Request): Promise<Response> {
  return handle(req);
}

export async function PUT(req: Request): Promise<Response> {
  return handle(req);
}

export async function PATCH(req: Request): Promise<Response> {
  return handle(req);
}

export async function DELETE(req: Request): Promise<Response> {
  return handle(req);
}

export async function HEAD(req: Request): Promise<Response> {
  return handle(req);
}

export async function OPTIONS(req: Request): Promise<Response> {
  return handle(req);
}
