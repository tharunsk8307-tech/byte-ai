import type { ModelCatalogItem } from './gemini.ts';

export const GROQ_MODELS: Omit<ModelCatalogItem, 'status'>[] = [
  {
    id: 'openai/gpt-oss-20b',
    name: 'GPT-OSS 20B (Groq)',
    provider: 'groq',
    capabilities: ['Chat', 'Streaming', 'Ultra-Fast LPU', 'Reasoning'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Compact open-weight GPT-OSS 20B model served at ultra-high speed on Groq LPUs.',
    tier: 'external-key',
  },
];

export const GROQ_MODEL_IDS = new Set(GROQ_MODELS.map((m) => m.id));

function getGroqApiKey(): string | null {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key || key === 'MY_GROQ_API_KEY') return null;
  return key;
}

function getGroqBaseUrl(): string {
  const raw = process.env.GROQ_BASE_URL?.trim();
  const base = raw && /^https?:\/\//i.test(raw) ? raw : 'https://api.groq.com/openai/v1';
  return base.replace(/\/+$/, '');
}

export function isGroqConfigured(): boolean {
  return getGroqApiKey() !== null;
}

export function isGroqModel(model?: string): boolean {
  return Boolean(model && GROQ_MODEL_IDS.has(model));
}

export interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamGroqOptions {
  model: string;
  messages: GroqChatMessage[];
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

export interface StreamGroqResult {
  fullText: string;
  promptTokens: number | null;
  completionTokens: number | null;
}

export async function streamGroqChat(opts: StreamGroqOptions): Promise<StreamGroqResult> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error(
      'GROQ_API_KEY is not configured. Add it in Settings > Secrets to use Groq models.',
    );
  }

  const endpoint = `${getGroqBaseUrl()}/chat/completions`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal: opts.signal,
  });

  if (!response.ok) {
    let errorMsg = '';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      errorMsg = (errJson.error?.message ?? '').replace(/gsk_[A-Za-z0-9_-]+/g, '[redacted]').trim();
    } catch {
      // ignore non-JSON body
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Groq authentication failed. Verify your GROQ_API_KEY in Settings > Secrets and try again.',
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Groq API rate limit or quota reached. Please wait briefly or check your usage limits.',
      );
    }
    if (response.status === 404) {
      const detail = errorMsg ? ` (${errorMsg.slice(0, 180)})` : '';
      throw new Error(`The Groq model "${opts.model}" is unavailable for this API key${detail}.`);
    }
    if (response.status === 400 && errorMsg) {
      throw new Error(`Groq rejected the request: ${errorMsg.slice(0, 220)}`);
    }
    throw new Error(`Groq request failed with HTTP ${response.status}.`);
  }

  if (!response.body) {
    throw new Error('Groq returned an empty response stream.');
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
          error?: { message?: string };
          choices?: Array<{ delta?: { content?: string | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          x_groq?: { usage?: { prompt_tokens?: number; completion_tokens?: number } };
        };
        if (chunk.error?.message) {
          const safeMsg = chunk.error.message.replace(/gsk_[A-Za-z0-9_-]+/g, '[redacted]').trim();
          throw new Error(`Groq rejected the request: ${safeMsg.slice(0, 220)}`);
        }
        const deltaText = chunk.choices?.[0]?.delta?.content;
        if (typeof deltaText === 'string' && deltaText.length > 0) {
          fullText += deltaText;
          opts.onDelta(deltaText);
        }
        const usage = chunk.usage ?? chunk.x_groq?.usage;
        if (usage) {
          if (typeof usage.prompt_tokens === 'number') {
            promptTokens = usage.prompt_tokens;
          }
          if (typeof usage.completion_tokens === 'number') {
            completionTokens = usage.completion_tokens;
          }
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message.startsWith('Groq rejected the request:')) {
          throw parseErr;
        }
        // Ignore malformed SSE chunk
      }
    }
  }

  return { fullText, promptTokens, completionTokens };
}
