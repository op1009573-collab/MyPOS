import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activityLogs,
  authSessions,
  permissions,
  rolePermissions,
  roles,
  userPermissions,
  users,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

export type AccessLevel = 'yes' | 'no' | 'restricted' | 'personal_only';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  roleId: number;
  roleSlug: 'admin' | 'manager' | 'cashier';
  roleName: string;
  accountStatus: 'Pending' | 'Active' | 'Deactivated';
  isActive: boolean;
  effectivePermissions: Record<string, AccessLevel>;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSessionToken(userId: number): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.insert(authSessions).values({
    tokenHash,
    userId,
    expiresAt,
  });
  return rawToken;
}

export async function computeEffectivePermissions(
  userId: number,
  roleId: number,
  roleSlug: string,
): Promise<Record<string, AccessLevel>> {
  const allPerms = await db.select().from(permissions);
  const roleRows = await db
    .select()
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  const userRows = await db
    .select()
    .from(userPermissions)
    .where(eq(userPermissions.userId, userId));

  const roleMap = new Map<number, AccessLevel>();
  for (const r of roleRows) {
    roleMap.set(r.permissionId, r.accessLevel as AccessLevel);
  }

  const userMap = new Map<number, boolean>();
  for (const u of userRows) {
    userMap.set(u.permissionId, u.isGranted);
  }

  const effective: Record<string, AccessLevel> = {};
  for (const perm of allPerms) {
    if (roleSlug === 'admin') {
      effective[perm.code] = 'yes';
      continue;
    }
    if (userMap.has(perm.id)) {
      const granted = userMap.get(perm.id);
      if (granted === true) {
        effective[perm.code] = 'yes';
      } else {
        const base = roleMap.get(perm.id) ?? 'no';
        effective[perm.code] = base === 'restricted' ? 'restricted' : 'no';
      }
    } else {
      effective[perm.code] = roleMap.get(perm.id) ?? 'no';
    }
  }
  return effective;
}

export async function loadAuthenticatedUser(userId: number): Promise<AuthenticatedUser | null> {
  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      username: users.username,
      email: users.email,
      fullName: users.fullName,
      phone: users.phone,
      roleId: users.roleId,
      roleSlug: roles.slug,
      roleName: roles.name,
      accountStatus: users.accountStatus,
      isActive: users.isActive,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const effectivePermissions = await computeEffectivePermissions(
    row.id,
    row.roleId,
    row.roleSlug,
  );

  return {
    id: row.id,
    uid: row.uid,
    username: row.username,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    roleId: row.roleId,
    roleSlug: row.roleSlug as AuthenticatedUser['roleSlug'],
    roleName: row.roleName,
    accountStatus: row.accountStatus as AuthenticatedUser['accountStatus'],
    isActive: row.isActive,
    effectivePermissions,
  };
}

export async function authenticateRequest(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  try {
    const tokenHash = hashSessionToken(token);
    const sessionRows = await db
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, new Date())))
      .limit(1);

    if (sessionRows.length > 0) {
      const authUser = await loadAuthenticatedUser(sessionRows[0].userId);
      if (!authUser) {
        res.status(401).json({ error: 'User account not found.' });
        return;
      }
      if (authUser.accountStatus === 'Pending') {
        res.status(403).json({
          error: 'Your account is pending System Administrator approval.',
        });
        return;
      }
      if (!authUser.isActive || authUser.accountStatus === 'Deactivated') {
        res.status(403).json({
          error: 'Your account has been deactivated. Contact the System Administrator.',
        });
        return;
      }
      req.authUser = authUser;
      req.sessionTokenHash = tokenHash;
      next();
      return;
    }

    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email ?? '').toLowerCase();
    const byUid = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    let matchedUserId = byUid[0]?.id;
    if (!matchedUserId && email) {
      const byEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (byEmail[0]) {
        matchedUserId = byEmail[0].id;
        await db
          .update(users)
          .set({ uid: decoded.uid, updatedAt: new Date() })
          .where(eq(users.id, matchedUserId));
      }
    }

    if (!matchedUserId) {
      res.status(403).json({
        error: 'Your Google account is not registered as an employee. Ask the System Administrator to approve or provision your account.',
      });
      return;
    }

    const authUser = await loadAuthenticatedUser(matchedUserId);
    if (!authUser) {
      res.status(401).json({ error: 'User account not found.' });
      return;
    }
    if (authUser.accountStatus === 'Pending') {
      res.status(403).json({
        error: 'Your account is pending System Administrator approval.',
      });
      return;
    }
    if (!authUser.isActive || authUser.accountStatus === 'Deactivated') {
      res.status(403).json({
        error: 'Your account has been deactivated. Contact the System Administrator.',
      });
      return;
    }
    req.authUser = authUser;
    next();
  } catch (error) {
    console.error('Authentication failure:', error);
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
  }
}

export function requirePermission(
  permissionCode: string,
  options: { allowPersonalOnly?: boolean } = {},
) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (user.roleSlug === 'admin') {
      next();
      return;
    }

    const access = user.effectivePermissions[permissionCode] ?? 'no';
    if (access === 'yes') {
      next();
      return;
    }
    if (options.allowPersonalOnly && access === 'personal_only') {
      next();
      return;
    }

    res.status(403).json({
      error: `Access denied for "${permissionCode}". Administrator approval is required.`,
      code: 'PERMISSION_REQUIRED',
      permissionCode,
      accessLevel: access,
    });
  };
}

export async function logActivity(params: {
  userId?: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  module: string;
  details: string;
  targetType?: string;
  targetId?: string | number;
}): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      userId: params.userId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.action,
      module: params.module,
      details: params.details,
      targetType: params.targetType ?? '',
      targetId: params.targetId !== undefined ? String(params.targetId) : '',
    });
  } catch (error) {
    console.error('Failed to record activity log:', error);
  }
}
