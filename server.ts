import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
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

const COMPRESSIBLE_RE = /\.(?:js|mjs|css|html|json|webmanifest|svg|txt|xml|wasm)$/i;

function staticGzipMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip')) {
    next();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next();
    return;
  }
  if (req.path.startsWith('/api/')) {
    next();
    return;
  }
  const distDir = path.resolve(process.cwd(), 'dist');
  const cleanPath = req.path === '/' ? '/index.html' : req.path;
  if (!COMPRESSIBLE_RE.test(cleanPath)) {
    next();
    return;
  }
  const filePath = path.resolve(distDir, '.' + cleanPath);
  if (!filePath.startsWith(distDir + path.sep) && filePath !== path.join(distDir, 'index.html')) {
    next();
    return;
  }
  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile() || stats.size < 1024) {
      next();
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.txt': 'text/plain; charset=utf-8',
      '.xml': 'application/xml; charset=utf-8',
      '.wasm': 'application/wasm',
    };
    res.setHeader('Content-Type', mimeMap[ext] ?? 'application/octet-stream');
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    if (
      cleanPath.endsWith('index.html') ||
      cleanPath === '/sw.js' ||
      cleanPath === '/registerSW.js' ||
      cleanPath === '/manifest.webmanifest'
    ) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (cleanPath.startsWith('/assets/') && !cleanPath.startsWith('/assets/aistudio/')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
  });
}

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

  // In-app Android APK update checker backed by GitHub Releases (cached 5 min)
  const releaseCache = new Map<string, { fetchedAt: number; payload: Record<string, unknown> }>();
  const RELEASE_CACHE_TTL_MS = 5 * 60_000;
  const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

  app.get('/api/app/latest-release', async (req, res) => {
    try {
      const requestedRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
      const envRepo = (process.env.GITHUB_REPO ?? '').trim();
      const repo = requestedRepo || envRepo;

      if (!repo) {
        res.json({ configured: false, repo: null, latest: null });
        return;
      }
      if (!GITHUB_REPO_RE.test(repo)) {
        res.status(400).json({ error: 'Repository must be in owner/repo format.' });
        return;
      }

      const cached = releaseCache.get(repo);
      if (cached && Date.now() - cached.fetchedAt < RELEASE_CACHE_TTL_MS && req.query.force !== 'true') {
        res.json(cached.payload);
        return;
      }

      const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'ByteAI-App-Update-Checker',
          ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
        },
        signal: AbortSignal.timeout(8_000),
      });

      if (ghRes.status === 404) {
        const payload = { configured: true, repo, latest: null, message: 'No published releases found yet.' };
        releaseCache.set(repo, { fetchedAt: Date.now(), payload });
        res.json(payload);
        return;
      }
      if (!ghRes.ok) {
        res.status(502).json({ error: `GitHub API returned HTTP ${ghRes.status}.` });
        return;
      }

      const data = (await ghRes.json()) as {
        tag_name?: string;
        name?: string;
        body?: string;
        html_url?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
      };

      const tag = String(data.tag_name ?? '').trim();
      const buildMatch = tag.match(/-b(\d+)$/i);
      const versionCode = buildMatch ? Number(buildMatch[1]) : null;
      const versionName = tag.replace(/^v/i, '').replace(/-b\d+$/i, '') || tag;
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const apkAsset =
        assets.find((a) => typeof a.name === 'string' && /^ByteAI-.*\.apk$/i.test(a.name)) ??
        assets.find((a) => typeof a.name === 'string' && /\.apk$/i.test(a.name)) ??
        null;

      const payload = {
        configured: true,
        repo,
        latest: {
          tag,
          name: data.name || tag,
          versionName,
          versionCode,
          htmlUrl: data.html_url || `https://github.com/${repo}/releases`,
          apkUrl: apkAsset?.browser_download_url ?? null,
          apkName: apkAsset?.name ?? null,
          apkSizeBytes: apkAsset?.size ?? null,
          notes: typeof data.body === 'string' ? data.body.slice(0, 800) : '',
          publishedAt: data.published_at ?? null,
        },
      };
      releaseCache.set(repo, { fetchedAt: Date.now(), payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not check for updates right now.',
      });
    }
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
    const hmrDisabled =
      process.env.DISABLE_HMR === 'true' || Boolean(process.env.CONTROL_PLANE_PORT);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : true,
        ...(hmrDisabled ? { ws: false } : {}),
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    if (hmrDisabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) return next();
          const code = transformed.code
            .replaceAll('await wsTransport.connect(handlers);', 'return;')
            .replaceAll('await wsTransport.disconnect();', 'return;')
            .replaceAll('wsTransport.send(data);', 'return;');
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.send(code);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(staticGzipMiddleware);
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '7d',
          setHeaders: (res, filePath) => {
            const normalized = filePath.replace(/\\/g, '/');
            if (
              normalized.endsWith('/index.html') ||
              normalized.endsWith('/sw.js') ||
              normalized.endsWith('/registerSW.js') ||
              normalized.endsWith('/manifest.webmanifest')
            ) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
              if (normalized.endsWith('/manifest.webmanifest')) {
                res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
              }
            } else if (normalized.includes('/assets/') && !normalized.includes('/assets/aistudio/')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(png|jpe?g|webp|gif|ico|svg|woff2?)$/i.test(normalized)) {
              res.setHeader('Cache-Control', 'public, max-age=604800');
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
