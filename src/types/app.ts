export type NavSection =
  | 'overview'
  | 'chat'
  | 'search'
  | 'analytics'
  | 'agents'
  | 'models'
  | 'documents'
  | 'research'
  | 'data'
  | 'code'
  | 'vision'
  | 'voice'
  | 'meetings'
  | 'education'
  | 'projects'
  | 'workspaces'
  | 'admin'
  | 'settings';

export interface UserProfile {
  id: number;
  uid: string;
  username?: string | null;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: 'admin' | 'user' | string;
  plan: 'free' | 'pro' | 'enterprise' | string;
  memoryEnabled: boolean;
  defaultModel: string;
  defaultThinkingLevel: string;
}

export interface MessageSource {
  url: string;
  title?: string;
  snippet?: string;
  documentId?: number;
  pageRef?: string;
}

export interface Conversation {
  id: number;
  title: string;
  folder: string;
  projectId: number | null;
  workspaceId: number | null;
  model: string;
  thinkingLevel: string;
  pinned: boolean;
  archived: boolean;
  shared: boolean;
  shareToken: string | null;
  branchFromId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'system' | string;
  content: string;
  thoughtSummary?: string | null;
  model?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  feedback?: 'up' | 'down' | null | string;
  sources?: MessageSource[];
  createdAt: string;
}

export interface DocumentItem {
  id: number;
  collectionName: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  summary: string;
  chunkCount: number;
  status: string;
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  category: 'preference' | 'fact' | 'project' | 'context' | string;
  content: string;
  active: boolean;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentItem {
  id: number;
  slug: string;
  name: string;
  role: string;
  description: string;
  instructions: string;
  model: string;
  tools: string[];
  isBuiltIn: boolean;
  requiresApproval: boolean;
  createdAt: string;
}

export interface AgentRunStep {
  step: string;
  detail: string;
  status: 'completed' | 'awaiting_approval' | 'approved' | 'rejected';
  timestamp: string;
}

export interface AgentRunItem {
  id: number;
  agentId: number;
  status: string;
  input: string;
  output: string;
  steps: AgentRunStep[];
  sources: MessageSource[];
  approvedAt: string | null;
  createdAt: string;
}

export interface ModelItem {
  id: string;
  name: string;
  provider: string;
  status: 'active' | 'configurable';
  capabilities: string[];
  contextWindow: string;
  thinkingSupported: boolean;
  description: string;
  tier: string;
}

export interface ProviderConfigItem {
  id: number;
  name: string;
  providerType: string;
  baseUrl: string;
  defaultModel: string;
  enabled: boolean;
  supportsVision: boolean;
  supportsTools: boolean;
  notes: string;
  createdAt: string;
}

export interface ResearchReportItem {
  id: number;
  query: string;
  depth: string;
  summary: string;
  content: string;
  sources: MessageSource[];
  createdAt: string;
}

export interface DatasetColumnStat {
  name: string;
  type: 'numeric' | 'categorical' | 'date';
  nullCount: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
}

export interface DatasetItem {
  id: number;
  name: string;
  filename: string;
  rowCount: number;
  columns: DatasetColumnStat[];
  sampleRows: Record<string, string | number | null>[];
  analysisSummary: string;
  createdAt: string;
}

export interface MeetingItem {
  id: number;
  title: string;
  transcript: string;
  summary: string;
  keyPoints: string[];
  actionItems: Array<{
    task: string;
    owner: string;
    priority: 'high' | 'medium' | 'low';
    due?: string;
  }>;
  createdAt: string;
}

export interface StudyItem {
  id: number;
  topic: string;
  kind: 'explanation' | 'quiz' | 'flashcards' | 'plan' | string;
  content: Record<string, unknown>;
  score: number | null;
  createdAt: string;
}

export interface ProjectItem {
  id: number;
  name: string;
  description: string;
  systemPrompt: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceItem {
  id: number;
  name: string;
  description: string;
  inviteCode: string;
  ownerId: number;
  memberRole: string;
  members: Array<{
    id: number;
    displayName: string;
    email: string;
    role: string;
  }>;
  createdAt: string;
}
