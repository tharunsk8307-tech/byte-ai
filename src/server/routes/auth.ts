import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { and, eq, gt, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { users } from '../../db/schema.ts';
import { logAudit, toSafeUser } from '../../db/queries.ts';
import { hashPassword, hashResetToken, signSessionToken, verifyPassword } from '../session.ts';
import { rateLimit } from '../security.ts';

const router = Router();
router.use(rateLimit(25, 60_000));

const INITIAL_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tharunsk8307@gmail.com').toLowerCase();

const registerSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters.')
      .max(30, 'Username must be 30 characters or fewer.')
      .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens.'),
    email: z.string().trim().email('Please enter a valid email address.').max(160),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password is too long.'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email address.').max(160),
  password: z.string().min(1, 'Enter your password.').max(128),
});

const forgotSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email address.').max(160),
});

const resetSchema = z
  .object({
    token: z.string().trim().min(16, 'Invalid reset token.').max(256),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password is too long.'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || 'Invalid registration details.';
    res.status(400).json({ error: firstMsg });
    return;
  }

  const username = parsed.data.username.toLowerCase();
  const email = parsed.data.email.toLowerCase();

  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.username, username), eq(users.email, email)))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with that username or email already exists.' });
      return;
    }

    const totalUsersResult = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const isFirstUser = (totalUsersResult[0]?.count ?? 0) === 0;
    const role = email === INITIAL_ADMIN_EMAIL || isFirstUser ? 'admin' : 'user';
    const uid = `local_${crypto.randomUUID()}`;
    const passwordHash = hashPassword(parsed.data.password);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        username,
        email,
        passwordHash,
        displayName: parsed.data.username,
        role,
        plan: role === 'admin' ? 'enterprise' : 'free',
        lastLoginAt: new Date(),
      })
      .returning();

    await logAudit(created.id, 'user.register', 'users', String(created.id), {
      method: 'password',
      role: created.role,
    });

    const token = signSessionToken({
      uid: created.uid,
      userId: created.id,
      email: created.email,
    });

    res.status(201).json({ token, user: toSafeUser(created) });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Could not create your account. Please try again.' });
  }
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || 'Enter your credentials.';
    res.status(400).json({ error: firstMsg });
    return;
  }

  const identifier = parsed.data.identifier.toLowerCase();

  try {
    const [found] = await db
      .select()
      .from(users)
      .where(or(eq(users.username, identifier), eq(users.email, identifier)))
      .limit(1);

    if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, found.id))
      .returning();

    await logAudit(found.id, 'user.login', 'users', String(found.id), { method: 'password' });

    const token = signSessionToken({
      uid: updated.uid,
      userId: updated.id,
      email: updated.email,
    });

    res.json({ token, user: toSafeUser(updated) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Could not sign in right now. Please try again.' });
  }
});

router.post('/forgot-password', async (req, res) => {
  const parsed = forgotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter your username or email.' });
    return;
  }

  const identifier = parsed.data.identifier.toLowerCase();
  const genericMessage =
    'If an account matches that username or email, password reset instructions have been prepared.';

  try {
    const [found] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(or(eq(users.username, identifier), eq(users.email, identifier)))
      .limit(1);

    if (found && found.passwordHash) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await db
        .update(users)
        .set({
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, found.id));

      await logAudit(found.id, 'user.password_reset_requested', 'users', String(found.id));
    }

    res.json({
      ok: true,
      message: genericMessage,
      emailDeliveryConfigured: Boolean(process.env.SMTP_HOST?.trim()),
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Could not process your reset request right now.' });
  }
});

router.post('/reset-password', async (req, res) => {
  const parsed = resetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset details.' });
    return;
  }

  try {
    const tokenHash = hashResetToken(parsed.data.token);
    const [found] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.resetTokenHash, tokenHash),
          gt(users.resetTokenExpiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!found) {
      res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.password),
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, found.id));

    await logAudit(found.id, 'user.password_reset_completed', 'users', String(found.id));

    res.json({ ok: true, message: 'Your password has been updated. You can sign in now.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Could not reset your password. Please try again.' });
  }
});

export default router;
