import type { ModelCatalogItem } from './gemini.ts';

export const COHERE_MODELS: Omit<ModelCatalogItem, 'status'>[] = [
  {
    id: 'command-a-03-2025',
    name: 'Command A',
    provider: 'cohere',
    capabilities: ['Chat', 'Streaming', 'Enterprise', 'RAG'],
    contextWindow: '256K tokens',
    thinkingSupported: false,
    description: 'Cohere flagship model built for enterprise reasoning, RAG, and tool workflows.',
    tier: 'external-key',
  },
  {
    id: 'command-r-plus-08-2024',
    name: 'Command R+',
    provider: 'cohere',
    capabilities: ['Chat', 'Streaming', 'RAG', 'Citations'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'High-accuracy Cohere model tuned for document-grounded answers and multilingual synthesis.',
    tier: 'external-key',
  },
  {
    id: 'command-r-08-2024',
    name: 'Command R',
    provider: 'cohere',
    capabilities: ['Chat', 'Streaming', 'RAG', 'Balanced'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Balanced Cohere model for scalable enterprise chat and retrieval tasks.',
    tier: 'external-key',
  },
  {
    id: 'command-r7b-12-2024',
    name: 'Command R7B',
    provider: 'cohere',
    capabilities: ['Chat', 'Streaming', 'Low Latency', 'Compact'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Fast compact Cohere model designed for low-latency drafting and summarization.',
    tier: 'external-key',
  },
];

export const COHERE_MODEL_IDS = new Set(COHERE_MODELS.map((m) => m.id));

function getCohereApiKey(): string | null {
  const key = process.env.COHERE_API_KEY?.trim();
  if (!key || key === 'MY_COHERE_API_KEY') return null;
  return key;
}

function getCohereBaseUrl(): string {
  const raw = process.env.COHERE_BASE_URL?.trim();
  const base = raw && /^https?:\/\//i.test(raw) ? raw : 'https://api.cohere.com';
  return base.replace(/\/+$/, '');
}

export function isCohereConfigured(): boolean {
  return getCohereApiKey() !== null;
}

export function isCohereModel(model?: string): boolean {
  return Boolean(model && COHERE_MODEL_IDS.has(model));
}

export interface CohereChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamCohereOptions {
  model: string;
  messages: CohereChatMessage[];
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}

export interface StreamCohereResult {
  fullText: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export async function streamCohereChat(opts: StreamCohereOptions): Promise<StreamCohereResult> {
  const apiKey = getCohereApiKey();
  if (!apiKey) {
    throw new Error(
      'COHERE_API_KEY is not configured. Add it in Settings > Secrets to use Cohere Command models.',
    );
  }

  const endpoint = `${getCohereBaseUrl()}/v2/chat`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages.filter((m) => m.content.trim().length > 0),
      stream: true,
    }),
    signal: opts.signal,
  });

  if (!response.ok) {
    let errorMsg = '';
    try {
      const errJson = (await response.json()) as { message?: string };
      errorMsg = (errJson.message ?? '').replace(/[A-Za-z0-9_-]{28,}/g, '[redacted]').trim();
    } catch {
      // ignore non-JSON body
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Cohere authentication failed. Verify your COHERE_API_KEY in Settings > Secrets and try again.',
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Cohere API rate limit or billing quota reached. Check your Cohere usage limits and try again.',
      );
    }
    if (response.status === 404) {
      throw new Error(`The Cohere model "${opts.model}" is unavailable for this API key.`);
    }
    if (response.status === 400 && errorMsg) {
      throw new Error(`Cohere rejected the request: ${errorMsg.slice(0, 220)}`);
    }
    throw new Error(`Cohere request failed with HTTP ${response.status}.`);
  }

  if (!response.body) {
    throw new Error('Cohere returned an empty response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;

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
        const event = JSON.parse(dataStr) as {
          type?: string;
          delta?: {
            message?: { content?: { text?: string } };
            usage?: {
              billed_units?: { input_tokens?: number; output_tokens?: number };
              tokens?: { input_tokens?: number; output_tokens?: number };
            };
          };
        };

        if (event.type === 'content-delta') {
          const text = event.delta?.message?.content?.text;
          if (typeof text === 'string' && text.length > 0) {
            fullText += text;
            opts.onDelta(text);
          }
        } else if (event.type === 'message-end' && event.delta?.usage) {
          const billed = event.delta.usage.billed_units;
          const toks = event.delta.usage.tokens;
          if (typeof toks?.input_tokens === 'number') inputTokens = toks.input_tokens;
          else if (typeof billed?.input_tokens === 'number') inputTokens = billed.input_tokens;
          if (typeof toks?.output_tokens === 'number') outputTokens = toks.output_tokens;
          else if (typeof billed?.output_tokens === 'number') outputTokens = billed.output_tokens;
        }
      } catch {
        // Ignore malformed SSE chunk
      }
    }
  }

  return { fullText, inputTokens, outputTokens };
}
