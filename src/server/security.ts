import type { Request, Response, NextFunction } from 'express';

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_BUCKETS = 10_000;

function pruneExpiredBuckets(now: number): void {
  for (const [k, v] of rateBuckets) {
    if (now > v.resetAt) {
      rateBuckets.delete(k);
    }
  }
}

setInterval(() => pruneExpiredBuckets(Date.now()), 60_000).unref();

export function rateLimit(maxRequests = 90, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key =
      (req as { dbUser?: { uid?: string } }).dbUser?.uid ??
      req.ip ??
      'anonymous';
    const now = Date.now();
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneExpiredBuckets(now);
    }
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      const resetAt = now + windowMs;
      rateBuckets.set(key, { count: 1, resetAt });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - 1)));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAt / 1000)));
      next();
      return;
    }
    const resetEpoch = Math.ceil(bucket.resetAt / 1000);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Reset', String(resetEpoch));
    if (bucket.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment before sending another request.',
        limitType: 'rpm',
        limit: maxRequests,
        used: bucket.count,
        retryAfterSeconds: retryAfter,
      });
      return;
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - bucket.count)));
    next();
  };
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
}

export const ALLOWED_DOC_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/pdf',
  'application/vnd.android.package-archive',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/m4a',
  'audio/mp4',
]);

export function validateExternalEndpointUrl(rawUrl: string): { ok: boolean; error?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
    }
    const host = parsed.hostname.toLowerCase();
    // Allow saving localhost / private Ollama endpoint URLs as metadata,
    // but we NEVER fetch private/loopback URLs from this cloud server (SSRF protection).
    if (!host) {
      return { ok: false, error: 'Invalid host in URL.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Please enter a valid URL.' };
  }
}

export function isPrivateOrLoopbackHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function sanitizeApiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('live web search grounding requires')) {
    return {
      status: 429,
      message: raw,
    };
  }
  if (lower.includes('cohere_api_key is not configured')) {
    return { status: 503, message: raw };
  }
  if (lower.includes('cohere authentication failed')) {
    return { status: 401, message: raw };
  }
  if (lower.includes('cohere api rate limit')) {
    return { status: 429, message: raw };
  }
  if (lower.includes('cohere rejected the request')) {
    return { status: 400, message: raw };
  }
  if (lower.includes('cohere model "') || lower.includes('cohere request failed')) {
    return { status: 502, message: raw };
  }
  if (lower.includes('openrouter_api_key is not configured')) {
    return { status: 503, message: raw };
  }
  if (lower.includes('openrouter authentication failed')) {
    return { status: 401, message: raw };
  }
  if (lower.includes('openrouter credit balance')) {
    return { status: 402, message: raw };
  }
  if (lower.includes('openrouter api rate limit')) {
    return { status: 429, message: raw };
  }
  if (lower.includes('openrouter rejected the request')) {
    return { status: 400, message: raw };
  }
  if (lower.includes('openrouter model "') || lower.includes('openrouter request failed')) {
    return { status: 502, message: raw };
  }
  if (lower.includes('groq_api_key is not configured')) {
    return { status: 503, message: raw };
  }
  if (lower.includes('groq authentication failed')) {
    return { status: 401, message: raw };
  }
  if (lower.includes('groq api rate limit')) {
    return { status: 429, message: raw };
  }
  if (lower.includes('groq rejected the request')) {
    return { status: 400, message: raw };
  }
  if (lower.includes('groq model "') || lower.includes('groq request failed')) {
    return { status: 502, message: raw };
  }
  if (lower.includes('ollama_api_key is not configured')) {
    return { status: 503, message: raw };
  }
  if (lower.includes('ollama authentication failed')) {
    return { status: 401, message: raw };
  }
  if (lower.includes('ollama cloud credit balance')) {
    return { status: 402, message: raw };
  }
  if (lower.includes('ollama api rate limit')) {
    return { status: 429, message: raw };
  }
  if (lower.includes('ollama rejected the request')) {
    return { status: 400, message: raw };
  }
  if (lower.includes('ollama cloud model "') || lower.includes('ollama request failed') || lower.includes('ollama returned an empty')) {
    return { status: 502, message: raw };
  }
  if (lower.includes('model_timeout_')) {
    return {
      status: 504,
      message: 'The AI model took too long to respond. Please try again or switch to Gemini 3.5 Flash Lite or Groq.',
    };
  }
  if (lower.includes('empty response')) {
    return { status: 502, message: raw };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Please check your Gemini API key in Settings > Secrets and try again.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'API quota limit reached for this feature. Please wait briefly or select a billing-enabled API key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'The requested AI model or resource is unavailable.',
    };
  }
  return {
    status: 500,
    message: 'The request could not be completed. Please try again.',
  };
}
