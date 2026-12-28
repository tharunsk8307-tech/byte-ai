import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Square,
  Globe,
  Paperclip,
  Brain,
  Copy,
  Check,
  RotateCcw,
  GitBranch,
  Share2,
  Download,
  ThumbsUp,
  ThumbsDown,
  Pencil,
  Archive,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Pin,
  ArrowLeft,
  Sparkles,
  Settings,
  Plus,
  Menu,
  Mic,
  Volume2,
  Loader2,
  Image as ImageIcon,
  Camera,
  X,
  Columns2,
  Tag,
  Search,
} from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { TAG_COLORS, getTagColor, useConversationTags } from '../lib/conversationTags.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { SkeletonMessageLines } from '../components/Skeleton.tsx';
import type { ChatMessage, Conversation, DocumentItem, MessageSource, ModelItem, ProjectItem } from '../types/app.ts';

interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  data: string;
  previewUrl: string;
}

const MAX_CHAT_IMAGES = 4;
const ALLOWED_CHAT_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

async function compressImageFile(file: File): Promise<ChatImageAttachment> {
  const safeName = (file.name || 'image.jpg').slice(0, 120);
  const rawType = file.type;

  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.readAsDataURL(blob);
    });

  // Keep small animated GIFs or already-compact PNG/WebP as-is
  if (rawType === 'image/gif' && file.size <= 400_000) {
    const dataUrl = await readAsDataUrl(file);
    const data = dataUrl.split(',')[1] || '';
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: safeName,
      mimeType: 'image/gif',
      data,
      previewUrl: dataUrl,
    };
  }

  const originalDataUrl = await readAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    el.src = originalDataUrl;
  });

  const maxDim = 1024;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  // Keep small lossless PNG/WebP untouched if dimensions already fit
  if (
    ALLOWED_CHAT_IMAGE_TYPES.has(rawType) &&
    rawType !== 'image/gif' &&
    file.size <= 300_000 &&
    img.width <= maxDim &&
    img.height <= maxDim
  ) {
    const data = originalDataUrl.split(',')[1] || '';
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: safeName,
      mimeType: rawType as ChatImageAttachment['mimeType'],
      data,
      previewUrl: originalDataUrl,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing unavailable in this browser.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
  const base64 = compressedUrl.split(',')[1] || '';
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: safeName.replace(/\.[^.]+$/, '') + '.jpg',
    mimeType: 'image/jpeg',
    data: base64,
    previewUrl: compressedUrl,
  };
}

interface ChatViewProps {
  activeConversation: Conversation | null;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onConversationCreated: (conv: Conversation) => void;
  onRefreshConversations: () => void;
  onNewChat: () => void;
  onTogglePin?: (conv: Conversation) => void;
  documents: DocumentItem[];
  projects: ProjectItem[];
}

const STARTER_PROMPTS = [
  'Explain Artificial Intelligence',
  'Help me write Python code',
  'Explain Machine Learning with examples',
  'Create a Full Stack project roadmap',
];

export function ChatView({
  activeConversation,
  messages,
  setMessages,
  onConversationCreated,
  onRefreshConversations,
  onNewChat,
  onTogglePin,
  documents,
  projects,
}: ChatViewProps) {
  const {
    selectedModel,
    setSelectedModel,
    thinkingLevel,
    setThinkingLevel,
    useWebSearch,
    setUseWebSearch,
    useMemory,
    setUseMemory,
    attachedDocIds,
    setAttachedDocIds,
    activeProjectId,
    setActiveProjectId,
    setActiveConversationId,
    setActiveSection,
    setMobileMenuOpen,
    pendingChatDraft,
    setPendingChatDraft,
    setCommandPaletteOpen,
    compareModeRequested,
    setCompareModeRequested,
    userProfile,
  } = useAppStore();

  const {
    tags: allTags,
    createTag,
    toggleConversationTag,
    getConversationTags,
  } = useConversationTags(userProfile?.id ?? userProfile?.email);

  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareModel, setCompareModel] = useState('gemini-helium');
  const [compareState, setCompareState] = useState<{
    active: boolean;
    prompt: string;
    modelA: string;
    modelB: string;
    textA: string;
    textB: string;
    streamingA: boolean;
    streamingB: boolean;
    errorA: string | null;
    errorB: string | null;
    elapsedA: number | null;
    elapsedB: number | null;
  } | null>(null);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('violet');
  const [copiedCompareSide, setCopiedCompareSide] = useState<'A' | 'B' | null>(null);

  useEffect(() => {
    if (pendingChatDraft) {
      setInput(pendingChatDraft);
      setPendingChatDraft(null);
    }
  }, [pendingChatDraft, setPendingChatDraft]);

  useEffect(() => {
    if (compareModeRequested) {
      setCompareMode(true);
      setCompareModel((prev) =>
        prev === selectedModel
          ? selectedModel === 'gemini-helium'
            ? 'gemini-3.5-flash-lite'
            : 'gemini-helium'
          : prev,
      );
      setCompareModeRequested(false);
    }
  }, [compareModeRequested, selectedModel, setCompareModeRequested]);

  useEffect(() => {
    if (compareMode && compareModel === selectedModel) {
      setCompareModel(selectedModel === 'gemini-helium' ? 'gemini-3.5-flash-lite' : 'gemini-helium');
    }
  }, [compareMode, compareModel, selectedModel]);
  const [streamText, setStreamText] = useState('');
  const [streamThought, setStreamThought] = useState('');
  const [streamSources, setStreamSources] = useState<MessageSource[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [expandedThoughts, setExpandedThoughts] = useState<Record<number, boolean>>({});
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [catalogModels, setCatalogModels] = useState<ModelItem[]>([]);
  const [cohereConfigured, setCohereConfigured] = useState(false);
  const [openrouterConfigured, setOpenrouterConfigured] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState(false);
  const [ollamaConfigured, setOllamaConfigured] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [ttsLoadingMsgId, setTtsLoadingMsgId] = useState<number | null>(null);
  const [attachedImages, setAttachedImages] = useState<ChatImageAttachment[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);
  const tagPickerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<number, string>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!showTagPicker) return;
    const onDown = (e: MouseEvent) => {
      if (tagPickerRef.current && !tagPickerRef.current.contains(e.target as Node)) {
        setShowTagPicker(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showTagPicker]);

  useEffect(() => {
    authFetch('/api/v1/models')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setCatalogModels(data.models ?? []);
          setCohereConfigured(Boolean(data.cohereConfigured));
          setOpenrouterConfigured(Boolean(data.openrouterConfigured));
          setGroqConfigured(Boolean(data.groqConfigured));
          setOllamaConfigured(Boolean(data.ollamaConfigured));
        }
      })
      .catch(() => {});
  }, []);

  const selectedModelItem = catalogModels.find((m) => m.id === selectedModel);
  const isCohereSelected = selectedModelItem
    ? selectedModelItem.provider === 'cohere'
    : selectedModel.startsWith('command-');
  const isGroqSelected = selectedModelItem
    ? selectedModelItem.provider === 'groq'
    : selectedModel === 'openai/gpt-oss-20b';
  const isOllamaCloudSelected = selectedModelItem
    ? selectedModelItem.provider === 'ollama-cloud'
    : selectedModel === 'gemma4:31b' ||
      selectedModel === 'kimi-k2.6' ||
      selectedModel === 'glm-5.3' ||
      selectedModel === 'nemotron-3-super';
  const isOpenRouterSelected = selectedModelItem
    ? selectedModelItem.provider === 'openrouter'
    : !isGroqSelected && selectedModel.includes('/');
  const isGeminiSelected =
    !isCohereSelected && !isOpenRouterSelected && !isGroqSelected && !isOllamaCloudSelected;
  const showThinkingControl = selectedModelItem ? selectedModelItem.thinkingSupported : isGeminiSelected;

  const activeProviderLabel = isGeminiSelected
    ? 'Google Gemini'
    : isCohereSelected
      ? 'Cohere'
      : isGroqSelected
        ? 'Groq'
        : isOllamaCloudSelected
          ? 'Ollama Cloud'
          : 'OpenRouter';

  useEffect(() => {
    if (streaming) {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        scrollEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
      return;
    }
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamText, streaming]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = '';
        ttsAudioRef.current = null;
      }
    };
  }, []);

  const addImageFiles = async (files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) return;

    const remaining = MAX_CHAT_IMAGES - attachedImages.length;
    if (remaining <= 0) {
      setError(`You can attach up to ${MAX_CHAT_IMAGES} images per message.`);
      return;
    }

    setError(null);
    const toProcess = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      setError(`Only the first ${remaining} image(s) were added (max ${MAX_CHAT_IMAGES} per message).`);
    }

    try {
      const processed = await Promise.all(toProcess.map((f) => compressImageFile(f)));
      setAttachedImages((prev) => [...prev, ...processed].slice(0, MAX_CHAT_IMAGES));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

  const removeAttachedImage = (id: string) => {
    setAttachedImages((prev) => prev.filter((img) => img.id !== id));
  };

  const sendMessage = async (
    overridePrompt?: string,
    opts?: { regenerateFromMessageId?: number; editMessageId?: number },
  ) => {
    const promptText = (overridePrompt ?? input).trim();
    const imagesToSend = !overridePrompt && !opts?.regenerateFromMessageId && !opts?.editMessageId
      ? attachedImages
      : [];
    if ((!promptText && imagesToSend.length === 0) || streaming) return;

    const displayPrompt =
      promptText || (imagesToSend.length === 1 ? 'Analyze this image.' : `Analyze ${imagesToSend.length} images.`);

    setError(null);
    setFallbackNotice(null);
    if (!overridePrompt) {
      setInput('');
      setAttachedImages([]);
    }
    setStreaming(true);
    setStreamText('');
    setStreamThought('');
    setStreamSources([]);

    let convId = activeConversation?.id ?? null;

    try {
      if (!convId) {
        const createRes = await authFetch('/api/v1/conversations', {
          method: 'POST',
          body: JSON.stringify({
            title: 'New Conversation',
            model: selectedModel,
            thinkingLevel,
            projectId: activeProjectId,
          }),
        });
        const created = await createRes.json();
        if (!createRes.ok) throw new Error(created.error || 'Could not create conversation.');
        convId = created.conversation.id;
        onConversationCreated(created.conversation);
        setActiveConversationId(convId);
      }

      const tempSources: MessageSource[] = imagesToSend.map((img, idx) => ({
        url: `#img-${idx + 1}`,
        title: img.name,
        snippet: img.previewUrl,
      }));

      if (!opts?.regenerateFromMessageId && !opts?.editMessageId) {
        const tempUserMsg: ChatMessage = {
          id: -Date.now(),
          conversationId: convId!,
          role: 'user',
          content: displayPrompt,
          sources: tempSources,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, tempUserMsg]);
      } else if (opts.editMessageId) {
        setMessages((prev) => {
          const kept = prev.filter((m) => m.id < opts.editMessageId!);
          return [
            ...kept,
            {
              id: -Date.now(),
              conversationId: convId!,
              role: 'user',
              content: displayPrompt,
              createdAt: new Date().toISOString(),
            },
          ];
        });
      } else if (opts.regenerateFromMessageId) {
        setMessages((prev) => prev.filter((m) => m.id < opts.regenerateFromMessageId!));
      }

      const token = await getAuthToken();
      const controller = new AbortController();
      abortRef.current = controller;

      const useCompareForTurn =
        compareMode &&
        !opts?.regenerateFromMessageId &&
        !opts?.editMessageId &&
        compareModel !== selectedModel;
      const startTime = performance.now();

      if (useCompareForTurn) {
        compareAbortRef.current?.abort();
        const cmpController = new AbortController();
        compareAbortRef.current = cmpController;
        setCompareState({
          active: true,
          prompt: displayPrompt,
          modelA: selectedModel,
          modelB: compareModel,
          textA: '',
          textB: '',
          streamingA: true,
          streamingB: true,
          errorA: null,
          errorB: null,
          elapsedA: null,
          elapsedB: null,
        });

        void (async () => {
          const tB = performance.now();
          try {
            const bRes = await fetch('/api/v1/chat/stream', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                conversationId: convId,
                prompt: promptText,
                model: compareModel,
                thinkingLevel,
                useWebSearch: false,
                useMemory,
                documentIds: attachedDocIds,
                images: imagesToSend.map((img) => ({
                  name: img.name,
                  mimeType: img.mimeType,
                  data: img.data,
                })),
                ephemeral: true,
              }),
              signal: cmpController.signal,
            });
            if (!bRes.ok || !bRes.body) {
              const errBody = await bRes.json().catch(() => ({ error: 'Comparison stream failed.' }));
              throw new Error(errBody.error || 'Could not reach Model B.');
            }
            const bReader = bRes.body.getReader();
            const bDecoder = new TextDecoder();
            let bBuf = '';
            let bEv = 'message';
            while (true) {
              const { done, value } = await bReader.read();
              if (done) break;
              bBuf += bDecoder.decode(value, { stream: true });
              const bLines = bBuf.split('\n');
              bBuf = bLines.pop() ?? '';
              for (const rawB of bLines) {
                const ln = rawB.replace(/\r$/, '');
                if (!ln) {
                  bEv = 'message';
                  continue;
                }
                if (ln.startsWith(':')) continue;
                if (ln.startsWith('event: ')) {
                  bEv = ln.slice(7).trim();
                } else if (ln.startsWith('data: ')) {
                  const raw = ln.slice(6).trim();
                  if (!raw) continue;
                  try {
                    const p = JSON.parse(raw);
                    if (bEv === 'delta' && p.text) {
                      setCompareState((prev) =>
                        prev ? { ...prev, textB: prev.textB + p.text } : prev,
                      );
                    } else if (bEv === 'done') {
                      setCompareState((prev) =>
                        prev
                          ? {
                              ...prev,
                              streamingB: false,
                              elapsedB: (performance.now() - tB) / 1000,
                            }
                          : prev,
                      );
                    } else if (bEv === 'error') {
                      setCompareState((prev) =>
                        prev
                          ? {
                              ...prev,
                              streamingB: false,
                              errorB: p.error || 'Model B failed.',
                              elapsedB: (performance.now() - tB) / 1000,
                            }
                          : prev,
                      );
                    }
                  } catch {
                    // ignore malformed chunk
                  }
                }
              }
            }
            setCompareState((prev) =>
              prev && prev.streamingB
                ? { ...prev, streamingB: false, elapsedB: (performance.now() - tB) / 1000 }
                : prev,
            );
          } catch (bErr) {
            if ((bErr as Error).name !== 'AbortError') {
              setCompareState((prev) =>
                prev
                  ? {
                      ...prev,
                      streamingB: false,
                      errorB: bErr instanceof Error ? bErr.message : 'Model B failed.',
                      elapsedB: (performance.now() - tB) / 1000,
                    }
                  : prev,
              );
            } else {
              setCompareState((prev) => (prev ? { ...prev, streamingB: false } : prev));
            }
          } finally {
            compareAbortRef.current = null;
          }
        })();
      }

      const response = await fetch('/api/v1/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversationId: convId,
          prompt: promptText,
          model: selectedModel,
          thinkingLevel,
          useWebSearch: isGeminiSelected ? useWebSearch : false,
          useMemory,
          documentIds: attachedDocIds,
          images: imagesToSend.map((img) => ({
            name: img.name,
            mimeType: img.mimeType,
            data: img.data,
          })),
          regenerateFromMessageId: opts?.regenerateFromMessageId,
          editMessageId: opts?.editMessageId,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => ({ error: 'Stream request failed.' }));
        throw new Error(errBody.error || 'Could not reach AI service.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.replace(/\r$/, '');
          if (!line) {
            currentEvent = 'message';
            continue;
          }
          if (line.startsWith(':')) continue;
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            const raw = line.slice(6).trim();
            if (!raw) continue;
            try {
              const payload = JSON.parse(raw);
              if (currentEvent === 'meta') {
                if (payload.ragSources?.length) setStreamSources(payload.ragSources);
                if (payload.userMessageId) {
                  setMessages((prev) =>
                    prev.map((m) => (m.id < 0 && m.role === 'user' ? { ...m, id: payload.userMessageId } : m)),
                  );
                }
              } else if (currentEvent === 'delta' && payload.text) {
                setStreamText((t) => t + payload.text);
                if (useCompareForTurn) {
                  setCompareState((prev) =>
                    prev ? { ...prev, textA: prev.textA + payload.text } : prev,
                  );
                }
              } else if (currentEvent === 'thought' && payload.text) {
                setStreamThought((t) => t + payload.text);
              } else if (currentEvent === 'fallback' && payload.reason) {
                setFallbackNotice(payload.reason);
                if (payload.toModel) setSelectedModel(payload.toModel);
              } else if (currentEvent === 'done' && payload.message) {
                setMessages((prev) => [...prev, payload.message as ChatMessage]);
                setStreamText('');
                setStreamThought('');
                setStreamSources([]);
                if (useCompareForTurn) {
                  setCompareState((prev) =>
                    prev
                      ? {
                          ...prev,
                          textA: (payload.message as ChatMessage).content,
                          modelA: (payload.message as ChatMessage).model || prev.modelA,
                          streamingA: false,
                          elapsedA: (performance.now() - startTime) / 1000,
                        }
                      : prev,
                  );
                }
                onRefreshConversations();
              } else if (currentEvent === 'error') {
                setError(payload.error || 'Generation failed.');
                setStreamText('');
                setStreamThought('');
                if (useCompareForTurn) {
                  setCompareState((prev) =>
                    prev
                      ? {
                          ...prev,
                          streamingA: false,
                          errorA: payload.error || 'Model A failed.',
                          elapsedA: (performance.now() - startTime) / 1000,
                        }
                      : prev,
                  );
                }
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Something went wrong while generating.';
        setError(msg);
        setCompareState((prev) =>
          prev && prev.streamingA ? { ...prev, streamingA: false, errorA: msg } : prev,
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    compareAbortRef.current?.abort();
    setStreaming(false);
    setCompareState((prev) =>
      prev ? { ...prev, streamingA: false, streamingB: false } : prev,
    );
  };

  const handleCopy = async (id: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const stripMarkdownForSpeech = (md: string): string => {
    return md
      .replace(/```[\s\S]*?```/g, ' code block omitted ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, '')
      .replace(/[*_~>#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1900);
  };

  const stopSpeechPlayback = () => {
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current.onended = null;
      ttsAudioRef.current.onerror = null;
      ttsAudioRef.current = null;
    }
    setSpeakingMsgId(null);
  };

  const uploadVoiceBlob = async (blob: Blob) => {
    if (blob.size < 256) {
      setError('No speech captured. Please hold or speak a bit longer and try again.');
      return;
    }
    setTranscribing(true);
    setError(null);
    try {
      const baseMime = (blob.type || 'audio/webm').split(';')[0].trim();
      const ext = baseMime.includes('mp4')
        ? 'mp4'
        : baseMime.includes('ogg')
          ? 'ogg'
          : baseMime.includes('wav')
            ? 'wav'
            : 'webm';
      const token = await getAuthToken();
      const formData = new FormData();
      formData.append('audio', blob, `voice-input.${ext}`);
      formData.append('language', 'auto');

      const res = await fetch('/api/v1/voice/transcribe', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not transcribe audio.');
      }
      const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
      if (!transcript) {
        setError('Could not hear any words clearly. Please try again.');
        return;
      }
      setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const toggleVoiceRecording = async () => {
    if (transcribing || streaming) return;

    if (recording) {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stop();
      }
      setRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported on this device or browser.');
      return;
    }

    setError(null);
    stopSpeechPlayback();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      recorder.onerror = () => {
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        setError('Microphone recording encountered an error.');
      };
      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: finalMime });
        audioChunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setRecording(false);
        void uploadVoiceBlob(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      const msg =
        err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? 'Microphone permission denied. Allow microphone access in settings to use voice input.'
          : err instanceof Error
            ? err.message
            : 'Could not access the microphone.';
      setError(msg);
      setRecording(false);
    }
  };

  const handleReadAloud = async (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      stopSpeechPlayback();
      return;
    }

    stopSpeechPlayback();
    setError(null);

    try {
      let audioUrl = ttsCacheRef.current.get(msg.id);
      if (!audioUrl) {
        const speechText = stripMarkdownForSpeech(msg.content);
        if (!speechText) {
          setError('Nothing readable in this message.');
          return;
        }
        const language = /[\u0B80-\u0BFF]/.test(speechText) ? 'ta-IN' : 'en-US';
        setTtsLoadingMsgId(msg.id);
        const res = await authFetch('/api/v1/voice/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: speechText,
            voice: 'Kore',
            language,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || 'Could not generate speech audio.');
        }
        audioUrl = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
        ttsCacheRef.current.set(msg.id, audioUrl);
      }

      const audio = new Audio(audioUrl);
      ttsAudioRef.current = audio;
      audio.onended = () => {
        if (ttsAudioRef.current === audio) {
          ttsAudioRef.current = null;
          setSpeakingMsgId(null);
        }
      };
      audio.onerror = () => {
        if (ttsAudioRef.current === audio) {
          ttsAudioRef.current = null;
          setSpeakingMsgId(null);
          setError('Could not play generated audio.');
        }
      };
      setSpeakingMsgId(msg.id);
      await audio.play();
    } catch (err) {
      setSpeakingMsgId(null);
      setError(err instanceof Error ? err.message : 'Read-aloud failed.');
    } finally {
      setTtsLoadingMsgId((prev) => (prev === msg.id ? null : prev));
    }
  };

  const handleFeedback = async (msg: ChatMessage, value: 'up' | 'down') => {
    const next = msg.feedback === value ? null : value;
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, feedback: next } : m)));
    try {
      await authFetch(`/api/v1/messages/${msg.id}/feedback`, {
        method: 'PATCH',
        body: JSON.stringify({ feedback: next }),
      });
    } catch {
      // ignore
    }
  };

  const handleRename = async () => {
    if (!activeConversation || !renameDraft.trim()) return;
    try {
      await authFetch(`/api/v1/conversations/${activeConversation.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: renameDraft.trim() }),
      });
      setRenaming(false);
      onRefreshConversations();
    } catch {
      setError('Could not rename conversation.');
    }
  };

  const handleBranch = async (upToMessageId?: number) => {
    if (!activeConversation) return;
    try {
      const res = await authFetch(`/api/v1/conversations/${activeConversation.id}/branch`, {
        method: 'POST',
        body: JSON.stringify({ upToMessageId }),
      });
      const data = await res.json();
      if (res.ok && data.conversation) {
        onConversationCreated(data.conversation);
        setActiveConversationId(data.conversation.id);
      }
    } catch {
      setError('Could not branch conversation.');
    }
  };

  const handleShare = async () => {
    if (!activeConversation) return;
    try {
      const res = await authFetch(`/api/v1/conversations/${activeConversation.id}/share`, {
        method: 'POST',
        body: JSON.stringify({ shared: !activeConversation.shared }),
      });
      const data = await res.json();
      if (res.ok && data.conversation) {
        onRefreshConversations();
        if (data.conversation.shared && data.conversation.shareToken) {
          const shareUrl = `${window.location.origin}/?shared=${data.conversation.shareToken}`;
          await navigator.clipboard.writeText(shareUrl).catch(() => {});
          setShareNotice('Read-only share link copied to clipboard.');
          setTimeout(() => setShareNotice(null), 3500);
        } else {
          setShareNotice('Sharing disabled for this conversation.');
          setTimeout(() => setShareNotice(null), 2500);
        }
      }
    } catch {
      setError('Could not update sharing permissions.');
    }
  };

  const handleArchive = async () => {
    if (!activeConversation) return;
    await authFetch(`/api/v1/conversations/${activeConversation.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: !activeConversation.archived }),
    });
    onRefreshConversations();
  };

  const handleExport = (format: 'md' | 'txt') => {
    if (!messages.length) return;
    const title = activeConversation?.title || 'byteai-conversation';
    const lines = format === 'md' ? [`# ${title}`, ''] : [title, ''];
    for (const m of messages) {
      lines.push(format === 'md' ? `### ${m.role === 'user' ? 'You' : 'ByteAI'}` : `${m.role === 'user' ? 'You' : 'ByteAI'}:`);
      lines.push(m.content, '');
    }
    const blob = new Blob([lines.join('\n')], {
      type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'chat'}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleDocAttach = (id: number) => {
    setAttachedDocIds(
      attachedDocIds.includes(id)
        ? attachedDocIds.filter((d) => d !== id)
        : [...attachedDocIds, id],
    );
  };

  const toggleThought = (id: number) => {
    setExpandedThoughts((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const headerBtnClass =
    'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.06] disabled:opacity-40 sm:px-3';

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 max-w-full flex-col bg-slate-50 dark:bg-[#07060D]">
      {/* Dedicated Chat Header matching ByteAI screenshot */}
      <div className="flex h-16 w-full min-w-0 max-w-full shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-2.5 backdrop-blur-md sm:gap-3 sm:px-4 lg:px-6 dark:border-white/[0.06] dark:bg-[#0A0812]/95 no-print">
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 lg:hidden dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300"
          >
            <Menu className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('overview')}
            aria-label="Back to workspace"
            className={headerBtnClass}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Workspace</span>
          </button>
        </div>

        {/* Centered ByteAI Brand */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-lg shadow-[#7C5CFF]/25 ring-1 ring-slate-200/80 dark:ring-white/15">
            <img
              src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
              alt="ByteAI"
              className="h-full w-full object-contain"
            />
          </div>
          <div className="hidden text-left sm:block">
            <p className="font-display text-sm font-bold leading-tight text-slate-900 dark:text-white">
              ByteAI
            </p>
            <p className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">
              {activeProviderLabel}
            </p>
          </div>
        </div>

        {/* Right Utility Actions */}
        <div className="flex min-w-0 items-center justify-end gap-1.5 overflow-x-auto sm:overflow-visible">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="Jump anywhere (Ctrl+K)"
            aria-label="Open command palette"
            className={headerBtnClass}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Ctrl K</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!messages.length}
            title="Print / Export PDF"
            className={`hidden md:inline-flex ${headerBtnClass}`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport('txt')}
            disabled={!messages.length}
            title="Export TXT"
            className={`hidden md:inline-flex ${headerBtnClass}`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>TXT</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport('md')}
            disabled={!messages.length}
            title="Export Markdown"
            className={`hidden sm:inline-flex ${headerBtnClass}`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>MD</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className={`hidden sm:inline-flex ${headerBtnClass}`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            onClick={onNewChat}
            className={headerBtnClass}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New chat</span>
          </button>
        </div>
      </div>

      {/* Active Conversation Toolbar */}
      {activeConversation && (
        <div className="flex w-full min-w-0 max-w-full flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/70 px-3 py-2 sm:px-4 lg:px-6 dark:border-white/[0.05] dark:bg-[#0D0B17]/80 no-print">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {renaming ? (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
                <input
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleRename()}
                  className="min-w-0 w-full flex-1 rounded-lg border border-slate-300 bg-transparent px-2.5 py-1 text-xs focus:border-[#7C5CFF] focus:outline-none dark:border-white/15"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleRename}
                  className="rounded-lg bg-[#7C5CFF] px-2.5 py-1 text-xs font-medium text-white"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                {activeConversation.pinned && <Pin className="h-3 w-3 shrink-0 text-[#A78BFA]" />}
                <h2 className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {activeConversation.title}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setRenameDraft(activeConversation.title);
                    setRenaming(true);
                  }}
                  aria-label="Rename conversation"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.06] dark:hover:text-white"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <div className="hidden flex-wrap items-center gap-1 sm:flex">
                  {getConversationTags(activeConversation.id).slice(0, 3).map((t) => {
                    const col = getTagColor(t.color);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setShowTagPicker(true)}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${col.badge}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${col.dot}`} />
                        <span>{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 text-xs">
            {onTogglePin && (
              <button
                type="button"
                onClick={() => onTogglePin(activeConversation)}
                aria-label={activeConversation.pinned ? 'Unpin conversation' : 'Pin conversation'}
                title={activeConversation.pinned ? 'Unpin from top' : 'Pin to top'}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition-colors ${
                  activeConversation.pinned
                    ? 'bg-[#7C5CFF]/15 font-medium text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Pin className={`h-3.5 w-3.5 ${activeConversation.pinned ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">{activeConversation.pinned ? 'Pinned' : 'Pin'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleBranch()}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Branch</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{activeConversation.shared ? 'Shared' : 'Share'}</span>
            </button>
            <div className="relative" ref={tagPickerRef}>
              <button
                type="button"
                onClick={() => setShowTagPicker((o) => !o)}
                aria-label="Tag conversation"
                title="Add color-coded tags"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition-colors ${
                  getConversationTags(activeConversation.id).length > 0
                    ? 'bg-[#7C5CFF]/10 font-medium text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <Tag className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {getConversationTags(activeConversation.id).length > 0
                    ? `${getConversationTags(activeConversation.id).length}`
                    : 'Tag'}
                </span>
              </button>

              {showTagPicker && (
                <div className="absolute right-0 top-8 z-30 w-60 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-white/[0.1] dark:bg-[#141222]">
                  <p className="mb-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Organize with tags
                  </p>
                  <div className="max-h-40 space-y-1 overflow-y-auto">
                    {allTags.map((tag) => {
                      const col = getTagColor(tag.color);
                      const checked = getConversationTags(activeConversation.id).some((t) => t.id === tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => toggleConversationTag(activeConversation.id, tag.id)}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                            checked
                              ? col.badge
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 truncate">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${col.dot}`} />
                            <span className="truncate">{tag.name}</span>
                          </span>
                          {checked && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2.5 border-t border-slate-200 pt-2.5 dark:border-white/[0.07]">
                    <div className="flex items-center gap-1.5">
                      <input
                        value={newTagName}
                        onChange={(e) => setNewTagName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && newTagName.trim()) {
                            e.preventDefault();
                            const created = createTag(newTagName, newTagColor);
                            if (created) toggleConversationTag(activeConversation.id, created.id);
                            setNewTagName('');
                          }
                        }}
                        placeholder="New tag..."
                        maxLength={28}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0D0B17]"
                      />
                      <button
                        type="button"
                        disabled={!newTagName.trim()}
                        onClick={() => {
                          const created = createTag(newTagName, newTagColor);
                          if (created) toggleConversationTag(activeConversation.id, created.id);
                          setNewTagName('');
                        }}
                        className="rounded-lg bg-[#7C5CFF] px-2 py-1 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-1">
                      {TAG_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setNewTagColor(c.id)}
                          aria-label={c.label}
                          className={`h-4 w-4 rounded-full ${c.dot} ${
                            newTagColor === c.id ? 'ring-2 ring-[#7C5CFF] ring-offset-1 dark:ring-offset-[#141222]' : 'opacity-70'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleArchive}
              title="Archive conversation"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {shareNotice && (
        <div className="border-b border-[#7C5CFF]/30 bg-[#7C5CFF]/10 px-6 py-2 text-xs text-[#6D28D9] dark:text-[#C4B5FD]">
          {shareNotice}
        </div>
      )}

      {/* Messages Area */}
      <div className="min-h-0 w-full min-w-0 max-w-full flex-1 overflow-y-auto px-3 py-5 sm:px-4 sm:py-6 lg:px-8">
        <div
          className={`mx-auto flex min-h-full w-full min-w-0 flex-col transition-all ${
            compareState?.active || compareMode ? 'max-w-5xl' : 'max-w-3xl'
          }`}
        >
          {messages.length === 0 && !streaming && !compareState?.active ? (
            <div className="my-auto flex w-full min-w-0 flex-col items-center py-8 text-center sm:py-10">
              <div className="mb-6 flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-[0_0_50px_rgba(124,92,255,0.32)] ring-1 ring-slate-200/80 dark:ring-white/20">
                <img
                  src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
                  alt="ByteAI logo"
                  className="h-full w-full object-contain"
                />
              </div>

              <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 break-words sm:text-4xl dark:text-white">
                What can I help with?
              </h1>
              <p className="mt-2.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Ask anything. Learn, create, code and explore with ByteAI.
              </p>

              <div className="mt-8 grid w-full min-w-0 max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => sendMessage(starter)}
                    className="flex w-full min-w-0 items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-[#7C5CFF]/50 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#12101D] dark:text-slate-300 dark:hover:border-[#7C5CFF]/50 dark:hover:bg-[#181529]"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#7C5CFF] dark:text-[#A78BFA]" />
                    <span className="min-w-0 break-words">{starter}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="w-full min-w-0 space-y-5 pb-4 sm:space-y-6">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex w-full min-w-0 ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={
                        isUser
                          ? 'min-w-0 max-w-[90%] break-words rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-md shadow-[#7C5CFF]/20 [overflow-wrap:anywhere] sm:max-w-[85%] sm:px-4 sm:py-3'
                          : 'w-full min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 dark:border-white/[0.07] dark:bg-[#141222]'
                      }
                    >
                      {isUser ? (
                        editingMsgId === msg.id ? (
                          <div className="space-y-2">
                            <textarea
                              value={editingContent}
                              onChange={(e) => setEditingContent(e.target.value)}
                              rows={3}
                              className="w-full rounded-xl border border-white/30 bg-white/10 p-2 text-sm text-white placeholder-white/60 focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="rounded px-2.5 py-1 text-xs text-white/80 hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextText = editingContent.trim();
                                  setEditingMsgId(null);
                                  if (nextText) sendMessage(nextText, { editMessageId: msg.id });
                                }}
                                className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-[#6D28D9]"
                              >
                                Save &amp; Send
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            {msg.sources && msg.sources.some((s) => s.url.startsWith('#img-') && s.snippet) && (
                              <div className="mb-2 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                                {msg.sources
                                  .filter((s) => s.url.startsWith('#img-') && s.snippet)
                                  .map((img, i) => (
                                    <button
                                      key={`${img.url}-${i}`}
                                      type="button"
                                      onClick={() =>
                                        setLightboxImage({
                                          src: img.snippet!,
                                          title: img.title || 'Attached image',
                                        })
                                      }
                                      className="overflow-hidden rounded-xl border border-white/25 bg-black/20 transition hover:opacity-90"
                                    >
                                      <img
                                        src={img.snippet}
                                        alt={img.title || 'Attached image'}
                                        className="h-24 w-full object-cover sm:h-28 sm:w-28"
                                      />
                                    </button>
                                  ))}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                            <div className="mt-2 flex items-center justify-end gap-2 text-[11px] text-white/75">
                              <span className="tabular-nums">
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {msg.id > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(msg.id);
                                    setEditingContent(msg.content);
                                  }}
                                  aria-label="Edit message"
                                  className="rounded p-0.5 hover:bg-white/15"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="min-w-0 max-w-full">
                          <div className="mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                            <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-slate-800 dark:text-white">
                              <Sparkles className="h-3.5 w-3.5 text-[#7C5CFF] dark:text-[#A78BFA]" />
                              ByteAI
                            </span>
                            <span className="min-w-0 max-w-full truncate tabular-nums">
                              {msg.model || 'gemini-helium'} ·{' '}
                              {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>

                          {msg.thoughtSummary && (
                            <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 dark:border-white/[0.06] dark:bg-[#0E0C18]">
                              <button
                                type="button"
                                onClick={() => toggleThought(msg.id)}
                                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <Brain className="h-3.5 w-3.5 text-[#7C5CFF] dark:text-[#A78BFA]" />
                                  Reasoning summary
                                </span>
                                {expandedThoughts[msg.id] ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                              {expandedThoughts[msg.id] && (
                                <div className="whitespace-pre-wrap border-t border-slate-200 px-3 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-white/[0.06] dark:text-slate-400">
                                  {msg.thoughtSummary}
                                </div>
                              )}
                            </div>
                          )}

                          <MarkdownRenderer content={msg.content} />

                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-white/[0.06]">
                              <p className="mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">Sources</p>
                              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                                {msg.sources.map((src, idx) =>
                                  src.url.startsWith('#doc-') ? (
                                    <span
                                      key={`${src.url}-${idx}`}
                                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300"
                                    >
                                      <FileText className="h-3 w-3 text-[#7C5CFF] dark:text-[#A78BFA]" />
                                      <span>{src.title || 'Document source'}</span>
                                    </span>
                                  ) : (
                                    <a
                                      key={`${src.url}-${idx}`}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex min-w-0 max-w-full items-center gap-1 text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
                                    >
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                      <span className="min-w-0 max-w-full truncate">{src.title || src.url}</span>
                                    </a>
                                  ),
                                )}
                              </div>
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2.5 dark:border-white/[0.05]">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                            >
                              {copiedId === msg.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReadAloud(msg)}
                              disabled={ttsLoadingMsgId !== null && ttsLoadingMsgId !== msg.id}
                              aria-label={speakingMsgId === msg.id ? 'Stop reading aloud' : 'Read message aloud'}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors disabled:opacity-40 ${
                                speakingMsgId === msg.id
                                  ? 'bg-[#7C5CFF]/15 font-medium text-[#6D28D9] dark:text-[#C4B5FD]'
                                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white'
                              }`}
                            >
                              {ttsLoadingMsgId === msg.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : speakingMsgId === msg.id ? (
                                <Square className="h-3 w-3 fill-current" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {ttsLoadingMsgId === msg.id
                                  ? 'Loading...'
                                  : speakingMsgId === msg.id
                                    ? 'Stop'
                                    : 'Listen'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const prevUser = [...messages].reverse().find((m) => m.role === 'user' && m.id < msg.id);
                                if (prevUser) sendMessage(prevUser.content, { regenerateFromMessageId: msg.id });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Regenerate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBranch(msg.id)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                            >
                              <GitBranch className="h-3.5 w-3.5" />
                              <span>Branch</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, 'up')}
                              aria-label="Helpful"
                              className={`rounded-lg p-1.5 ${
                                msg.feedback === 'up'
                                  ? 'text-emerald-500'
                                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, 'down')}
                              aria-label="Not helpful"
                              className={`rounded-lg p-1.5 ${
                                msg.feedback === 'down'
                                  ? 'text-rose-500'
                                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                              }`}
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {streaming && !(compareState?.active && compareState.streamingA) && (
                <div className="w-full min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                  <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-white">
                      <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#A78BFA]" />
                      ByteAI
                    </span>
                    <span className="truncate">Generating response...</span>
                  </div>
                  {streamThought && (
                    <div className="mb-3 whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/[0.06] dark:bg-[#0E0C18] dark:text-slate-400">
                      {streamThought}
                    </div>
                  )}
                  {streamText ? (
                    <MarkdownRenderer content={streamText} isStreaming />
                  ) : (
                    <SkeletonMessageLines lines={3} />
                  )}
                  {streamSources.length > 0 && (
                    <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                      Using {streamSources.length} retrieved document passages
                    </div>
                  )}
                </div>
              )}
              {compareState?.active && (
                <div className="rounded-2xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/[0.04] p-3 sm:p-4 dark:border-[#7C5CFF]/35 dark:bg-[#7C5CFF]/[0.07]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">
                      <Columns2 className="h-4 w-4" />
                      <span>Side-by-side comparison</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCompareState(null)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
                    >
                      <X className="h-3 w-3" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {(
                      [
                        {
                          side: 'A' as const,
                          label: 'Model A (saved)',
                          model: compareState.modelA,
                          text: compareState.textA,
                          isStreaming: compareState.streamingA,
                          err: compareState.errorA,
                          elapsed: compareState.elapsedA,
                        },
                        {
                          side: 'B' as const,
                          label: 'Model B (compare)',
                          model: compareState.modelB,
                          text: compareState.textB,
                          isStreaming: compareState.streamingB,
                          err: compareState.errorB,
                          elapsed: compareState.elapsedB,
                        },
                      ] as const
                    ).map((col) => {
                      const words = col.text.trim() ? col.text.trim().split(/\s+/).length : 0;
                      return (
                        <div
                          key={col.side}
                          className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/[0.08] dark:bg-[#141222]"
                        >
                          <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold tracking-wider text-[#7C5CFF] uppercase dark:text-[#A78BFA]">
                                {col.label}
                              </p>
                              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {col.model}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5 text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                              {col.elapsed !== null && <span>{col.elapsed.toFixed(1)}s</span>}
                              {words > 0 && <span>· {words}w</span>}
                              <button
                                type="button"
                                disabled={!col.text}
                                onClick={() => {
                                  navigator.clipboard.writeText(col.text).catch(() => {});
                                  setCopiedCompareSide(col.side);
                                  setTimeout(() => setCopiedCompareSide(null), 1500);
                                }}
                                aria-label={`Copy ${col.label} response`}
                                className="rounded-md border border-slate-200 p-1 hover:bg-slate-100 disabled:opacity-40 dark:border-white/[0.08] dark:hover:bg-white/[0.06]"
                              >
                                {copiedCompareSide === col.side ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                          </div>
                          {col.err ? (
                            <p className="text-xs text-rose-500">{col.err}</p>
                          ) : col.text ? (
                            <div className="min-w-0 text-sm">
                              <MarkdownRenderer content={col.text} isStreaming={col.isStreaming} />
                            </div>
                          ) : col.isStreaming ? (
                            <SkeletonMessageLines lines={3} />
                          ) : (
                            <p className="text-xs text-slate-400">No response produced.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {fallbackNotice && (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <span className="min-w-0 flex-1">{fallbackNotice}</span>
              <div className="flex shrink-0 items-center gap-3">
                {selectedModel === 'gemini-helium' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('gemini-3.5-flash-lite');
                      setThinkingLevel('minimal');
                      setFallbackNotice(null);
                      authFetch('/api/v1/users/me', {
                        method: 'PATCH',
                        body: JSON.stringify({
                          defaultModel: 'gemini-3.5-flash-lite',
                          defaultThinkingLevel: 'minimal',
                        }),
                      }).catch(() => {});
                    }}
                    className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white transition-colors hover:bg-amber-700 dark:bg-amber-500/25 dark:text-amber-100 dark:hover:bg-amber-500/40"
                  >
                    Use Flash Lite (Fast)
                  </button>
                )}
                <button type="button" onClick={() => setFallbackNotice(null)} className="font-medium hover:underline">
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300"
            >
              <span className="min-w-0 flex-1">{error}</span>
              {(error.toLowerCase().includes('credit balance') ||
                error.toLowerCase().includes('billing') ||
                error.toLowerCase().includes('quota') ||
                error.toLowerCase().includes('api_key')) &&
                selectedModel !== 'gemini-helium' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('gemini-helium');
                      setError(null);
                    }}
                    className="shrink-0 rounded-lg bg-[#7C5CFF] px-3 py-1.5 text-xs font-medium text-white hover:brightness-110"
                  >
                    Switch to Gemini Helium
                  </button>
                )}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Floating Rounded Composer Bar */}
      <div className="w-full min-w-0 max-w-full shrink-0 px-2.5 pb-3.5 pt-2 sm:px-4 sm:pb-5 lg:px-8 no-print">
        <div className="mx-auto w-full min-w-0 max-w-3xl">
          <div
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('Files')) {
                e.preventDefault();
                setDragOver(true);
              }
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files?.length) {
                void addImageFiles(e.dataTransfer.files);
              }
            }}
            className={`w-full min-w-0 max-w-full rounded-2xl border bg-white p-2 shadow-xl shadow-slate-900/5 transition-colors dark:bg-[#13111E] dark:shadow-black/50 ${
              dragOver
                ? 'border-[#7C5CFF] ring-2 ring-[#7C5CFF]/30'
                : 'border-slate-200 dark:border-white/[0.09]'
            }`}
          >
            {/* Hidden file & camera pickers */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void addImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void addImageFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {/* Row 1: Action toggle buttons (separate row so doc picker is never clipped) */}
            <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-1.5 px-0.5 pb-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={attachedImages.length >= MAX_CHAT_IMAGES}
                title="Attach photos or images (up to 4)"
                aria-label="Attach photo"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                  attachedImages.length > 0
                    ? 'border-[#7C5CFF]/60 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-300 dark:hover:bg-white/[0.08]'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>{attachedImages.length > 0 ? `${attachedImages.length}/${MAX_CHAT_IMAGES}` : 'Photo'}</span>
              </button>

              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={attachedImages.length >= MAX_CHAT_IMAGES}
                title="Take a photo with camera"
                aria-label="Take photo"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-40 sm:hidden dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-300 dark:hover:bg-white/[0.08]"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Camera</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowDocPicker(!showDocPicker)}
                  title="Attach documents for RAG context"
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    attachedDocIds.length > 0
                      ? 'border-[#7C5CFF]/60 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-300 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>{attachedDocIds.length > 0 ? `${attachedDocIds.length} doc(s)` : 'Docs'}</span>
                </button>

                {showDocPicker && (
                  <div className="absolute bottom-10 left-0 z-30 w-[min(16rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xl dark:border-white/[0.09] dark:bg-[#161425]">
                    <p className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Attach documents for RAG
                    </p>
                    {documents.length === 0 ? (
                      <p className="px-2 py-2 text-xs text-slate-400">No documents uploaded yet.</p>
                    ) : (
                      <div className="max-h-48 space-y-1 overflow-y-auto">
                        {documents.map((doc) => (
                          <label
                            key={doc.id}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                          >
                            <input
                              type="checkbox"
                              checked={attachedDocIds.includes(doc.id)}
                              onChange={() => toggleDocAttach(doc.id)}
                              className="rounded border-slate-300 text-[#7C5CFF]"
                            />
                            <span className="truncate text-slate-700 dark:text-slate-200">{doc.title}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {isGeminiSelected && (
                <button
                  type="button"
                  onClick={() => setUseWebSearch(!useWebSearch)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    useWebSearch
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-400 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Web</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setUseMemory(!useMemory)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  useMemory
                    ? 'border-[#7C5CFF]/60 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-400 dark:hover:bg-white/[0.06]'
                }`}
              >
                <Brain className="h-3.5 w-3.5" />
                <span>Memory</span>
              </button>

              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                title="Compare responses from two AI models side by side"
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  compareMode
                    ? 'border-[#7C5CFF]/60 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-400 dark:hover:bg-white/[0.06]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>Compare</span>
              </button>
            </div>

            {/* Row 2: Model, Thinking & Project dropdowns constrained to 100% width */}
            <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-1.5 px-0.5 pb-2">
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                aria-label="Select AI model"
                className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none sm:w-auto sm:max-w-[240px] dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-200"
              >
                <optgroup label="Gemini">
                  <option value="gemini-helium">Gemini Helium</option>
                  <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                </optgroup>
                <optgroup label={cohereConfigured ? 'Cohere' : 'Cohere (Add COHERE_API_KEY in Secrets)'}>
                  {(catalogModels.filter((m) => m.provider === 'cohere').length > 0
                    ? catalogModels.filter((m) => m.provider === 'cohere')
                    : [
                        { id: 'command-a-03-2025', name: 'Command A (03-2025)' },
                        { id: 'command-r-plus-08-2024', name: 'Command R+ (08-2024)' },
                        { id: 'command-r-08-2024', name: 'Command R (08-2024)' },
                        { id: 'command-r7b-12-2024', name: 'Command R7B (12-2024)' },
                      ]
                  ).map((m) => (
                    <option key={m.id} value={m.id} disabled={!cohereConfigured && selectedModel !== m.id}>
                      {m.name}
                      {cohereConfigured ? '' : ' (key required)'}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={openrouterConfigured ? 'OpenRouter' : 'OpenRouter (Add OPENROUTER_API_KEY in Secrets)'}>
                  {(catalogModels.filter((m) => m.provider === 'openrouter').length > 0
                    ? catalogModels.filter((m) => m.provider === 'openrouter')
                    : [
                        { id: 'meta-llama/llama-3.3-70b-instruct', name: 'Llama 3.3 70B Instruct' },
                        { id: 'qwen/qwen-2.5-coder-32b-instruct', name: 'Qwen 2.5 Coder 32B' },
                        { id: 'google/gemma-3-27b-it', name: 'Gemma 3 27B' },
                      ]
                  ).map((m) => (
                    <option key={m.id} value={m.id} disabled={!openrouterConfigured && selectedModel !== m.id}>
                      {m.name}
                      {openrouterConfigured ? '' : ' (key required)'}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={groqConfigured ? 'Groq' : 'Groq (Add GROQ_API_KEY in Secrets)'}>
                  {(catalogModels.filter((m) => m.provider === 'groq').length > 0
                    ? catalogModels.filter((m) => m.provider === 'groq')
                    : [{ id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B (Groq)' }]
                  ).map((m) => (
                    <option key={m.id} value={m.id} disabled={!groqConfigured && selectedModel !== m.id}>
                      {m.name}
                      {groqConfigured ? '' : ' (key required)'}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={ollamaConfigured ? 'Ollama Cloud' : 'Ollama Cloud (Add OLLAMA_API_KEY in Secrets)'}>
                  {(catalogModels.filter((m) => m.provider === 'ollama-cloud').length > 0
                    ? catalogModels.filter((m) => m.provider === 'ollama-cloud')
                    : [
                        { id: 'gemma4:31b', name: 'Gemma 4 31B (Ollama Cloud)' },
                        { id: 'kimi-k2.6', name: 'Kimi K2.6 (Ollama Cloud)' },
                        { id: 'glm-5.3', name: 'GLM 5.3 (Ollama Cloud)' },
                        { id: 'nemotron-3-super', name: 'Nemotron 3 Super (Ollama Cloud)' },
                      ]
                  ).map((m) => (
                    <option key={m.id} value={m.id} disabled={!ollamaConfigured && selectedModel !== m.id}>
                      {m.name}
                      {ollamaConfigured ? '' : ' (key required)'}
                    </option>
                  ))}
                </optgroup>
              </select>

              {compareMode && (
                <>
                  <span className="px-0.5 text-[11px] font-bold text-[#7C5CFF] dark:text-[#A78BFA]">
                    vs
                  </span>
                  <select
                    value={compareModel}
                    onChange={(e) => setCompareModel(e.target.value)}
                    aria-label="Select second AI model to compare"
                    className="w-full min-w-0 max-w-full truncate rounded-xl border border-[#7C5CFF]/40 bg-[#7C5CFF]/[0.06] px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#7C5CFF] focus:outline-none sm:w-auto sm:max-w-[240px] dark:border-[#7C5CFF]/45 dark:bg-[#7C5CFF]/12 dark:text-slate-100"
                  >
                    <optgroup label="Gemini">
                      <option value="gemini-helium" disabled={selectedModel === 'gemini-helium'}>
                        Gemini Helium
                      </option>
                      <option value="gemini-3.5-flash-lite" disabled={selectedModel === 'gemini-3.5-flash-lite'}>
                        Gemini 3.5 Flash Lite
                      </option>
                    </optgroup>
                    {cohereConfigured && (
                      <optgroup label="Cohere">
                        {catalogModels
                          .filter((m) => m.provider === 'cohere')
                          .map((m) => (
                            <option key={m.id} value={m.id} disabled={selectedModel === m.id}>
                              {m.name}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {openrouterConfigured && (
                      <optgroup label="OpenRouter">
                        {catalogModels
                          .filter((m) => m.provider === 'openrouter')
                          .map((m) => (
                            <option key={m.id} value={m.id} disabled={selectedModel === m.id}>
                              {m.name}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {groqConfigured && (
                      <optgroup label="Groq">
                        {catalogModels
                          .filter((m) => m.provider === 'groq')
                          .map((m) => (
                            <option key={m.id} value={m.id} disabled={selectedModel === m.id}>
                              {m.name}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {ollamaConfigured && (
                      <optgroup label="Ollama Cloud">
                        {catalogModels
                          .filter((m) => m.provider === 'ollama-cloud')
                          .map((m) => (
                            <option key={m.id} value={m.id} disabled={selectedModel === m.id}>
                              {m.name}
                            </option>
                          ))}
                      </optgroup>
                    )}
                  </select>
                </>
              )}

              {showThinkingControl && (
                <select
                  value={thinkingLevel}
                  onChange={(e) => setThinkingLevel(e.target.value as 'high' | 'medium' | 'low' | 'minimal')}
                  aria-label="Select reasoning depth"
                  className="min-w-0 max-w-full flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none sm:w-auto sm:flex-initial dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-200"
                >
                  <option value="high">High thinking</option>
                  <option value="medium">Medium thinking</option>
                  <option value="low">Low thinking</option>
                  {isGeminiSelected && <option value="minimal">Minimal thinking</option>}
                </select>
              )}

              {projects.length > 0 && !activeConversation && (
                <select
                  value={activeProjectId ?? ''}
                  onChange={(e) => setActiveProjectId(e.target.value ? Number(e.target.value) : null)}
                  aria-label="Select project context"
                  className="min-w-0 max-w-full flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none sm:w-auto sm:flex-initial dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-200"
                >
                  <option value="">No project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {attachedImages.length > 0 && (
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 px-1 pb-2">
                {attachedImages.map((img) => (
                  <div
                    key={img.id}
                    className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/[0.12] dark:bg-[#1A172B]"
                  >
                    <img
                      src={img.previewUrl}
                      alt={img.name}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeAttachedImage(img.id)}
                      aria-label={`Remove ${img.name}`}
                      className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white transition hover:bg-rose-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex w-full min-w-0 items-end gap-2 px-0.5">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files?.length && Array.from(files).some((f) => f.type.startsWith('image/'))) {
                    e.preventDefault();
                    void addImageFiles(files);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                rows={1}
                placeholder={attachedImages.length > 0 ? 'Ask about this image...' : 'Message ByteAI...'}
                className="min-h-[40px] max-h-40 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
              />
              <button
                type="button"
                onClick={toggleVoiceRecording}
                disabled={streaming || transcribing}
                aria-label={
                  transcribing
                    ? 'Transcribing voice input'
                    : recording
                      ? 'Stop voice recording'
                      : 'Start voice input'
                }
                title={recording ? 'Stop recording' : 'Voice input'}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all disabled:opacity-40 ${
                  recording
                    ? 'animate-pulse border-rose-500 bg-rose-600 text-white shadow-lg shadow-rose-600/30 hover:bg-rose-700'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-white/[0.08] dark:bg-[#1A172B] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white'
                }`}
              >
                {transcribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : recording ? (
                  <Square className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
              {streaming ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  aria-label="Stop generation"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition-colors hover:bg-rose-700"
                >
                  <Square className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={(!input.trim() && attachedImages.length === 0) || recording || transcribing}
                  aria-label="Send message"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7C5CFF] to-[#936BFF] text-white shadow-lg shadow-[#7C5CFF]/30 transition-all hover:brightness-110 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <p className="mt-2 max-w-full truncate text-center text-[11px] text-slate-500 dark:text-slate-500">
            {recording
              ? 'Listening... tap the mic button to stop'
              : transcribing
                ? 'Transcribing voice...'
                : `${activeProviderLabel} · ${selectedModel}`}
          </p>
        </div>
      </div>

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-h-[90vh] max-w-[92vw]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close image preview"
              className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-900 shadow-lg hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.title}
              className="max-h-[84vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
            />
            <p className="mt-2 truncate text-center text-xs text-slate-300">{lightboxImage.title}</p>
          </div>
        </div>
      )}
    </div>
  );
}
