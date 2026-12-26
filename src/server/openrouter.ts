import type { ModelCatalogItem } from './gemini.ts';

export const OPENROUTER_MODELS: Omit<ModelCatalogItem, 'status'>[] = [
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B (OpenRouter)',
    provider: 'openrouter',
    capabilities: ['Chat', 'Streaming', 'Open Weights', 'Coding'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Meta Llama 3.3 70B routed securely via OpenRouter.',
    tier: 'external-key',
  },
  {
    id: 'qwen/qwen-2.5-coder-32b-instruct',
    name: 'Qwen 2.5 Coder 32B (OpenRouter)',
    provider: 'openrouter',
    capabilities: ['Chat', 'Streaming', 'Code', 'Refactoring'],
    contextWindow: '32K tokens',
    thinkingSupported: false,
    description: 'Specialized coding and refactoring model via OpenRouter.',
    tier: 'external-key',
  },
  {
    id: 'google/gemma-3-27b-it',
    name: 'Gemma 3 27B (OpenRouter)',
    provider: 'openrouter',
    capabilities: ['Chat', 'Streaming', 'Open Weights', 'Fast'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Efficient Gemma 3 instruction-tuned model routed via OpenRouter.',
    tier: 'external-key',
  },
];

export const OPENROUTER_MODEL_IDS = new Set(OPENROUTER_MODELS.map((m) => m.id));

function getOpenRouterApiKey(): string | null {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key || key === 'MY_OPENROUTER_API_KEY') return null;
  return key;
}

function getOpenRouterBaseUrl(): string {
  const raw = process.env.OPENROUTER_BASE_URL?.trim();
  const base = raw && /^https?:\/\//i.test(raw) ? raw : 'https://openrouter.ai/api/v1';
  return base.replace(/\/+$/, '');
}

export function isOpenRouterConfigured(): boolean {
  return getOpenRouterApiKey() !== null;
}

export function isOpenRouterModel(model?: string): boolean {
  return Boolean(model && OPENROUTER_MODEL_IDS.has(model));
}

export interface OpenRouterChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamOpenRouterOptions {
  model: string;
  messages: OpenRouterChatMessage[];
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

export interface StreamOpenRouterResult {
  fullText: string;
  promptTokens: number | null;
  completionTokens: number | null;
}

export async function streamOpenRouterChat(
  opts: StreamOpenRouterOptions,
): Promise<StreamOpenRouterResult> {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) {
    throw new Error(
      'OPENROUTER_API_KEY is not configured. Add it in Settings > Secrets to use OpenRouter models.',
    );
  }

  const endpoint = `${getOpenRouterBaseUrl()}/chat/completions`;
  const appUrl = process.env.APP_URL?.trim() || 'http://localhost:3000';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': appUrl,
      'X-Title': 'ByteAI',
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
      errorMsg = (errJson.error?.message ?? '').replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]').trim();
    } catch {
      // ignore non-JSON body
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'OpenRouter authentication failed. Verify your OPENROUTER_API_KEY in Settings > Secrets and try again.',
      );
    }
    if (response.status === 402) {
      throw new Error(
        'OpenRouter credit balance is too low. Add credits in your OpenRouter account and try again.',
      );
    }
    if (response.status === 429) {
      throw new Error(
        'OpenRouter API rate limit or quota reached. Please wait briefly or check your usage limits.',
      );
    }
    if (response.status === 404) {
      const detail = errorMsg ? ` (${errorMsg.slice(0, 180)})` : '';
      throw new Error(
        `The OpenRouter model "${opts.model}" is unavailable for this API key${detail}.`,
      );
    }
    if (response.status === 400 && errorMsg) {
      throw new Error(`OpenRouter rejected the request: ${errorMsg.slice(0, 220)}`);
    }
    throw new Error(`OpenRouter request failed with HTTP ${response.status}.`);
  }

  if (!response.body) {
    throw new Error('OpenRouter returned an empty response stream.');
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
        };
        if (chunk.error?.message) {
          const safeMsg = chunk.error.message.replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]').trim();
          throw new Error(`OpenRouter rejected the request: ${safeMsg.slice(0, 220)}`);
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
        if (parseErr instanceof Error && parseErr.message.startsWith('OpenRouter rejected the request:')) {
          throw parseErr;
        }
        // Ignore malformed SSE chunk
      }
    }
  }

  return { fullText, promptTokens, completionTokens };
}
