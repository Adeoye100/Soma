'use strict';

const http = require('http');
const fs = require('fs/promises');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

const PORT = parseInt(process.env.PORT || '8080', 10);
const MAX_SCAN_BYTES = parseInt(process.env.MAX_SCAN_BYTES || String(55 * 1024 * 1024), 10);
const SCANNER_API_KEY = (process.env.SCANNER_API_KEY || '').trim();

function timingSafeEquals(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function scanBufferWithClamAv(buffer) {
  const tmpPath = `/tmp/scan_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.bin`;
  try {
    await fs.writeFile(tmpPath, buffer, { mode: 0o600 });
    const { stdout } = await execFileAsync('clamscan', ['--no-summary', '--infected', tmpPath], {
      encoding: 'utf-8',
      timeout: 30_000,
    });
    const infected = typeof stdout === 'string' && stdout.includes('FOUND');
    return {
      clean: !infected,
      engine: 'clamav',
      threats: infected ? [stdout.trim()] : undefined,
    };
  } catch (err) {
    if (err && (err.code === 1 || err.status === 1)) {
      const output = String(err.stdout || err.message || 'Threat detected').trim();
      return { clean: false, engine: 'clamav', threats: [output] };
    }
    throw err;
  } finally {
    await fs.unlink(tmpPath).catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return sendJson(res, 200, { status: 'healthy', engine: 'clamav' });
  }

  if (req.method !== 'POST' || req.url !== '/scan') {
    return sendJson(res, 404, { error: 'Not found' });
  }

  if (SCANNER_API_KEY) {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !timingSafeEquals(token, SCANNER_API_KEY)) {
      return sendJson(res, 401, { clean: false, error: 'Unauthorized scanner request' });
    }
  }

  const chunks = [];
  let totalBytes = 0;

  req.on('data', (chunk) => {
    totalBytes += chunk.length;
    if (totalBytes > MAX_SCAN_BYTES) {
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', async () => {
    if (totalBytes > MAX_SCAN_BYTES) {
      return sendJson(res, 413, { clean: false, threats: ['Payload exceeds maximum scan size'] });
    }
    if (totalBytes === 0) {
      return sendJson(res, 400, { clean: false, threats: ['Empty payload'] });
    }
    try {
      const buffer = Buffer.concat(chunks, totalBytes);
      const result = await scanBufferWithClamAv(buffer);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 503, {
        clean: false,
        engine: 'clamav',
        threats: ['ClamAV scanner unavailable'],
      });
    }
  });
});

server.listen(PORT, () => {
  console.log(`[INFO] Somma ClamAV scanner listening on port ${PORT}`);
});
