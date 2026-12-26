import { GoogleGenAI } from '@google/genai';
import type { MessageSource } from '../db/schema.ts';
import { COHERE_MODELS, COHERE_MODEL_IDS, isCohereConfigured } from './cohere.ts';
import { OPENROUTER_MODELS, OPENROUTER_MODEL_IDS, isOpenRouterConfigured } from './openrouter.ts';
import { GROQ_MODELS, GROQ_MODEL_IDS, isGroqConfigured } from './groq.ts';
import {
  OLLAMA_CLOUD_MODELS,
  OLLAMA_CLOUD_MODEL_IDS,
  isOllamaConfigured,
} from './ollama.ts';

export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface ModelCatalogItem {
  id: string;
  name: string;
  provider: 'gemini' | 'ollama' | 'ollama-cloud' | 'cohere' | 'openrouter' | 'groq' | 'compatible';
  status: 'active' | 'configurable';
  capabilities: string[];
  contextWindow: string;
  thinkingSupported: boolean;
  description: string;
  tier: 'included' | 'self-hosted' | 'external-key';
}

export const MODEL_CATALOG: ModelCatalogItem[] = [
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    provider: 'gemini',
    status: 'active',
    capabilities: ['Chat', 'Streaming', 'Reasoning', 'Vision', 'Search Grounding'],
    contextWindow: '1M tokens',
    thinkingSupported: true,
    description: 'Primary balanced model for deep reasoning, code, vision, and grounded research.',
    tier: 'included',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite',
    provider: 'gemini',
    status: 'active',
    capabilities: ['Chat', 'Streaming', 'Fast Summaries', 'Low Latency'],
    contextWindow: '1M tokens',
    thinkingSupported: true,
    description: 'Ultra-fast lightweight model ideal for quick answers, formatting, and summaries.',
    tier: 'included',
  },
  {
    id: 'gemini-embedding-2',
    name: 'Gemini Embedding 2',
    provider: 'gemini',
    status: 'active',
    capabilities: ['Embeddings', 'Semantic Search', 'RAG'],
    contextWindow: '8K tokens',
    thinkingSupported: false,
    description: 'Powers document chunk indexing and hybrid vector search in PostgreSQL.',
    tier: 'included',
  },
  {
    id: 'gemini-3.5-transcribe',
    name: 'Gemini 3.5 Transcribe',
    provider: 'gemini',
    status: 'active',
    capabilities: ['Speech-to-Text', 'Multilingual', 'Tamil & English'],
    contextWindow: 'Audio',
    thinkingSupported: false,
    description: 'Dedicated pre-recorded audio and meeting transcription model.',
    tier: 'included',
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    name: 'Gemini 3.8 Flash Lite TTS',
    provider: 'gemini',
    status: 'active',
    capabilities: ['Text-to-Speech', '24kHz WAV', 'Low Latency'],
    contextWindow: 'Text',
    thinkingSupported: false,
    description: 'Natural single-speaker voice synthesis for spoken assistant replies.',
    tier: 'included',
  },
  {
    id: 'llama3.3:70b',
    name: 'Llama 3.3 70B (Ollama)',
    provider: 'ollama',
    status: 'configurable',
    capabilities: ['Self-Hosted', 'Chat', 'Code'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Configure your local Ollama endpoint for private on-premise inference.',
    tier: 'self-hosted',
  },
  {
    id: 'qwen2.5-coder:32b',
    name: 'Qwen 2.5 Coder 32B (Ollama)',
    provider: 'ollama',
    status: 'configurable',
    capabilities: ['Self-Hosted', 'Code', 'Refactoring'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Specialized local coding model for air-gapped developer workflows.',
    tier: 'self-hosted',
  },
  {
    id: 'deepseek-r1:14b',
    name: 'DeepSeek R1 14B (Ollama)',
    provider: 'ollama',
    status: 'configurable',
    capabilities: ['Self-Hosted', 'Reasoning'],
    contextWindow: '64K tokens',
    thinkingSupported: true,
    description: 'Local chain-of-thought reasoning model running on your own GPU/CPU.',
    tier: 'self-hosted',
  },
  {
    id: 'gemma3:12b',
    name: 'Gemma 3 12B (Ollama)',
    provider: 'ollama',
    status: 'configurable',
    capabilities: ['Self-Hosted', 'Chat', 'Compact'],
    contextWindow: '128K tokens',
    thinkingSupported: false,
    description: 'Efficient open-weights model suitable for local workstations.',
    tier: 'self-hosted',
  },
  {
    id: 'mistral:7b',
    name: 'Mistral 7B (Ollama)',
    provider: 'ollama',
    status: 'configurable',
    capabilities: ['Self-Hosted', 'Fast Inference'],
    contextWindow: '32K tokens',
    thinkingSupported: false,
    description: 'Lightweight local endpoint for quick drafts and summarization.',
    tier: 'self-hosted',
  },
];

export const ACTIVE_TEXT_MODELS = new Set(['gemini-helium', 'gemini-3.5-flash-lite']);

export function getModelCatalog(): ModelCatalogItem[] {
  const cohereReady = isCohereConfigured();
  const openrouterReady = isOpenRouterConfigured();
  const groqReady = isGroqConfigured();
  const ollamaReady = isOllamaConfigured();

  const cohereEntries: ModelCatalogItem[] = COHERE_MODELS.map((m) => ({
    ...m,
    status: cohereReady ? 'active' : 'configurable',
  }));
  const openrouterEntries: ModelCatalogItem[] = OPENROUTER_MODELS.map((m) => ({
    ...m,
    status: openrouterReady ? 'active' : 'configurable',
  }));
  const groqEntries: ModelCatalogItem[] = GROQ_MODELS.map((m) => ({
    ...m,
    status: groqReady ? 'active' : 'configurable',
  }));
  const ollamaCloudEntries: ModelCatalogItem[] = OLLAMA_CLOUD_MODELS.map((m) => ({
    ...m,
    status: ollamaReady ? 'active' : 'configurable',
  }));

  const geminiEntries = MODEL_CATALOG.filter((m) => m.provider === 'gemini');
  const selfHostedEntries = MODEL_CATALOG.filter((m) => m.provider !== 'gemini');
  return [
    ...geminiEntries,
    ...cohereEntries,
    ...openrouterEntries,
    ...groqEntries,
    ...ollamaCloudEntries,
    ...selfHostedEntries,
  ];
}

export function normalizeTextModel(model?: string): string {
  if (
    model &&
    (ACTIVE_TEXT_MODELS.has(model) ||
      COHERE_MODEL_IDS.has(model) ||
      OPENROUTER_MODEL_IDS.has(model) ||
      GROQ_MODEL_IDS.has(model) ||
      OLLAMA_CLOUD_MODEL_IDS.has(model))
  ) {
    return model;
  }
  return 'gemini-helium';
}

export function normalizeThinkingLevel(
  level: string | undefined,
  model: string,
): 'high' | 'medium' | 'low' | 'minimal' {
  if (level === 'minimal' && model === 'gemini-3.5-flash-lite') return 'minimal';
  if (level === 'minimal' && model === 'gemini-helium') return 'minimal';
  if (level === 'low' || level === 'medium' || level === 'high') return level;
  return model === 'gemini-3.5-flash-lite' ? 'minimal' : 'high';
}

export function extractSourcesFromSteps(steps: unknown[] | undefined): MessageSource[] {
  const seen = new Set<string>();
  const sources: MessageSource[] = [];
  if (!Array.isArray(steps)) return sources;

  for (const rawStep of steps) {
    const step = rawStep as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };
    if (step?.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block?.type !== 'text') continue;
      for (const ann of block.annotations ?? []) {
        if (ann?.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          sources.push({ url: ann.url, title: ann.title });
        }
      }
    }
  }
  return sources;
}

export function extractThoughtSummaryFromSteps(steps: unknown[] | undefined): string {
  if (!Array.isArray(steps)) return '';
  const parts: string[] = [];
  for (const rawStep of steps) {
    const step = rawStep as {
      type?: string;
      summary?: Array<{ type?: string; text?: string }>;
    };
    if (step?.type === 'thought' && Array.isArray(step.summary)) {
      const txt = step.summary
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text as string)
        .join('');
      if (txt.trim()) parts.push(txt.trim());
    }
  }
  return parts.join('\n\n');
}

export function chunkText(text: string, maxChunkSize = 950, overlap = 140): { pageRef: string; content: string }[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const chunks: { pageRef: string; content: string }[] = [];
  let start = 0;
  let index = 0;

  while (start < cleaned.length) {
    let end = Math.min(cleaned.length, start + maxChunkSize);
    if (end < cleaned.length) {
      const lastBreak = Math.max(
        cleaned.lastIndexOf('\n\n', end),
        cleaned.lastIndexOf('. ', end),
        cleaned.lastIndexOf('\n', end),
      );
      if (lastBreak > start + Math.floor(maxChunkSize * 0.45)) {
        end = lastBreak + 1;
      }
    }
    const piece = cleaned.slice(start, end).trim();
    if (piece.length > 0) {
      const pageNum = Math.floor(index / 2) + 1;
      chunks.push({ pageRef: `p. ${pageNum}`, content: piece });
      index += 1;
    }
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }

  return chunks;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const results: number[][] = [];
  const batchSize = 8;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: batch,
    });
    const embeddings = response.embeddings ?? [];
    for (let j = 0; j < batch.length; j += 1) {
      const values = embeddings[j]?.values;
      results.push(Array.isArray(values) ? values.map(Number) : []);
    }
  }
  return results;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function keywordScore(query: string, content: string): number {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
  if (terms.length === 0) return 0;
  const lower = content.toLowerCase();
  let matches = 0;
  for (const t of terms) {
    if (lower.includes(t)) matches += 1;
  }
  return matches / terms.length;
}
