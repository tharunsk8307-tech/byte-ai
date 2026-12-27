import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { eq, asc, and } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { conversations, messages } from './src/db/schema.ts';
import { rateLimit, securityHeaders } from './src/server/security.ts';
import chatRouter from './src/server/routes/chat.ts';
import knowledgeRouter from './src/server/routes/knowledge.ts';
import modulesRouter from './src/server/routes/modules.ts';
import platformRouter from './src/server/routes/platform.ts';
import adminQuotasRouter from './src/server/routes/adminQuotas.ts';
import authRouter from './src/server/routes/auth.ts';

const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(
  isProduction
    ? (process.env.PORT ?? 3000)
    : (process.env.DEFAULT_APP_PORT ?? 3000),
);

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(securityHeaders);
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Lightweight liveness check (no DB probe on startup)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BYTE' });
  });

  // Public read-only shared conversation endpoint (only when explicitly shared by owner)
  app.get('/api/v1/shared/:token', async (req, res) => {
    try {
      const token = String(req.params.token ?? '').trim();
      if (token.length < 16) {
        res.status(404).json({ error: 'Shared conversation not found.' });
        return;
      }
      const [conv] = await db
        .select({
          id: conversations.id,
          title: conversations.title,
          model: conversations.model,
          createdAt: conversations.createdAt,
        })
        .from(conversations)
        .where(and(eq(conversations.shareToken, token), eq(conversations.shared, true)))
        .limit(1);

      if (!conv) {
        res.status(404).json({ error: 'Shared conversation not found.' });
        return;
      }

      const msgs = await db
        .select({
          id: messages.id,
          role: messages.role,
          content: messages.content,
          sources: messages.sources,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.conversationId, conv.id))
        .orderBy(asc(messages.createdAt), asc(messages.id));

      res.json({ conversation: conv, messages: msgs });
    } catch {
      res.status(500).json({ error: 'Failed to load shared conversation.' });
    }
  });

  // Versioned API routes
  const apiV1 = express.Router();
  apiV1.use('/auth', authRouter);
  apiV1.use(rateLimit(120, 60_000));
  apiV1.use(chatRouter);
  apiV1.use(knowledgeRouter);
  apiV1.use(modulesRouter);
  apiV1.use(platformRouter);
  apiV1.use(adminQuotasRouter);
  app.use('/api/v1', apiV1);

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '7d',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
          },
        }),
      );
      app.use('/api', (_req, res) => {
        res.status(404).json({ error: 'API route not found.' });
      });
      app.use('/assets', (_req, res) => {
        res.status(404).type('text/plain').send('Asset not found');
      });
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BYTE server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start BYTE server:', err);
  process.exit(1);
});
