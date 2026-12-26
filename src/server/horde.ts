export interface AiHordeModelOption {
  id: string;
  label: string;
}

export const AI_HORDE_MODELS: AiHordeModelOption[] = [
  { id: 'auto', label: 'Auto (Fastest Available)' },
  { id: 'Deliberate', label: 'Deliberate' },
  { id: 'DreamShaper', label: 'DreamShaper' },
  { id: 'Realistic Vision', label: 'Realistic Vision' },
  { id: 'stable_diffusion', label: 'Stable Diffusion 1.5' },
  { id: 'AlbedoBase XL (SDXL)', label: 'AlbedoBase XL (SDXL)' },
];

export const AI_HORDE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 512, height: 512 },
  '16:9': { width: 576, height: 320 },
  '9:16': { width: 320, height: 576 },
  '4:3': { width: 512, height: 384 },
  '3:4': { width: 384, height: 512 },
  '21:9': { width: 640, height: 256 },
};

const JOB_ID_RE = /^[a-zA-Z0-9-]{8,64}$/;

function getAiHordeApiKey(): string | null {
  let key = (process.env.AI_HORDE_API_KEY ?? '').replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim();
  key = key.replace(/^AI_HORDE_API_KEY\s*=\s*/i, '').trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'")) ||
    (key.startsWith('\u201C') && key.endsWith('\u201D'))
  ) {
    key = key.slice(1, -1).trim();
  }
  if (!key || key === 'MY_AI_HORDE_API_KEY') return null;
  return key;
}

function getAiHordeBaseUrl(): string {
  const raw = process.env.AI_HORDE_BASE_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  return 'https://aihorde.net/api/v2';
}

export function isAiHordeConfigured(): boolean {
  return getAiHordeApiKey() !== null;
}

function redactErrorText(input: string): string {
  return input.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim().slice(0, 220);
}

export interface StartAiHordeJobOptions {
  prompt: string;
  negativePrompt?: string;
  aspectRatio: string;
  steps?: number;
  model?: string;
}

export interface StartAiHordeJobResult {
  id: string;
  kudos: number | null;
  width: number;
  height: number;
}

export async function startAiHordeImageJob(opts: StartAiHordeJobOptions): Promise<StartAiHordeJobResult> {
  const apiKey = getAiHordeApiKey();
  if (!apiKey) {
    throw new Error(
      'AI_HORDE_API_KEY is not configured. Add it in Settings > Secrets to generate images with AI Horde.',
    );
  }

  const dims = AI_HORDE_DIMENSIONS[opts.aspectRatio] ?? AI_HORDE_DIMENSIONS['1:1'];
  const fullPrompt = opts.negativePrompt?.trim()
    ? `${opts.prompt.trim()} ### ${opts.negativePrompt.trim()}`
    : opts.prompt.trim();

  const steps = Math.max(10, Math.min(40, Math.round(opts.steps ?? 20)));
  const payload: Record<string, unknown> = {
    prompt: fullPrompt,
    params: {
      width: dims.width,
      height: dims.height,
      steps,
      n: 1,
      sampler_name: 'k_euler_a',
      cfg_scale: 7,
    },
    nsfw: false,
    censor_nsfw: true,
    trusted_workers: false,
    r2: true,
  };

  if (opts.model && opts.model !== 'auto') {
    payload.models = [opts.model];
  }

  const endpoint = `${getAiHordeBaseUrl()}/generate/async`;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
        'Client-Agent': 'ByteAI:1.0:https://aihorde.net',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not reach AI Horde (${redactErrorText(msg)}). Please try again.`);
  }

  const rawText = await response.text().catch(() => '');
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    // non-JSON response handled below
  }

  if (!response.ok) {
    const upstreamMsg = typeof json.message === 'string' ? redactErrorText(json.message) : redactErrorText(rawText);
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `AI Horde authentication failed (${response.status}${upstreamMsg ? `: ${upstreamMsg}` : ''}). Verify AI_HORDE_API_KEY in Settings > Secrets.`,
      );
    }
    if (response.status === 429) {
      throw new Error(
        `AI Horde rate limit or kudos limit reached${upstreamMsg ? ` (${upstreamMsg})` : ''}. Wait briefly or lower steps/size.`,
      );
    }
    throw new Error(
      `AI Horde rejected the request (HTTP ${response.status}${upstreamMsg ? `: ${upstreamMsg}` : ''}).`,
    );
  }

  const id = typeof json.id === 'string' ? json.id : '';
  if (!JOB_ID_RE.test(id)) {
    throw new Error('AI Horde did not return a valid generation job ID.');
  }

  return {
    id,
    kudos: typeof json.kudos === 'number' ? json.kudos : null,
    width: dims.width,
    height: dims.height,
  };
}

export interface AiHordeJobStatus {
  id: string;
  done: boolean;
  faulted: boolean;
  isPossible: boolean;
  waiting: number;
  processing: number;
  queuePosition: number;
  waitTime: number;
  imageUrl: string | null;
  model: string | null;
  seed: string | null;
  workerName: string | null;
  error: string | null;
}

export async function checkAiHordeImageJob(jobId: string): Promise<AiHordeJobStatus> {
  if (!JOB_ID_RE.test(jobId)) {
    throw new Error('Invalid AI Horde job ID.');
  }

  const baseUrl = getAiHordeBaseUrl();
  const headers: Record<string, string> = {
    'Client-Agent': 'ByteAI:1.0:https://aihorde.net',
  };
  const apiKey = getAiHordeApiKey();
  if (apiKey) headers.apikey = apiKey;

  const checkRes = await fetch(`${baseUrl}/generate/check/${encodeURIComponent(jobId)}`, { headers });
  if (!checkRes.ok) {
    if (checkRes.status === 404) {
      return {
        id: jobId,
        done: false,
        faulted: true,
        isPossible: false,
        waiting: 0,
        processing: 0,
        queuePosition: 0,
        waitTime: 0,
        imageUrl: null,
        model: null,
        seed: null,
        workerName: null,
        error: 'Generation job expired or was not found on AI Horde.',
      };
    }
    throw new Error(`Could not check AI Horde job status (HTTP ${checkRes.status}).`);
  }

  const check = (await checkRes.json()) as {
    done?: boolean;
    faulted?: boolean;
    is_possible?: boolean;
    waiting?: number;
    processing?: number;
    queue_position?: number;
    wait_time?: number;
  };

  if (check.faulted) {
    return {
      id: jobId,
      done: true,
      faulted: true,
      isPossible: false,
      waiting: 0,
      processing: 0,
      queuePosition: 0,
      waitTime: 0,
      imageUrl: null,
      model: null,
      seed: null,
      workerName: null,
      error: 'AI Horde reported a worker error while generating this image. Please try again.',
    };
  }

  if (!check.done) {
    return {
      id: jobId,
      done: false,
      faulted: false,
      isPossible: check.is_possible !== false,
      waiting: check.waiting ?? 0,
      processing: check.processing ?? 0,
      queuePosition: check.queue_position ?? 0,
      waitTime: check.wait_time ?? 0,
      imageUrl: null,
      model: null,
      seed: null,
      workerName: null,
      error: check.is_possible === false ? 'No online AI Horde worker currently supports that model. Try "Auto (Fastest Available)".' : null,
    };
  }

  const statusRes = await fetch(`${baseUrl}/generate/status/${encodeURIComponent(jobId)}`, { headers });
  if (!statusRes.ok) {
    throw new Error(`Could not fetch finished AI Horde image (HTTP ${statusRes.status}).`);
  }

  const status = (await statusRes.json()) as {
    done?: boolean;
    faulted?: boolean;
    generations?: Array<{
      img?: string;
      seed?: string | number;
      model?: string;
      worker_name?: string;
      censored?: boolean;
    }>;
  };

  const gen = status.generations?.[0];
  let imageUrl: string | null = null;
  if (gen?.img) {
    if (/^https?:\/\//i.test(gen.img)) {
      imageUrl = gen.img;
    } else if (/^data:image\//i.test(gen.img)) {
      imageUrl = gen.img;
    } else {
      // Raw base64 WebP returned when r2 is unavailable
      imageUrl = `data:image/webp;base64,${gen.img}`;
    }
  }

  return {
    id: jobId,
    done: true,
    faulted: Boolean(status.faulted || !imageUrl),
    isPossible: true,
    waiting: 0,
    processing: 0,
    queuePosition: 0,
    waitTime: 0,
    imageUrl,
    model: gen?.model ?? null,
    seed: gen?.seed !== undefined ? String(gen.seed) : null,
    workerName: gen?.worker_name ?? null,
    error: !imageUrl
      ? gen?.censored
        ? 'The generated image was filtered by AI Horde safety settings. Try adjusting your prompt.'
        : 'AI Horde finished without returning an image. Please try again.'
      : null,
  };
}
