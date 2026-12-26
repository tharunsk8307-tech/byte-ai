import type { ModelCatalogItem } from './gemini.ts';

export const OLLAMA_CLOUD_MODELS: Omit<ModelCatalogItem, 'status'>[] = [
  {
    id: 'gemma4:31b',
    name: 'Gemma 4 31B (Ollama Cloud)',
    provider: 'ollama-cloud',
    capabilities: ['Chat', 'Streaming', 'Cloud Hosted', 'General'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Gemma 4 31B hosted on Ollama Cloud via your server-side OLLAMA_API_KEY.',
    tier: 'external-key',
  },
  {
    id: 'kimi-k2.6',
    name: 'Kimi K2.6 (Ollama Cloud)',
    provider: 'ollama-cloud',
    capabilities: ['Chat', 'Streaming', 'Cloud Hosted', 'Analysis'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Kimi K2.6 instruction model served through Ollama Cloud.',
    tier: 'external-key',
  },
  {
    id: 'glm-5.3',
    name: 'GLM 5.3 (Ollama Cloud)',
    provider: 'ollama-cloud',
    capabilities: ['Chat', 'Streaming', 'Cloud Hosted', 'Multilingual'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'GLM 5.3 model available through Ollama Cloud inference.',
    tier: 'external-key',
  },
  {
    id: 'nemotron-3-super',
    name: 'Nemotron 3 Super (Ollama Cloud)',
    provider: 'ollama-cloud',
    capabilities: ['Chat', 'Streaming', 'Cloud Hosted', 'Reasoning'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'NVIDIA Nemotron 3 Super routed through Ollama Cloud.',
    tier: 'external-key',
  },
];

export const OLLAMA_CLOUD_MODEL_IDS = new Set(OLLAMA_CLOUD_MODELS.map((m) => m.id));

function getOllamaApiKey(): string | null {
  let key = (process.env.OLLAMA_API_KEY ?? '').replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim();
  // Defensively strip accidental env assignment prefix, wrapping straight/curly quotes, or leading "Bearer "
  key = key.replace(/^OLLAMA_API_KEY\s*=\s*/i, '').trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'")) ||
    (key.startsWith('\u201C') && key.endsWith('\u201D'))
  ) {
    key = key.slice(1, -1).trim();
  }
  if (/^bearer\s+/i.test(key)) {
    key = key.replace(/^bearer\s+/i, '').trim();
  }
  if (!key || key === 'MY_OLLAMA_API_KEY') return null;
  return key;
}

function getOllamaBaseUrl(): string {
  const raw = process.env.OLLAMA_BASE_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase();
      const isLoopback =
        host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]';
      if (!isLoopback) {
        const cleaned = raw.replace(/\/+$/, '');
        return cleaned.endsWith('/v1') ? cleaned : `${cleaned}/v1`;
      }
    } catch {
      // fall through to Ollama Cloud default
    }
  }
  return 'https://ollama.com/v1';
}

export function isOllamaConfigured(): boolean {
  return getOllamaApiKey() !== null;
}

export function isOllamaCloudModel(model?: string): boolean {
  return Boolean(model && OLLAMA_CLOUD_MODEL_IDS.has(model));
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamOllamaOptions {
  model: string;
  messages: OllamaChatMessage[];
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

export interface StreamOllamaResult {
  fullText: string;
  promptTokens: number | null;
  completionTokens: number | null;
}

export async function streamOllamaCloudChat(opts: StreamOllamaOptions): Promise<StreamOllamaResult> {
  const apiKey = getOllamaApiKey();
  if (!apiKey) {
    throw new Error(
      'OLLAMA_API_KEY is not configured. Add it in Settings > Secrets to use Ollama Cloud models.',
    );
  }

  const endpoint = `${getOllamaBaseUrl()}/chat/completions`;

  const doFetch = async (includeUsage: boolean): Promise<Response> => {
    try {
      const payload: Record<string, unknown> = {
        model: opts.model,
        messages: opts.messages,
        stream: true,
      };
      if (includeUsage) {
        payload.stream_options = { include_usage: true };
      }
      return await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: opts.signal,
      });
    } catch (fetchErr) {
      if (opts.signal?.aborted) throw fetchErr;
      const errObj = fetchErr as Error & { cause?: { code?: string; message?: string } };
      const msg = errObj instanceof Error ? errObj.message : String(fetchErr);
      const causeCode = errObj?.cause?.code ? String(errObj.cause.code) : '';
      const causeMsg = errObj?.cause?.message ? String(errObj.cause.message) : '';
      let hostLabel = '';
      try {
        hostLabel = new URL(endpoint).host;
      } catch {
        hostLabel = 'invalid URL';
      }
      const rawDetail = [hostLabel, msg, causeCode, causeMsg].filter(Boolean).join(' · ');
      const safe = rawDetail.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim();
      throw new Error(
        `Ollama request failed to connect (${safe.slice(0, 180)}). Check OLLAMA_API_KEY and OLLAMA_BASE_URL in Settings > Secrets.`,
      );
    }
  };

  let response = await doFetch(true);
  if (response.status === 400) {
    // Some Ollama-compatible proxies reject stream_options
    response = await doFetch(false);
  }

  if (!response.ok) {
    let errorMsg = '';
    try {
      const rawText = await response.text();
      try {
        const errJson = JSON.parse(rawText) as { error?: { message?: string } | string };
        const rawErr =
          typeof errJson.error === 'string' ? errJson.error : (errJson.error?.message ?? '');
        errorMsg = rawErr.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim();
      } catch {
        errorMsg = rawText.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim();
      }
    } catch {
      // ignore unreadable body
    }

    if (response.status === 401 || response.status === 403) {
      const detail = errorMsg ? ` (${response.status}: ${errorMsg.slice(0, 120)})` : ` (${response.status})`;
      throw new Error(
        `Ollama authentication failed${detail}. Verify your OLLAMA_API_KEY in Settings > Secrets and try again.`,
      );
    }
    if (response.status === 402) {
      throw new Error(
        'Ollama Cloud credit balance or plan limit reached. Check your Ollama account and try again.',
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Ollama API rate limit or quota reached. Please wait briefly or check your usage limits.',
      );
    }
    if (response.status === 404) {
      const detail = errorMsg ? ` (${errorMsg.slice(0, 180)})` : '';
      throw new Error(
        `The Ollama Cloud model "${opts.model}" is unavailable for this API key${detail}.`,
      );
    }
    if (response.status === 400 && errorMsg) {
      throw new Error(`Ollama rejected the request: ${errorMsg.slice(0, 220)}`);
    }
    throw new Error(`Ollama request failed with HTTP ${response.status}.`);
  }

  if (!response.body) {
    throw new Error('Ollama returned an empty response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let promptTokens: number | null = null;
  let completionTokens: number | null = null;

  while (true) {
    if (opts.signal?.aborted) break;
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;

      try {
        const chunk = JSON.parse(dataStr) as {
          error?: { message?: string } | string;
          choices?: Array<{ delta?: { content?: string | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        if (chunk.error) {
          const rawErr =
            typeof chunk.error === 'string' ? chunk.error : (chunk.error.message ?? '');
          const safeMsg = rawErr.replace(/[A-Za-z0-9._-]{32,}/g, '[redacted]').trim();
          if (safeMsg) {
            throw new Error(`Ollama rejected the request: ${safeMsg.slice(0, 220)}`);
          }
        }
        const deltaText = chunk.choices?.[0]?.delta?.content;
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          fullText += deltaText;
          opts.onDelta(deltaText);
        }
        if (chunk.usage) {
          if (typeof chunk.usage.prompt_tokens === 'number') {
            promptTokens = chunk.usage.prompt_tokens;
          }
          if (typeof chunk.usage.completion_tokens === 'number') {
            completionTokens = chunk.usage.completion_tokens;
          }
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message.startsWith('Ollama rejected the request:')) {
          throw parseErr;
        }
        // Ignore malformed SSE chunk
      }
    }
  }

  return { fullText, promptTokens, completionTokens };
}
