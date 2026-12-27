import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    username: text('username'),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    displayName: text('display_name').notNull().default('User'),
    avatarUrl: text('avatar_url'),
    role: text('role').notNull().default('user'), // 'admin' | 'user'
    plan: text('plan').notNull().default('free'), // 'free' | 'pro' | 'enterprise'
    memoryEnabled: boolean('memory_enabled').notNull().default(true),
    defaultModel: text('default_model').notNull().default('gemini-helium'),
    defaultThinkingLevel: text('default_thinking_level').notNull().default('high'),
    lastLoginAt: timestamp('last_login_at').defaultNow(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_username_idx').on(table.username)],
);

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  inviteCode: text('invite_code').notNull().unique(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'owner' | 'admin' | 'member'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('ws_member_unique_idx').on(table.workspaceId, table.userId)],
);

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  systemPrompt: text('system_prompt').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull().default('New Conversation'),
    folder: text('folder').notNull().default('General'),
    model: text('model').notNull().default('gemini-helium'),
    thinkingLevel: text('thinking_level').notNull().default('high'),
    pinned: boolean('pinned').notNull().default(false),
    archived: boolean('archived').notNull().default(false),
    shared: boolean('shared').notNull().default(false),
    shareToken: text('share_token').unique(),
    branchFromId: integer('branch_from_id'),
    lastInteractionId: text('last_interaction_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('conv_user_updated_idx').on(table.userId, table.updatedAt)],
);

export interface MessageSource {
  url: string;
  title?: string;
  snippet?: string;
  documentId?: number;
  pageRef?: string;
}

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'user' | 'assistant' | 'system'
    content: text('content').notNull(),
    thoughtSummary: text('thought_summary'),
    model: text('model'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    feedback: text('feedback'), // 'up' | 'down' | null
    sources: jsonb('sources').$type<MessageSource[]>().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('msg_conv_created_idx').on(table.conversationId, table.createdAt)],
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    collectionName: text('collection_name').notNull().default('Default'),
    title: text('title').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull().default(0),
    extractedText: text('extracted_text').notNull().default(''),
    summary: text('summary').notNull().default(''),
    chunkCount: integer('chunk_count').notNull().default(0),
    status: text('status').notNull().default('ready'), // 'processing' | 'ready' | 'error'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('doc_user_idx').on(table.userId, table.createdAt)],
);

export const documentChunks = pgTable(
  'document_chunks',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    pageRef: text('page_ref').notNull().default('p. 1'),
    content: text('content').notNull(),
    embedding: jsonb('embedding').$type<number[]>().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chunk_doc_idx').on(table.documentId, table.chunkIndex)],
);

export const agents = pgTable('agents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  description: text('description').notNull(),
  instructions: text('instructions').notNull(),
  model: text('model').notNull().default('gemini-helium'),
  tools: jsonb('tools').$type<string[]>().default([]),
  isBuiltIn: boolean('is_built_in').notNull().default(false),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface AgentStepRecord {
  step: string;
  detail: string;
  status: 'completed' | 'awaiting_approval' | 'approved' | 'rejected';
  timestamp: string;
}

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: serial('id').primaryKey(),
    agentId: integer('agent_id')
      .references(() => agents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('completed'), // 'completed' | 'awaiting_approval' | 'rejected'
    input: text('input').notNull(),
    output: text('output').notNull().default(''),
    steps: jsonb('steps').$type<AgentStepRecord[]>().default([]),
    sources: jsonb('sources').$type<MessageSource[]>().default([]),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('agent_runs_user_idx').on(table.userId, table.createdAt)],
);

export const memories = pgTable(
  'memories',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('preference'), // 'preference' | 'fact' | 'project' | 'context'
    content: text('content').notNull(),
    active: boolean('active').notNull().default(true),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('mem_user_idx').on(table.userId, table.active)],
);

export const researchReports = pgTable('research_reports', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  query: text('query').notNull(),
  depth: text('depth').notNull().default('comprehensive'),
  summary: text('summary').notNull(),
  content: text('content').notNull(),
  sources: jsonb('sources').$type<MessageSource[]>().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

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

export const datasets = pgTable('datasets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  filename: text('filename').notNull(),
  rowCount: integer('row_count').notNull().default(0),
  columns: jsonb('columns').$type<DatasetColumnStat[]>().default([]),
  sampleRows: jsonb('sample_rows').$type<Record<string, string | number | null>[]>().default([]),
  analysisSummary: text('analysis_summary').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface MeetingActionItem {
  task: string;
  owner: string;
  priority: 'high' | 'medium' | 'low';
  due?: string;
}

export const meetingRecords = pgTable('meeting_records', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  transcript: text('transcript').notNull(),
  summary: text('summary').notNull(),
  keyPoints: jsonb('key_points').$type<string[]>().default([]),
  actionItems: jsonb('action_items').$type<MeetingActionItem[]>().default([]),
  durationLabel: text('duration_label').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const studyItems = pgTable('study_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  topic: text('topic').notNull(),
  kind: text('kind').notNull(), // 'explanation' | 'quiz' | 'flashcards' | 'plan'
  content: jsonb('content').$type<Record<string, unknown>>().notNull(),
  score: integer('score'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const providerConfigs = pgTable('provider_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  providerType: text('provider_type').notNull(), // 'ollama' | 'openai' | 'anthropic' | 'compatible'
  baseUrl: text('base_url').notNull(),
  defaultModel: text('default_model').notNull().default(''),
  enabled: boolean('enabled').notNull().default(true),
  supportsVision: boolean('supports_vision').notNull().default(false),
  supportsTools: boolean('supports_tools').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usageRecords = pgTable(
  'usage_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    model: text('model').notNull(),
    provider: text('provider').notNull().default('gemini'),
    feature: text('feature').notNull(), // 'chat' | 'rag' | 'agent' | 'research' | 'code' | 'vision' | 'voice' | 'meeting' | 'education'
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    estimatedCostUsd: real('estimated_cost_usd').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('usage_user_created_idx').on(table.userId, table.createdAt),
    index('usage_ws_created_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const quotaPolicies = pgTable(
  'quota_policies',
  {
    id: serial('id').primaryKey(),
    scopeType: text('scope_type').notNull(), // 'plan' | 'user' | 'workspace'
    scopeKey: text('scope_key').notNull().unique(), // 'plan:free' | 'user:<id>' | 'workspace:<id>'
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    requestsPerMinute: integer('requests_per_minute').notNull().default(30),
    dailyRequestLimit: integer('daily_request_limit').notNull().default(200),
    monthlyTokenLimit: integer('monthly_token_limit').notNull().default(500000),
    monthlyCostLimitUsd: real('monthly_cost_limit_usd').notNull().default(10),
    enabled: boolean('enabled').notNull().default(true),
    dailyResetAt: timestamp('daily_reset_at'),
    monthlyResetAt: timestamp('monthly_reset_at'),
    notes: text('notes').notNull().default(''),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('quota_policies_scope_idx').on(table.scopeType, table.userId, table.workspaceId),
  ],
);

export const rateLimitEvents = pgTable(
  'rate_limit_events',
  {
    id: serial('id').primaryKey(),
    scopeType: text('scope_type').notNull(), // 'user' | 'workspace'
    scopeId: integer('scope_id').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    workspaceId: integer('workspace_id').references(() => workspaces.id, { onDelete: 'set null' }),
    route: text('route').notNull(),
    limitType: text('limit_type').notNull(), // 'rpm' | 'daily_requests' | 'monthly_tokens' | 'monthly_cost'
    limitValue: real('limit_value').notNull(),
    usedValue: real('used_value').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('rl_events_created_idx').on(table.createdAt),
    index('rl_events_user_idx').on(table.userId, table.createdAt),
    index('rl_events_ws_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    resourceId: text('resource_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_created_idx').on(table.createdAt)],
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  conversations: many(conversations),
  documents: many(documents),
  memories: many(memories),
  projects: many(projects),
  usageRecords: many(usageRecords),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, { fields: [conversations.userId], references: [users.id] }),
  project: one(projects, { fields: [conversations.projectId], references: [projects.id] }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  user: one(users, { fields: [documents.userId], references: [users.id] }),
  chunks: many(documentChunks),
}));

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
}));

export const agentsRelations = relations(agents, ({ many }) => ({
  runs: many(agentRuns),
}));

export const agentRunsRelations = relations(agentRuns, ({ one }) => ({
  agent: one(agents, { fields: [agentRuns.agentId], references: [agents.id] }),
}));
