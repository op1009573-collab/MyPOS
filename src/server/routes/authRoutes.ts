import { Router } from 'express';
import { eq, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { ensureCoreRbacAndSettings, getUserCount } from '../../db/seed.ts';
import { authSessions, roles, users } from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  authenticateRequest,
  createSessionToken,
  hashPassword,
  loadAuthenticatedUser,
  logActivity,
  verifyPassword,
  type AuthRequest,
} from '../auth.ts';

export const authRouter = Router();

authRouter.get('/bootstrap-status', async (_req, res) => {
  try {
    const totalUsers = await getUserCount();
    res.json({ initialized: totalUsers > 0, totalUsers });
  } catch (error) {
    console.error('Bootstrap status error:', error);
    res.status(500).json({ error: 'Unable to check system initialization status.' });
  }
});

authRouter.post('/setup-admin', async (req, res) => {
  try {
    const totalUsers = await getUserCount();
    if (totalUsers > 0) {
      res.status(403).json({
        error: 'System already initialized. Only the System Administrator can create or approve accounts.',
      });
      return;
    }

    const fullName = String(req.body?.fullName ?? '').trim();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!fullName || !username || !email || password.length < 8) {
      res.status(400).json({
        error: 'Full name, username, email, and a password of at least 8 characters are required.',
      });
      return;
    }

    const roleIdBySlug = await ensureCoreRbacAndSettings();
    const [adminUser] = await db
      .insert(users)
      .values({
        username,
        email,
        fullName,
        phone: '',
        passwordHash: hashPassword(password),
        roleId: roleIdBySlug['admin'],
        accountStatus: 'Active',
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning();

    const token = await createSessionToken(adminUser.id);
    const authUser = await loadAuthenticatedUser(adminUser.id);

    await logActivity({
      userId: adminUser.id,
      actorName: adminUser.fullName,
      actorRole: 'System Administrator',
      action: 'SYSTEM_INITIALIZED',
      module: 'Authentication',
      details: `Initialized clean No Choice Food Hub Management System with System Administrator (${adminUser.username}).`,
      targetType: 'user',
      targetId: adminUser.id,
    });

    res.status(201).json({ token, user: authUser });
  } catch (error) {
    console.error('Setup admin failed:', error);
    res.status(500).json({ error: 'Failed to initialize administrator account.' });
  }
});

// Public staff/manager account registration request -> enters Pending approval queue
authRouter.post('/request-account', async (req, res) => {
  try {
    const totalUsers = await getUserCount();
    if (totalUsers === 0) {
      res.status(400).json({
        error: 'System Administrator must be initialized before staff can request accounts.',
      });
      return;
    }

    const fullName = String(req.body?.fullName ?? '').trim();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phone = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const roleSlug = String(req.body?.roleSlug ?? '').trim().toLowerCase();

    if (!fullName || !username || !email || password.length < 8) {
      res.status(400).json({
        error: 'Full name, username, email, and password (min 8 chars) are required.',
      });
      return;
    }

    // Strictly block public registration of System Administrator accounts
    if (!['manager', 'cashier'].includes(roleSlug)) {
      res.status(403).json({
        error: 'Public registration is restricted to Manager or Cashier positions.',
      });
      return;
    }

    const roleIdBySlug = await ensureCoreRbacAndSettings();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.username, username), eq(users.email, email)))
      .limit(1);

    if (existing[0]) {
      res.status(409).json({ error: 'An account with that username or email already exists.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        fullName,
        username,
        email,
        phone,
        passwordHash: hashPassword(password),
        roleId: roleIdBySlug[roleSlug],
        accountStatus: 'Pending',
        isActive: false,
      })
      .returning();

    await logActivity({
      userId: created.id,
      actorName: created.fullName,
      actorRole: roleSlug,
      action: 'ACCOUNT_REQUESTED',
      module: 'User Management',
      details: `${fullName} (@${username}) submitted a pending account request for role "${roleSlug}".`,
      targetType: 'user',
      targetId: created.id,
    });

    res.status(201).json({
      success: true,
      message: 'Account request submitted. You can sign in once the System Administrator approves your account.',
    });
  } catch (error) {
    console.error('Request account error:', error);
    res.status(500).json({ error: 'Failed to submit account request.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }

    const found = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        passwordHash: users.passwordHash,
        accountStatus: users.accountStatus,
        isActive: users.isActive,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(or(eq(users.username, identifier), eq(users.email, identifier)))
      .limit(1);

    const candidate = found[0];
    if (!candidate || !verifyPassword(password, candidate.passwordHash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (candidate.accountStatus === 'Pending') {
      res.status(403).json({
        error: 'Your account is pending approval by the System Administrator.',
      });
      return;
    }

    if (!candidate.isActive || candidate.accountStatus === 'Deactivated') {
      res.status(403).json({
        error: 'This employee account is deactivated. Please contact the System Administrator.',
      });
      return;
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, candidate.id));

    const token = await createSessionToken(candidate.id);
    const authUser = await loadAuthenticatedUser(candidate.id);

    await logActivity({
      userId: candidate.id,
      actorName: candidate.fullName,
      actorRole: candidate.roleName,
      action: 'LOGIN',
      module: 'Authentication',
      details: `${candidate.fullName} signed in with employee credentials.`,
      targetType: 'user',
      targetId: candidate.id,
    });

    res.json({ token, user: authUser });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

authRouter.post('/google', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken ?? '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Google ID token is required.' });
      return;
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email ?? '').toLowerCase();
    const displayName = decoded.name || email.split('@')[0] || 'Administrator';
    if (!email) {
      res.status(400).json({ error: 'Google account must provide an email address.' });
      return;
    }

    const roleIdBySlug = await ensureCoreRbacAndSettings();
    const totalUsers = await getUserCount();

    let userRecord = (
      await db
        .select()
        .from(users)
        .where(or(eq(users.uid, decoded.uid), eq(users.email, email)))
        .limit(1)
    )[0];

    if (!userRecord) {
      if (totalUsers === 0) {
        const baseUsername = email.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'sysadmin';
        const [created] = await db
          .insert(users)
          .values({
            uid: decoded.uid,
            username: baseUsername,
            email,
            fullName: displayName,
            phone: '',
            roleId: roleIdBySlug['admin'],
            accountStatus: 'Active',
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning();
        userRecord = created;
      } else {
        res.status(403).json({
          error: 'This Google account is not registered. Request a staff account or ask the System Administrator to create your account.',
        });
        return;
      }
    } else {
      if (userRecord.accountStatus === 'Pending') {
        res.status(403).json({
          error: 'Your account is pending approval by the System Administrator.',
        });
        return;
      }
      if (!userRecord.isActive || userRecord.accountStatus === 'Deactivated') {
        res.status(403).json({
          error: 'Your employee account is deactivated. Contact the System Administrator.',
        });
        return;
      }
      await db
        .update(users)
        .set({ uid: decoded.uid, lastLoginAt: new Date(), updatedAt: new Date() })
        .where(eq(users.id, userRecord.id));
    }

    const authUser = await loadAuthenticatedUser(userRecord.id);
    if (!authUser) {
      res.status(500).json({ error: 'Failed to load user profile.' });
      return;
    }

    await logActivity({
      userId: authUser.id,
      actorName: authUser.fullName,
      actorRole: authUser.roleName,
      action: 'LOGIN_GOOGLE',
      module: 'Authentication',
      details: `${authUser.fullName} signed in via Google authentication.`,
      targetType: 'user',
      targetId: authUser.id,
    });

    res.json({ user: authUser });
  } catch (error) {
    console.error('Google sign-in error:', error);
    res.status(401).json({ error: 'Google sign-in verification failed.' });
  }
});

authRouter.post('/logout', authenticateRequest, async (req: AuthRequest, res) => {
  try {
    if (req.sessionTokenHash) {
      await db.delete(authSessions).where(eq(authSessions.tokenHash, req.sessionTokenHash));
    }
    if (req.authUser) {
      await logActivity({
        userId: req.authUser.id,
        actorName: req.authUser.fullName,
        actorRole: req.authUser.roleName,
        action: 'LOGOUT',
        module: 'Authentication',
        details: `${req.authUser.fullName} signed out of the system.`,
        targetType: 'user',
        targetId: req.authUser.id,
      });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ error: 'Failed to sign out cleanly.' });
  }
});

authRouter.get('/me', authenticateRequest, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

authRouter.post('/change-password', authenticateRequest, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const rows = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    const dbUser = rows[0];
    if (!dbUser) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (dbUser.passwordHash && !verifyPassword(currentPassword, dbUser.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    await logActivity({
      userId: user.id,
      actorName: user.fullName,
      actorRole: user.roleName,
      action: 'PASSWORD_CHANGED',
      module: 'Authentication',
      details: `${user.fullName} updated their account password.`,
      targetType: 'user',
      targetId: user.id,
    });

    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Password change error:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});
