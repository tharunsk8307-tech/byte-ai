import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { getOrCreateUser, toSafeUser } from '../db/queries.ts';
import { isLocalSessionToken, verifySessionToken } from '../server/session.ts';

export interface DbUserRecord {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
  plan: string;
  memoryEnabled: boolean;
  defaultModel: string;
  defaultThinkingLevel: string;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUserRecord;
  resolvedWorkspaceId?: number | null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
    return;
  }

  try {
    if (isLocalSessionToken(token)) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
        return;
      }
      const [found] = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.userId))
        .limit(1);
      if (!found || found.uid !== payload.uid) {
        res.status(401).json({ error: 'Unauthorized: Account not found' });
        return;
      }
      req.dbUser = toSafeUser(found);
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email ?? '',
      decoded.name ?? decoded.email?.split('@')[0] ?? 'User',
      decoded.picture ?? null,
    );
    req.dbUser = toSafeUser(dbUser);
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.dbUser || req.dbUser.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Administrator access required' });
    return;
  }
  next();
};
