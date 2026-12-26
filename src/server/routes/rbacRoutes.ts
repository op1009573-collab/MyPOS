import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  activityLogs,
  authSessions,
  permissionRequests,
  permissions,
  rolePermissions,
  roles,
  userPermissions,
  users,
} from '../../db/schema.ts';
import {
  authenticateRequest,
  computeEffectivePermissions,
  hashPassword,
  logActivity,
  requirePermission,
  type AccessLevel,
  type AuthRequest,
} from '../auth.ts';

export const rbacRouter = Router();

rbacRouter.use(authenticateRequest);

rbacRouter.get('/roles', async (_req, res) => {
  try {
    const allRoles = await db.select().from(roles).orderBy(roles.id);
    res.json({ roles: allRoles });
  } catch (error) {
    console.error('List roles error:', error);
    res.status(500).json({ error: 'Failed to load roles.' });
  }
});

// Read-only Employee Monitoring list (Admin & Manager)
rbacRouter.get('/employees/monitoring', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (
      user.roleSlug !== 'admin' &&
      user.roleSlug !== 'manager' &&
      user.effectivePermissions['manage_employees'] !== 'yes'
    ) {
      res.status(403).json({
        error: 'Access denied to employee monitoring.',
        code: 'PERMISSION_REQUIRED',
        permissionCode: 'manage_employees',
      });
      return;
    }

    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        accountStatus: users.accountStatus,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        roleId: roles.id,
        roleSlug: roles.slug,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(users.id);

    res.json({ employees: rows });
  } catch (error) {
    console.error('Employee monitoring error:', error);
    res.status(500).json({ error: 'Failed to fetch employee monitoring summary.' });
  }
});

// Full Employee Management
rbacRouter.get('/users', requirePermission('manage_employees'), async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        phone: users.phone,
        accountStatus: users.accountStatus,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        roleId: roles.id,
        roleSlug: roles.slug,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(users.id);

    res.json({ users: rows });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Failed to load employees.' });
  }
});

rbacRouter.post('/users', requirePermission('manage_employees'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const fullName = String(req.body?.fullName ?? '').trim();
    const username = String(req.body?.username ?? '').trim().toLowerCase();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const phone = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const roleSlug = String(req.body?.roleSlug ?? '').trim().toLowerCase();
    const initialStatus = req.body?.accountStatus === 'Pending' ? 'Pending' : 'Active';

    if (!fullName || !username || !email || !roleSlug) {
      res.status(400).json({ error: 'Full name, username, email, and role are required.' });
      return;
    }

    if (password.length < 8) {
      res.status(400).json({ error: 'Initial password must be at least 8 characters.' });
      return;
    }

    if (roleSlug === 'admin' && actor.roleSlug !== 'admin') {
      res.status(403).json({ error: 'Only a System Administrator can assign the Administrator role.' });
      return;
    }

    const roleRows = await db.select().from(roles).where(eq(roles.slug, roleSlug)).limit(1);
    if (!roleRows[0]) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);
    const existingEmail = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing[0] || existingEmail[0]) {
      res.status(409).json({ error: 'An employee with that username or email already exists.' });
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
        roleId: roleRows[0].id,
        accountStatus: initialStatus,
        isActive: initialStatus === 'Active',
      })
      .returning();

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'CREATE_EMPLOYEE',
      module: 'User Management',
      details: `Created ${initialStatus} account for ${fullName} (@${username}) as ${roleRows[0].name}.`,
      targetType: 'user',
      targetId: created.id,
    });

    res.status(201).json({
      user: {
        id: created.id,
        username: created.username,
        email: created.email,
        fullName: created.fullName,
        phone: created.phone,
        accountStatus: created.accountStatus,
        isActive: created.isActive,
        roleId: roleRows[0].id,
        roleSlug: roleRows[0].slug,
        roleName: roleRows[0].name,
      },
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Failed to create employee account.' });
  }
});

// Approve a Pending Account (staff or manager)
rbacRouter.post(
  '/users/:id/approve',
  requirePermission('manage_employees'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const targetId = Number(req.params.id);
      if (!Number.isFinite(targetId)) {
        res.status(400).json({ error: 'Invalid user ID.' });
        return;
      }

      const rows = await db
        .select({
          id: users.id,
          fullName: users.fullName,
          username: users.username,
          roleSlug: roles.slug,
          roleId: users.roleId,
        })
        .from(users)
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(users.id, targetId))
        .limit(1);

      const target = rows[0];
      if (!target) {
        res.status(404).json({ error: 'Employee account not found.' });
        return;
      }

      let nextRoleId = target.roleId;
      let nextRoleName = target.roleSlug;
      if (req.body?.roleSlug) {
        const requestedSlug = String(req.body.roleSlug).trim().toLowerCase();
        if (requestedSlug === 'admin' && actor.roleSlug !== 'admin') {
          res.status(403).json({ error: 'Only System Administrators can assign the Administrator role.' });
          return;
        }
        const [roleRow] = await db
          .select()
          .from(roles)
          .where(eq(roles.slug, requestedSlug))
          .limit(1);
        if (roleRow) {
          nextRoleId = roleRow.id;
          nextRoleName = roleRow.name;
        }
      }

      await db
        .update(users)
        .set({
          roleId: nextRoleId,
          accountStatus: 'Active',
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetId));

      await logActivity({
        userId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.roleName,
        action: 'APPROVE_ACCOUNT',
        module: 'User Management',
        details: `Approved pending account for ${target.fullName} (@${target.username}) as ${nextRoleName}.`,
        targetType: 'user',
        targetId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Approve account error:', error);
      res.status(500).json({ error: 'Failed to approve pending account.' });
    }
  },
);

// Delete an employee / manager / pending account
rbacRouter.delete('/users/:id', requirePermission('manage_employees'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    if (targetId === actor.id) {
      res.status(400).json({ error: 'You cannot delete your own active account.' });
      return;
    }

    const rows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        username: users.username,
        roleSlug: roles.slug,
        accountStatus: users.accountStatus,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, targetId))
      .limit(1);

    const target = rows[0];
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    if (target.roleSlug === 'admin' && actor.roleSlug !== 'admin') {
      res.status(403).json({ error: 'Only a System Administrator can delete an Administrator account.' });
      return;
    }

    await db.delete(users).where(eq(users.id, targetId));

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: target.accountStatus === 'Pending' ? 'REJECT_PENDING_ACCOUNT' : 'DELETE_EMPLOYEE',
      module: 'User Management',
      details: `Deleted ${target.accountStatus.toLowerCase()} account "${target.fullName}" (@${target.username}).`,
      targetType: 'user',
      targetId,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Failed to delete employee account.' });
  }
});

rbacRouter.patch('/users/:id', requirePermission('manage_employees'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const existingRows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        roleId: users.roleId,
        roleSlug: roles.slug,
        isActive: users.isActive,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, targetId))
      .limit(1);

    const target = existingRows[0];
    if (!target) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    const detailsParts: string[] = [];

    if (req.body?.fullName !== undefined) {
      const fullName = String(req.body.fullName).trim();
      if (!fullName) {
        res.status(400).json({ error: 'Full name cannot be empty.' });
        return;
      }
      updates.fullName = fullName;
      detailsParts.push(`name -> ${fullName}`);
    }

    if (req.body?.email !== undefined) {
      updates.email = String(req.body.email).trim().toLowerCase();
      detailsParts.push(`email updated`);
    }

    if (req.body?.phone !== undefined) {
      updates.phone = String(req.body.phone).trim();
    }

    if (req.body?.roleSlug !== undefined) {
      const nextSlug = String(req.body.roleSlug).trim().toLowerCase();
      if (actor.roleSlug !== 'admin' && (nextSlug === 'admin' || target.roleSlug === 'admin')) {
        res.status(403).json({ error: 'Only System Administrators can modify administrator roles.' });
        return;
      }
      if (target.id === actor.id && nextSlug !== actor.roleSlug) {
        res.status(400).json({ error: 'You cannot demote your own active administrator role.' });
        return;
      }
      const nextRole = await db.select().from(roles).where(eq(roles.slug, nextSlug)).limit(1);
      if (!nextRole[0]) {
        res.status(400).json({ error: 'Invalid role selected.' });
        return;
      }
      updates.roleId = nextRole[0].id;
      detailsParts.push(`role -> ${nextRole[0].name}`);
    }

    if (req.body?.isActive !== undefined) {
      const nextActive = Boolean(req.body.isActive);
      if (target.id === actor.id && !nextActive) {
        res.status(400).json({ error: 'You cannot deactivate your own active account.' });
        return;
      }
      updates.isActive = nextActive;
      updates.accountStatus = nextActive ? 'Active' : 'Deactivated';
      detailsParts.push(nextActive ? 'account activated' : 'account deactivated');
      if (!nextActive) {
        await db.delete(authSessions).where(eq(authSessions.userId, target.id));
      }
    }

    await db.update(users).set(updates).where(eq(users.id, targetId));

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'UPDATE_EMPLOYEE',
      module: 'User Management',
      details: `Updated ${target.fullName}: ${detailsParts.join(', ') || 'profile details'}.`,
      targetType: 'user',
      targetId,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Failed to update employee.' });
  }
});

rbacRouter.post(
  '/users/:id/reset-password',
  requirePermission('manage_employees'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const targetId = Number(req.params.id);
      const newPassword = String(req.body?.newPassword ?? '');

      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Reset password must be at least 8 characters.' });
        return;
      }

      const found = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!found[0]) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }

      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(users.id, targetId));

      await db.delete(authSessions).where(eq(authSessions.userId, targetId));

      await logActivity({
        userId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.roleName,
        action: 'RESET_PASSWORD',
        module: 'User Management',
        details: `Reset password for ${found[0].fullName} (${found[0].username}).`,
        targetType: 'user',
        targetId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ error: 'Failed to reset employee password.' });
    }
  },
);

rbacRouter.get('/permissions/catalog', async (_req, res) => {
  try {
    const allPerms = await db.select().from(permissions).orderBy(permissions.id);
    res.json({ permissions: allPerms });
  } catch (error) {
    console.error('Permission catalog error:', error);
    res.status(500).json({ error: 'Failed to load permission catalog.' });
  }
});

rbacRouter.get('/permissions/management', requirePermission('manage_permissions'), async (_req, res) => {
  try {
    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allPerms = await db.select().from(permissions).orderBy(permissions.id);
    const matrixRows = await db.select().from(rolePermissions);

    const allUsers = await db
      .select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        email: users.email,
        accountStatus: users.accountStatus,
        isActive: users.isActive,
        roleId: roles.id,
        roleSlug: roles.slug,
        roleName: roles.name,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(users.id);

    const overrides = await db.select().from(userPermissions);

    const employeesWithEffective = await Promise.all(
      allUsers.map(async (u) => ({
        ...u,
        effectivePermissions: await computeEffectivePermissions(u.id, u.roleId, u.roleSlug),
        overrides: overrides.filter((o) => o.userId === u.id),
      })),
    );

    res.json({
      roles: allRoles,
      permissions: allPerms,
      roleMatrix: matrixRows,
      employees: employeesWithEffective,
    });
  } catch (error) {
    console.error('Permission management fetch error:', error);
    res.status(500).json({ error: 'Failed to load permission management data.' });
  }
});

rbacRouter.put('/permissions/role-matrix', requirePermission('manage_permissions'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const roleId = Number(req.body?.roleId);
    const permissionId = Number(req.body?.permissionId);
    const accessLevel = String(req.body?.accessLevel ?? '') as AccessLevel;

    if (!['yes', 'no', 'restricted', 'personal_only'].includes(accessLevel)) {
      res.status(400).json({ error: 'Invalid access level.' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    const [permRow] = await db.select().from(permissions).where(eq(permissions.id, permissionId)).limit(1);
    if (!roleRow || !permRow) {
      res.status(404).json({ error: 'Role or permission not found.' });
      return;
    }
    if (roleRow.slug === 'admin') {
      res.status(400).json({ error: 'System Administrator must retain full system permissions.' });
      return;
    }

    await db
      .insert(rolePermissions)
      .values({ roleId, permissionId, accessLevel })
      .onConflictDoUpdate({
        target: [rolePermissions.roleId, rolePermissions.permissionId],
        set: { accessLevel },
      });

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: 'UPDATE_ROLE_MATRIX',
      module: 'Permission Management',
      details: `Set default matrix for ${roleRow.name} -> ${permRow.name} to "${accessLevel}".`,
      targetType: 'role_permission',
      targetId: `${roleId}:${permissionId}`,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Update role matrix error:', error);
    res.status(500).json({ error: 'Failed to update role permission matrix.' });
  }
});

rbacRouter.put('/permissions/user/:userId', requirePermission('manage_permissions'), async (req: AuthRequest, res) => {
  try {
    const actor = req.authUser!;
    const targetUserId = Number(req.params.userId);
    const permissionId = Number(req.body?.permissionId);
    const mode = String(req.body?.mode ?? '');

    const targetUsers = await db
      .select({ id: users.id, fullName: users.fullName, roleSlug: roles.slug })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, targetUserId))
      .limit(1);
    const targetUser = targetUsers[0];
    const [perm] = await db.select().from(permissions).where(eq(permissions.id, permissionId)).limit(1);

    if (!targetUser || !perm) {
      res.status(404).json({ error: 'Employee or permission not found.' });
      return;
    }
    if (targetUser.roleSlug === 'admin') {
      res.status(400).json({ error: 'System Administrator permissions cannot be restricted.' });
      return;
    }

    if (mode === 'reset') {
      await db
        .delete(userPermissions)
        .where(and(eq(userPermissions.userId, targetUserId), eq(userPermissions.permissionId, permissionId)));
    } else if (mode === 'grant' || mode === 'revoke') {
      const isGranted = mode === 'grant';
      await db
        .insert(userPermissions)
        .values({
          userId: targetUserId,
          permissionId,
          isGranted,
          grantedBy: actor.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userPermissions.userId, userPermissions.permissionId],
          set: { isGranted, grantedBy: actor.id, updatedAt: new Date() },
        });

      if (!isGranted) {
        await db
          .update(permissionRequests)
          .set({
            status: 'Revoked',
            reviewedBy: actor.id,
            reviewedAt: new Date(),
            reviewNote: 'Permission revoked by System Administrator.',
          })
          .where(
            and(
              eq(permissionRequests.userId, targetUserId),
              eq(permissionRequests.permissionId, permissionId),
              eq(permissionRequests.status, 'Approved'),
            ),
          );
      }
    } else {
      res.status(400).json({ error: 'Invalid mode. Use grant, revoke, or reset.' });
      return;
    }

    await logActivity({
      userId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.roleName,
      action: mode === 'grant' ? 'GRANT_PERMISSION' : mode === 'revoke' ? 'REVOKE_PERMISSION' : 'RESET_PERMISSION',
      module: 'Permission Management',
      details: `${mode.toUpperCase()} permission "${perm.name}" for ${targetUser.fullName}.`,
      targetType: 'user_permission',
      targetId: `${targetUserId}:${permissionId}`,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Update user permission error:', error);
    res.status(500).json({ error: 'Failed to update employee permission.' });
  }
});

rbacRouter.get('/permission-requests', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const canManage = user.roleSlug === 'admin' || user.effectivePermissions['manage_permissions'] === 'yes';

    const rows = await db
      .select({
        id: permissionRequests.id,
        userId: permissionRequests.userId,
        employeeName: users.fullName,
        employeeUsername: users.username,
        roleName: roles.name,
        permissionId: permissions.id,
        permissionCode: permissions.code,
        permissionName: permissions.name,
        permissionCategory: permissions.category,
        reason: permissionRequests.reason,
        status: permissionRequests.status,
        reviewNote: permissionRequests.reviewNote,
        reviewedAt: permissionRequests.reviewedAt,
        createdAt: permissionRequests.createdAt,
      })
      .from(permissionRequests)
      .innerJoin(users, eq(permissionRequests.userId, users.id))
      .innerJoin(roles, eq(users.roleId, roles.id))
      .innerJoin(permissions, eq(permissionRequests.permissionId, permissions.id))
      .where(canManage ? undefined : eq(permissionRequests.userId, user.id))
      .orderBy(desc(permissionRequests.createdAt));

    res.json({ requests: rows });
  } catch (error) {
    console.error('List permission requests error:', error);
    res.status(500).json({ error: 'Failed to fetch permission requests.' });
  }
});

rbacRouter.post('/permission-requests', async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (user.roleSlug === 'admin') {
      res.status(400).json({ error: 'System Administrators already hold all permissions.' });
      return;
    }

    const permissionCode = String(req.body?.permissionCode ?? '').trim();
    const reason = String(req.body?.reason ?? '').trim();

    if (!permissionCode || reason.length < 5) {
      res.status(400).json({
        error: 'Please select a feature and provide a clear reason (at least 5 characters).',
      });
      return;
    }

    const [perm] = await db
      .select()
      .from(permissions)
      .where(eq(permissions.code, permissionCode))
      .limit(1);

    if (!perm) {
      res.status(404).json({ error: 'Requested permission does not exist.' });
      return;
    }

    if (user.effectivePermissions[permissionCode] === 'yes') {
      res.status(400).json({ error: 'You already have active access to this feature.' });
      return;
    }

    const existingPending = await db
      .select()
      .from(permissionRequests)
      .where(
        and(
          eq(permissionRequests.userId, user.id),
          eq(permissionRequests.permissionId, perm.id),
          eq(permissionRequests.status, 'Pending'),
        ),
      )
      .limit(1);

    if (existingPending[0]) {
      res.status(409).json({
        error: 'You already have a pending request for this permission awaiting Administrator review.',
      });
      return;
    }

    const [created] = await db
      .insert(permissionRequests)
      .values({
        userId: user.id,
        permissionId: perm.id,
        reason,
        status: 'Pending',
      })
      .returning();

    await logActivity({
      userId: user.id,
      actorName: user.fullName,
      actorRole: user.roleName,
      action: 'REQUEST_PERMISSION',
      module: 'Permission Requests',
      details: `${user.fullName} requested access to "${perm.name}". Reason: ${reason}`,
      targetType: 'permission_request',
      targetId: created.id,
    });

    res.status(201).json({ request: created });
  } catch (error) {
    console.error('Create permission request error:', error);
    res.status(500).json({ error: 'Failed to submit permission request.' });
  }
});

rbacRouter.post(
  '/permission-requests/:id/decide',
  requirePermission('manage_permissions'),
  async (req: AuthRequest, res) => {
    try {
      const actor = req.authUser!;
      const requestId = Number(req.params.id);
      const decision = String(req.body?.decision ?? '').trim();
      const reviewNote = String(req.body?.reviewNote ?? '').trim();

      if (!['Approved', 'Rejected', 'Revoked'].includes(decision)) {
        res.status(400).json({ error: 'Invalid decision. Must be Approved, Rejected, or Revoked.' });
        return;
      }

      const rows = await db
        .select({
          id: permissionRequests.id,
          userId: permissionRequests.userId,
          permissionId: permissionRequests.permissionId,
          employeeName: users.fullName,
          permName: permissions.name,
        })
        .from(permissionRequests)
        .innerJoin(users, eq(permissionRequests.userId, users.id))
        .innerJoin(permissions, eq(permissionRequests.permissionId, permissions.id))
        .where(eq(permissionRequests.id, requestId))
        .limit(1);

      const reqRow = rows[0];
      if (!reqRow) {
        res.status(404).json({ error: 'Permission request not found.' });
        return;
      }

      await db.transaction(async (tx) => {
        await tx
          .update(permissionRequests)
          .set({
            status: decision,
            reviewedBy: actor.id,
            reviewNote,
            reviewedAt: new Date(),
          })
          .where(eq(permissionRequests.id, requestId));

        if (decision === 'Approved') {
          await tx
            .insert(userPermissions)
            .values({
              userId: reqRow.userId,
              permissionId: reqRow.permissionId,
              isGranted: true,
              grantedBy: actor.id,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [userPermissions.userId, userPermissions.permissionId],
              set: { isGranted: true, grantedBy: actor.id, updatedAt: new Date() },
            });
        } else if (decision === 'Revoked') {
          await tx
            .insert(userPermissions)
            .values({
              userId: reqRow.userId,
              permissionId: reqRow.permissionId,
              isGranted: false,
              grantedBy: actor.id,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [userPermissions.userId, userPermissions.permissionId],
              set: { isGranted: false, grantedBy: actor.id, updatedAt: new Date() },
            });
        }
      });

      await logActivity({
        userId: actor.id,
        actorName: actor.fullName,
        actorRole: actor.roleName,
        action: `PERMISSION_${decision.toUpperCase()}`,
        module: 'Permission Approval',
        details: `${decision} request #${requestId} from ${reqRow.employeeName} for "${reqRow.permName}"${reviewNote ? ` (${reviewNote})` : ''}.`,
        targetType: 'permission_request',
        targetId: requestId,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Decide permission request error:', error);
      res.status(500).json({ error: 'Failed to process permission decision.' });
    }
  },
);

rbacRouter.get('/activity-logs', requirePermission('view_activity_logs'), async (req, res) => {
  try {
    const limitNum = Math.min(Number(req.query.limit ?? 150), 500);
    const logs = await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(limitNum);

    res.json({ logs });
  } catch (error) {
    console.error('Fetch activity logs error:', error);
    res.status(500).json({ error: 'Failed to load activity logs.' });
  }
});
