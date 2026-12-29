export interface CloudflareImageModelOption {
  id: string;
  label: string;
  responseType: 'json-base64' | 'binary';
  defaultSteps: number;
  minSteps: number;
  maxSteps: number;
  supportsNegativePrompt: boolean;
  supportsDimensions: boolean;
}

export const CLOUDFLARE_IMAGE_MODELS: CloudflareImageModelOption[] = [
  {
    id: '@cf/black-forest-labs/flux-1-schnell',
    label: 'FLUX.1 Schnell (Fast & Sharp)',
    responseType: 'json-base64',
    defaultSteps: 4,
    minSteps: 1,
    maxSteps: 8,
    supportsNegativePrompt: false,
    supportsDimensions: false,
  },
  {
    id: '@cf/bytedance/stable-diffusion-xl-lightning',
    label: 'SDXL Lightning (Ultra-Fast)',
    responseType: 'binary',
    defaultSteps: 4,
    minSteps: 1,
    maxSteps: 20,
    supportsNegativePrompt: true,
    supportsDimensions: true,
  },
  {
    id: '@cf/stabilityai/stable-diffusion-xl-base-1.0',
    label: 'SDXL Base 1.0 (Detailed)',
    responseType: 'binary',
    defaultSteps: 20,
    minSteps: 1,
    maxSteps: 20,
    supportsNegativePrompt: true,
    supportsDimensions: true,
  },
  {
    id: '@cf/lykon/dreamshaper-8-lcm',
    label: 'DreamShaper 8 LCM (Stylized)',
    responseType: 'binary',
    defaultSteps: 8,
    minSteps: 1,
    maxSteps: 20,
    supportsNegativePrompt: true,
    supportsDimensions: true,
  },
];

export const CLOUDFLARE_MODEL_MAP = new Map<string, CloudflareImageModelOption>(
  CLOUDFLARE_IMAGE_MODELS.map((m) => [m.id, m]),
);

export const DEFAULT_CLOUDFLARE_MODEL_ID = '@cf/black-forest-labs/flux-1-schnell';

export const CLOUDFLARE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1024, height: 576 },
  '9:16': { width: 576, height: 1024 },
  '4:3': { width: 1024, height: 768 },
  '3:4': { width: 768, height: 1024 },
  '21:9': { width: 1024, height: 448 },
};

const FETCH_TIMEOUT_MS = 60_000;
const ACCOUNT_ID_RE = /^[a-fA-F0-9]{16,64}$/;
const ALLOWED_IMAGE_MIME_RE = /^image\/(png|jpeg|webp)$/i;

function cleanEnvValue(raw: string | undefined, varName: string, placeholder: string): string | null {
  let val = (raw ?? '').replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim();
  const prefixRe = new RegExp(`^${varName}\\s*=\\s*`, 'i');
  val = val.replace(prefixRe, '').trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'")) ||
    (val.startsWith('\u201C') && val.endsWith('\u201D'))
  ) {
    val = val.slice(1, -1).trim();
  }
  if (!val || val === placeholder) return null;
  return val;
}

function getCloudflareCredentials(): { accountId: string; apiToken: string } | null {
  const accountId = cleanEnvValue(
    process.env.CLOUDFLARE_ACCOUNT_ID,
    'CLOUDFLARE_ACCOUNT_ID',
    'MY_CLOUDFLARE_ACCOUNT_ID',
  );
  const apiToken = cleanEnvValue(
    process.env.CLOUDFLARE_API_TOKEN,
    'CLOUDFLARE_API_TOKEN',
    'MY_CLOUDFLARE_API_TOKEN',
  );
  if (!accountId || !apiToken) return null;
  return { accountId, apiToken };
}

export function isCloudflareConfigured(): boolean {
  const creds = getCloudflareCredentials();
  return Boolean(creds && ACCOUNT_ID_RE.test(creds.accountId));
}

export function getPublicCloudflareModels() {
  return CLOUDFLARE_IMAGE_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    defaultSteps: m.defaultSteps,
    minSteps: m.minSteps,
    maxSteps: m.maxSteps,
    supportsNegativePrompt: m.supportsNegativePrompt,
    supportsDimensions: m.supportsDimensions,
  }));
}

function redactErrorText(input: string): string {
  return input.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim().slice(0, 220);
}

function detectMimeFromBase64(base64: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

export interface GenerateCloudflareImageOptions {
  prompt: string;
  negativePrompt?: string;
  aspectRatio: string;
  steps?: number;
  model?: string;
  seed?: number;
}

export interface GenerateCloudflareImageResult {
  imageUrl: string;
  model: string;
  mimeType: string;
  width: number;
  height: number;
  seed: string | null;
  durationMs: number;
}

export async function generateCloudflareImage(
  opts: GenerateCloudflareImageOptions,
): Promise<GenerateCloudflareImageResult> {
  const creds = getCloudflareCredentials();
  if (!creds) {
    throw new Error(
      'Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings > Secrets.',
    );
  }
  if (!ACCOUNT_ID_RE.test(creds.accountId)) {
    throw new Error(
      'CLOUDFLARE_ACCOUNT_ID format looks invalid. Use the 32-character hexadecimal Account ID from your Cloudflare dashboard.',
    );
  }

  const modelId = opts.model && CLOUDFLARE_MODEL_MAP.has(opts.model) ? opts.model : DEFAULT_CLOUDFLARE_MODEL_ID;
  const spec = CLOUDFLARE_MODEL_MAP.get(modelId)!;
  const dims = CLOUDFLARE_DIMENSIONS[opts.aspectRatio] ?? CLOUDFLARE_DIMENSIONS['1:1'];
  const clampedSteps = Math.max(
    spec.minSteps,
    Math.min(spec.maxSteps, Math.round(opts.steps ?? spec.defaultSteps)),
  );

  const payload: Record<string, unknown> = {
    prompt: opts.prompt.trim().slice(0, 1500),
  };

  if (spec.id === '@cf/black-forest-labs/flux-1-schnell') {
    payload.steps = clampedSteps;
    if (typeof opts.seed === 'number' && Number.isFinite(opts.seed)) {
      payload.seed = Math.round(opts.seed);
    }
  } else {
    payload.num_steps = clampedSteps;
    payload.width = dims.width;
    payload.height = dims.height;
    if (spec.supportsNegativePrompt && opts.negativePrompt?.trim()) {
      payload.negative_prompt = opts.negativePrompt.trim().slice(0, 800);
    }
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${creds.accountId}/ai/run/${modelId}`;
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not reach Cloudflare Workers AI (${redactErrorText(msg)}). Please try again.`);
  }

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();

  if (!response.ok) {
    const rawText = await response.text().catch(() => '');
    let upstreamMsg = redactErrorText(rawText);
    try {
      const parsed = JSON.parse(rawText) as { errors?: Array<{ message?: string }>; messages?: Array<{ message?: string }> };
      const firstErr = parsed.errors?.[0]?.message || parsed.messages?.[0]?.message;
      if (firstErr) upstreamMsg = redactErrorText(firstErr);
    } catch {
      // keep redacted raw text
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Cloudflare authentication failed (${response.status}${upstreamMsg ? `: ${upstreamMsg}` : ''}). Verify CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (needs Workers AI Read/Edit permission).`,
      );
    }
    if (response.status === 429) {
      throw new Error(
        `Cloudflare Workers AI rate limit or daily free neuron quota reached${upstreamMsg ? ` (${upstreamMsg})` : ''}. Please wait briefly and try again.`,
      );
    }
    throw new Error(
      `Cloudflare Workers AI rejected the request (HTTP ${response.status}${upstreamMsg ? `: ${upstreamMsg}` : ''}).`,
    );
  }

  const durationMs = Date.now() - startedAt;

  if (contentType === 'application/json' || spec.responseType === 'json-base64') {
    const json = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: Array<{ message?: string }>;
      result?: { image?: string };
    };
    const b64 = typeof json.result?.image === 'string' ? json.result.image.replace(/\s+/g, '') : '';
    if (!b64) {
      const errMsg = json.errors?.[0]?.message ? redactErrorText(json.errors[0].message) : '';
      throw new Error(
        errMsg
          ? `Cloudflare Workers AI returned no image (${errMsg}).`
          : 'Cloudflare Workers AI finished without returning an image. Please try again.',
      );
    }
    const mimeType = detectMimeFromBase64(b64);
    return {
      imageUrl: `data:${mimeType};base64,${b64}`,
      model: spec.id,
      mimeType,
      width: spec.supportsDimensions ? dims.width : 1024,
      height: spec.supportsDimensions ? dims.height : 1024,
      seed: typeof opts.seed === 'number' && Number.isFinite(opts.seed) ? String(Math.round(opts.seed)) : null,
      durationMs,
    };
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) {
    throw new Error('Cloudflare Workers AI returned an empty image response. Please try again.');
  }
  const mimeType = ALLOWED_IMAGE_MIME_RE.test(contentType) ? contentType : 'image/png';
  const base64 = buffer.toString('base64');

  return {
    imageUrl: `data:${mimeType};base64,${base64}`,
    model: spec.id,
    mimeType,
    width: dims.width,
    height: dims.height,
    seed: null,
    durationMs,
  };
}
