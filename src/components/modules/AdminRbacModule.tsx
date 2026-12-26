import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Edit2,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldOff,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, formatDateTime } from '../../lib/api.ts';
import type {
  AccessLevel,
  ActivityLogRecord,
  AuthUser,
  EmployeeRecord,
  PermissionRecord,
  PermissionRequestRecord,
  RoleRecord,
} from '../../types/index.ts';
import { RestrictedGate } from '../ui/RestrictedGate.tsx';

interface AdminRbacModuleProps {
  mode: 'users' | 'monitoring' | 'permissions' | 'approvals' | 'logs' | 'settings';
  user: AuthUser;
  onRefreshUser: () => Promise<void>;
  onPermissionRequested?: () => void;
}

export const AdminRbacModule: React.FC<AdminRbacModuleProps> = ({
  mode,
  user,
  onRefreshUser,
  onPermissionRequested,
}) => {
  const [loading, setLoading] = useState(true);
  const [restrictedError, setRestrictedError] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Data States
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<
    Array<{ id: number; roleId: number; permissionId: number; accessLevel: AccessLevel }>
  >([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [requests, setRequests] = useState<PermissionRequestRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});

  // User Create/Edit Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<EmployeeRecord | null>(null);
  const [uFullName, setUFullName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uRoleSlug, setURoleSlug] = useState('cashier');
  const [uAccountStatus, setUAccountStatus] = useState<'Active' | 'Pending'>('Active');
  const [uPassword, setUPassword] = useState('');
  const [accountFilter, setAccountFilter] = useState<'all' | 'Pending' | 'Active' | 'Deactivated'>('all');
  const [pendingRoles, setPendingRoles] = useState<Record<number, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRecord | null>(null);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<EmployeeRecord | null>(null);
  const [resetPass, setResetPass] = useState('');

  // Approval Decision Note
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [logSearch, setLogSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setRestrictedError(null);
    try {
      if (mode === 'users') {
        const [uRes, rRes] = await Promise.all([
          apiFetch<{ users: EmployeeRecord[] }>('/api/users'),
          apiFetch<{ roles: RoleRecord[] }>('/api/roles'),
        ]);
        setEmployees(uRes.users);
        setRoles(rRes.roles);
      } else if (mode === 'monitoring') {
        const res = await apiFetch<{ employees: EmployeeRecord[] }>('/api/employees/monitoring');
        setEmployees(res.employees);
      } else if (mode === 'permissions') {
        const res = await apiFetch<{
          roles: RoleRecord[];
          permissions: PermissionRecord[];
          roleMatrix: Array<{
            id: number;
            roleId: number;
            permissionId: number;
            accessLevel: AccessLevel;
          }>;
          employees: EmployeeRecord[];
        }>('/api/permissions/management');
        setRoles(res.roles);
        setPermissions(res.permissions);
        setRoleMatrix(res.roleMatrix);
        setEmployees(res.employees);
        if (!selectedEmployeeId && res.employees.length > 0) {
          const nonAdmin = res.employees.find((e) => e.roleSlug !== 'admin') ?? res.employees[0];
          setSelectedEmployeeId(nonAdmin.id);
        }
      } else if (mode === 'approvals') {
        const res = await apiFetch<{ requests: PermissionRequestRecord[] }>(
          '/api/permission-requests',
        );
        setRequests(res.requests);
      } else if (mode === 'logs') {
        const res = await apiFetch<{ logs: ActivityLogRecord[] }>('/api/activity-logs');
        setLogs(res.logs);
      } else if (mode === 'settings') {
        const res = await apiFetch<{ settings: Record<string, string> }>('/api/settings');
        setSettings(res.settings);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PERMISSION_REQUIRED') {
        setRestrictedError({
          code: err.permissionCode ?? mode,
          message: err.message,
        });
      } else {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to load data.',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  if (restrictedError) {
    return (
      <RestrictedGate
        permissionCode={restrictedError.code}
        featureTitle="Restricted Administrative Feature"
        description={restrictedError.message}
        onRequestSubmitted={onPermissionRequested}
      />
    );
  }

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  // 1. EMPLOYEE MONITORING (Manager Read-Only View)
  if (mode === 'monitoring') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 font-display">Employee Monitoring</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Read-only staff directory and recent login activity. Creating or modifying accounts
              requires Administrator approval.
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-5 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium">Contact</th>
                  <th className="px-5 py-3 font-medium">Account Status</th>
                  <th className="px-5 py-3 font-medium text-right">Last Sign-In</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{emp.fullName}</div>
                      <div className="text-xs font-mono text-slate-500">@{emp.username}</div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{emp.roleName}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {emp.email}
                      {emp.phone ? <span className="block text-slate-400">{emp.phone}</span> : null}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`text-xs font-semibold ${
                          emp.accountStatus === 'Active'
                            ? 'text-emerald-700'
                            : emp.accountStatus === 'Pending'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {emp.accountStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-500">
                      {formatDateTime(emp.lastLoginAt)}
                    </td>
                  </tr>
                ))}
                {employees.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                      No employee accounts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 2. USER MANAGEMENT (Admin / manage_employees)
  if (mode === 'users') {
    const pendingAccounts = employees.filter((e) => e.accountStatus === 'Pending');
    const activeCount = employees.filter((e) => e.accountStatus === 'Active').length;
    const deactivatedCount = employees.filter((e) => e.accountStatus === 'Deactivated').length;
    const filteredEmployees = employees.filter((e) =>
      accountFilter === 'all' ? true : e.accountStatus === accountFilter,
    );

    const openCreate = () => {
      setEditingUser(null);
      setUFullName('');
      setUUsername('');
      setUEmail('');
      setUPhone('');
      setURoleSlug('cashier');
      setUAccountStatus('Active');
      setUPassword('');
      setFeedback(null);
      setUserModalOpen(true);
    };

    const openEdit = (emp: EmployeeRecord) => {
      setEditingUser(emp);
      setUFullName(emp.fullName);
      setUUsername(emp.username);
      setUEmail(emp.email);
      setUPhone(emp.phone);
      setURoleSlug(emp.roleSlug);
      setUPassword('');
      setFeedback(null);
      setUserModalOpen(true);
    };

    const handleSaveUser = async (e: React.FormEvent) => {
      e.preventDefault();
      setSaving(true);
      setFeedback(null);
      try {
        if (editingUser) {
          await apiFetch(`/api/users/${editingUser.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              fullName: uFullName,
              email: uEmail,
              phone: uPhone,
              roleSlug: uRoleSlug,
            }),
          });
          setFeedback({ type: 'ok', text: `Updated employee ${uFullName}.` });
        } else {
          await apiFetch('/api/users', {
            method: 'POST',
            body: JSON.stringify({
              fullName: uFullName,
              username: uUsername,
              email: uEmail,
              phone: uPhone,
              roleSlug: uRoleSlug,
              accountStatus: uAccountStatus,
              password: uPassword,
            }),
          });
          setFeedback({
            type: 'ok',
            text: `Created ${uAccountStatus.toLowerCase()} account @${uUsername}.`,
          });
        }
        setUserModalOpen(false);
        await loadData();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to save employee.',
        });
      } finally {
        setSaving(false);
      }
    };

    const handleApprovePending = async (emp: EmployeeRecord) => {
      setSaving(true);
      setFeedback(null);
      try {
        const roleSlug = pendingRoles[emp.id] ?? emp.roleSlug;
        await apiFetch(`/api/users/${emp.id}/approve`, {
          method: 'POST',
          body: JSON.stringify({ roleSlug }),
        });
        setFeedback({
          type: 'ok',
          text: `Approved and activated account for ${emp.fullName} (@${emp.username}).`,
        });
        await loadData();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to approve account.',
        });
      } finally {
        setSaving(false);
      }
    };

    const handleConfirmDelete = async () => {
      if (!deleteTarget) return;
      setSaving(true);
      setFeedback(null);
      try {
        await apiFetch(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
        setFeedback({
          type: 'ok',
          text: `Deleted ${deleteTarget.accountStatus.toLowerCase()} account ${deleteTarget.fullName} (@${deleteTarget.username}).`,
        });
        setDeleteTarget(null);
        await loadData();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to delete account.',
        });
      } finally {
        setSaving(false);
      }
    };

    const handleToggleActive = async (emp: EmployeeRecord) => {
      try {
        await apiFetch(`/api/users/${emp.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: !emp.isActive }),
        });
        setFeedback({
          type: 'ok',
          text: `${emp.fullName} is now ${!emp.isActive ? 'Active' : 'Deactivated'}.`,
        });
        await loadData();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to update status.',
        });
      }
    };

    const handleResetPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!resetTarget) return;
      setSaving(true);
      try {
        await apiFetch(`/api/users/${resetTarget.id}/reset-password`, {
          method: 'POST',
          body: JSON.stringify({ newPassword: resetPass }),
        });
        setFeedback({
          type: 'ok',
          text: `Password reset for ${resetTarget.fullName}. Existing sessions invalidated.`,
        });
        setResetTarget(null);
        setResetPass('');
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to reset password.',
        });
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 font-display">User Management</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Approve pending staff or manager registrations, create employee accounts, assign roles,
              and delete or deactivate accounts.
            </p>
          </div>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Employee
          </button>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Pending Accounts Approval Queue */}
        {pendingAccounts.length > 0 && (
          <div className="bg-white border border-amber-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-amber-700" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 font-display">
                    Pending Account Approvals ({pendingAccounts.length})
                  </h2>
                  <p className="text-xs text-slate-600">
                    Review incoming staff or manager registrations before granting system access.
                  </p>
                </div>
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {pendingAccounts.map((emp) => (
                <div
                  key={emp.id}
                  className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{emp.fullName}</span>
                      <span className="text-xs font-mono text-slate-500">@{emp.username}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {emp.email}
                      {emp.phone ? ` · ${emp.phone}` : ''} · Requested {formatDateTime(emp.createdAt)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={pendingRoles[emp.id] ?? emp.roleSlug}
                      onChange={(e) =>
                        setPendingRoles((prev) => ({ ...prev, [emp.id]: e.target.value }))
                      }
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-medium"
                    >
                      {roles
                        .filter((r) => user.roleSlug === 'admin' || r.slug !== 'admin')
                        .map((r) => (
                          <option key={r.id} value={r.slug}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                    <button
                      onClick={() => handleApprovePending(emp)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve & Activate
                    </button>
                    <button
                      onClick={() => setDeleteTarget(emp)}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Reject & Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(
              [
                { id: 'all', label: `All (${employees.length})` },
                { id: 'Pending', label: `Pending (${pendingAccounts.length})` },
                { id: 'Active', label: `Active (${activeCount})` },
                { id: 'Deactivated', label: `Deactivated (${deactivatedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setAccountFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  accountFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-5 py-3 font-medium">Assigned Role</th>
                  <th className="px-5 py-3 font-medium">Email / Phone</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Last Login</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const canModifyRow =
                    emp.id !== user.id && (user.roleSlug === 'admin' || emp.roleSlug !== 'admin');
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{emp.fullName}</div>
                        <div className="text-xs font-mono text-slate-500">@{emp.username}</div>
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-800">{emp.roleName}</td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {emp.email}
                        {emp.phone ? <span className="block text-slate-400">{emp.phone}</span> : null}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`text-xs font-semibold ${
                            emp.accountStatus === 'Active'
                              ? 'text-emerald-700'
                              : emp.accountStatus === 'Pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {emp.accountStatus}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">
                        {formatDateTime(emp.lastLoginAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1.5">
                        {emp.accountStatus === 'Pending' && canModifyRow && (
                          <button
                            onClick={() => handleApprovePending(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-xs font-medium text-white"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        )}
                        <button
                          onClick={() => openEdit(emp)}
                          disabled={!canModifyRow && emp.id !== user.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            setResetTarget(emp);
                            setResetPass('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset Password
                        </button>
                        {canModifyRow && emp.accountStatus !== 'Pending' && (
                          <button
                            onClick={() => handleToggleActive(emp)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs font-medium ${
                              emp.isActive
                                ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {emp.isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                Activate
                              </>
                            )}
                          </button>
                        )}
                        {canModifyRow && (
                          <button
                            onClick={() => setDeleteTarget(emp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-sm text-slate-500">
                      No employee accounts in this view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Create/Edit Employee Modal */}
        {userModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {editingUser ? `Edit ${editingUser.fullName}` : 'Create Employee Account'}
                </h2>
                <button onClick={() => setUserModalOpen(false)} className="text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleSaveUser} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={uFullName}
                    onChange={(e) => setUFullName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                {!editingUser && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={uUsername}
                      onChange={(e) => setUUsername(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={uEmail}
                      onChange={(e) => setUEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                    <input
                      type="text"
                      value={uPhone}
                      onChange={(e) => setUPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className={!editingUser ? 'grid grid-cols-2 gap-3' : ''}>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Assigned Role
                    </label>
                    <select
                      value={uRoleSlug}
                      onChange={(e) => setURoleSlug(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {roles
                        .filter((r) => user.roleSlug === 'admin' || r.slug !== 'admin')
                        .map((r) => (
                          <option key={r.id} value={r.slug}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  {!editingUser && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Initial Status
                      </label>
                      <select
                        value={uAccountStatus}
                        onChange={(e) =>
                          setUAccountStatus(e.target.value as 'Active' | 'Pending')
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="Active">Active</option>
                        <option value="Pending">Pending Approval</option>
                      </select>
                    </div>
                  )}
                </div>
                {!editingUser && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Initial Password (min. 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setUserModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                  >
                    {saving ? 'Saving...' : 'Save Account'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Account Confirmation Modal */}
        {deleteTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md p-6">
              <h2 className="text-base font-bold text-slate-900 font-display">
                {deleteTarget.accountStatus === 'Pending'
                  ? 'Reject & Delete Pending Account?'
                  : 'Delete Staff / Manager Account?'}
              </h2>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                This will permanently remove{' '}
                <span className="font-semibold text-slate-900">
                  {deleteTarget.fullName} (@{deleteTarget.username})
                </span>{' '}
                ({deleteTarget.roleName}) from No Choice Food Hub. Historical sales receipts,
                orders, and expense records remain preserved in the database.
              </p>
              <div className="flex justify-end gap-2 pt-5 mt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {saving ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Reset Password Modal */}
        {resetTarget && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-xl border border-slate-200 w-full max-w-sm p-6">
              <h2 className="text-base font-bold text-slate-900 font-display mb-1">
                Reset Password
              </h2>
              <p className="text-xs text-slate-600 mb-4">
                Set a new password for {resetTarget.fullName} (@{resetTarget.username}).
              </p>
              <form onSubmit={handleResetPassword} className="space-y-3">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={resetPass}
                  onChange={(e) => setResetPass(e.target.value)}
                  placeholder="New password (min. 8 chars)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                  >
                    Reset Password
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. PERMISSION MANAGEMENT (Role Matrix + Individual Employee Overrides)
  if (mode === 'permissions') {
    const selectedEmp = employees.find((e) => e.id === selectedEmployeeId) ?? employees[0];

    const handleRoleMatrixChange = async (
      roleId: number,
      permissionId: number,
      accessLevel: AccessLevel,
    ) => {
      try {
        await apiFetch('/api/permissions/role-matrix', {
          method: 'PUT',
          body: JSON.stringify({ roleId, permissionId, accessLevel }),
        });
        setFeedback({ type: 'ok', text: 'Role permission matrix updated immediately.' });
        await loadData();
        await onRefreshUser();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to update matrix.',
        });
      }
    };

    const handleUserPermissionToggle = async (
      targetUserId: number,
      permissionId: number,
      actionMode: 'grant' | 'revoke' | 'reset',
    ) => {
      try {
        await apiFetch(`/api/permissions/user/${targetUserId}`, {
          method: 'PUT',
          body: JSON.stringify({ permissionId, mode: actionMode }),
        });
        setFeedback({
          type: 'ok',
          text: `Employee permission updated (${actionMode}) and applied immediately.`,
        });
        await loadData();
        await onRefreshUser();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to update employee permission.',
        });
      }
    };

    return (
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Permission Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Configure individual employee access overrides or adjust the default role permission
            matrix. Changes take effect immediately on all backend routes.
          </p>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Section A: Select Individual Employee & Grant / Revoke */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 font-display">
                Employee-Specific Permissions
              </h2>
              <p className="text-xs text-slate-500">
                Select any employee to inspect their role defaults, grant restricted features, or
                revoke previously granted access.
              </p>
            </div>
            <select
              value={selectedEmp?.id ?? ''}
              onChange={(e) => setSelectedEmployeeId(Number(e.target.value))}
              className="px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium min-w-[260px]"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.fullName} ({emp.roleName})
                </option>
              ))}
            </select>
          </div>

          {selectedEmp && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Feature / Permission</th>
                    <th className="px-4 py-2.5 font-medium">Category</th>
                    <th className="px-4 py-2.5 font-medium">Effective Access</th>
                    <th className="px-4 py-2.5 font-medium">Override State</th>
                    <th className="px-4 py-2.5 font-medium text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {permissions.map((perm) => {
                    const effective = selectedEmp.effectivePermissions?.[perm.code] ?? 'no';
                    const override = selectedEmp.overrides?.find((o) => o.permissionId === perm.id);
                    const isAdminEmp = selectedEmp.roleSlug === 'admin';
                    return (
                      <tr key={perm.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{perm.name}</div>
                          <div className="text-xs font-mono text-slate-500">{perm.code}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{perm.category}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-xs font-semibold ${
                              effective === 'yes'
                                ? 'text-emerald-700'
                                : effective === 'personal_only'
                                  ? 'text-blue-700'
                                  : effective === 'restricted'
                                    ? 'text-amber-700'
                                    : 'text-red-700'
                            }`}
                          >
                            {effective === 'yes'
                              ? 'Allowed'
                              : effective === 'personal_only'
                                ? 'Personal Only'
                                : effective === 'restricted'
                                  ? 'Restricted'
                                  : 'Denied'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {isAdminEmp
                            ? 'System Admin (Full)'
                            : override
                              ? override.isGranted
                                ? 'Explicitly Granted'
                                : 'Explicitly Revoked'
                              : 'Role Default'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          {!isAdminEmp && (
                            <>
                              <button
                                onClick={() =>
                                  handleUserPermissionToggle(selectedEmp.id, perm.id, 'grant')
                                }
                                disabled={effective === 'yes'}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-medium"
                              >
                                <Shield className="w-3 h-3" />
                                Grant
                              </button>
                              <button
                                onClick={() =>
                                  handleUserPermissionToggle(selectedEmp.id, perm.id, 'revoke')
                                }
                                disabled={effective === 'no' || effective === 'restricted'}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-40 text-xs font-medium"
                              >
                                <ShieldOff className="w-3 h-3" />
                                Revoke
                              </button>
                              {override && (
                                <button
                                  onClick={() =>
                                    handleUserPermissionToggle(selectedEmp.id, perm.id, 'reset')
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs"
                                  title="Reset to role default"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Section B: Default Role Permission Matrix */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 font-display">
              Default Role Permission Matrix
            </h2>
            <p className="text-xs text-slate-500">
              Baseline permissions applied to each role before individual overrides.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-medium">System Feature</th>
                  {roles.map((r) => (
                    <th key={r.id} className="px-4 py-3 font-medium">
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {permissions.map((perm) => (
                  <tr key={perm.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-slate-900">{perm.name}</td>
                    {roles.map((role) => {
                      const entry = roleMatrix.find(
                        (m) => m.roleId === role.id && m.permissionId === perm.id,
                      );
                      const level = entry?.accessLevel ?? 'no';
                      return (
                        <td key={role.id} className="px-4 py-3">
                          {role.slug === 'admin' ? (
                            <span className="text-xs font-semibold text-emerald-700">Yes</span>
                          ) : (
                            <select
                              value={level}
                              onChange={(e) =>
                                handleRoleMatrixChange(
                                  role.id,
                                  perm.id,
                                  e.target.value as AccessLevel,
                                )
                              }
                              className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white font-medium"
                            >
                              <option value="yes">Yes</option>
                              <option value="restricted">Restricted</option>
                              <option value="personal_only">Personal Only</option>
                              <option value="no">No</option>
                            </select>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 4. PERMISSION APPROVALS
  if (mode === 'approvals') {
    const handleDecide = async (
      requestId: number,
      decision: 'Approved' | 'Rejected' | 'Revoked',
    ) => {
      try {
        await apiFetch(`/api/permission-requests/${requestId}/decide`, {
          method: 'POST',
          body: JSON.stringify({
            decision,
            reviewNote: reviewNotes[requestId] ?? '',
          }),
        });
        setFeedback({
          type: 'ok',
          text: `Request #${requestId} marked as ${decision}. Decision logged and applied.`,
        });
        await loadData();
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to process decision.',
        });
      }
    };

    const pending = requests.filter((r) => r.status === 'Pending');
    const history = requests.filter((r) => r.status !== 'Pending');

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Permission Approval Center
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Review employee access requests, approve or reject restricted features, and revoke
            previously granted access.
          </p>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900 font-display">
              Incoming Pending Requests ({pending.length})
            </h2>
          </div>
          {pending.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No pending permission requests at this time.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pending.map((req) => (
                <div key={req.id} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 flex-1">
                    <div className="text-xs text-slate-500">
                      Request #{req.id} · Submitted {formatDateTime(req.createdAt)}
                    </div>
                    <div className="text-base font-bold text-slate-900 font-display">
                      {req.employeeName} ({req.roleName}) -&gt; {req.permissionName}
                    </div>
                    <div className="text-xs font-mono text-slate-500">
                      Permission key: {req.permissionCode}
                    </div>
                    <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 mt-2">
                      Reason: {req.reason}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 min-w-[260px]">
                    <input
                      type="text"
                      value={reviewNotes[req.id] ?? ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="Optional decision note..."
                      className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleDecide(req.id, 'Approved')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve Access
                      </button>
                      <button
                        onClick={() => handleDecide(req.id, 'Rejected')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900 font-display">
              Permission Decision History
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-5 py-3 font-medium">Requested Feature</th>
                  <th className="px-5 py-3 font-medium">Reason</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Decision Time</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((req) => (
                  <tr key={req.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900">{req.employeeName}</div>
                      <div className="text-xs text-slate-500">{req.roleName}</div>
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-800">{req.permissionName}</td>
                    <td className="px-5 py-3 text-xs text-slate-600 max-w-xs truncate">
                      {req.reason}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          req.status === 'Approved'
                            ? 'text-emerald-700'
                            : req.status === 'Rejected'
                              ? 'text-red-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500">
                      {formatDateTime(req.reviewedAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {req.status === 'Approved' && (
                        <button
                          onClick={() => handleDecide(req.id, 'Revoked')}
                          className="px-2.5 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium"
                        >
                          Revoke Access
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 5. SYSTEM ACTIVITY LOGS
  if (mode === 'logs') {
    const filteredLogs = logs.filter((l) => {
      const q = logSearch.trim().toLowerCase();
      return (
        !q ||
        l.actorName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.module.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 font-display">
              System Activity Logs
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Immutable audit trail of logins, permission decisions, POS sales, menu updates, and
              expense entries.
            </p>
          </div>
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Search actor, action, or details..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Timestamp</th>
                  <th className="px-5 py-3 font-medium">Employee</th>
                  <th className="px-5 py-3 font-medium">Module</th>
                  <th className="px-5 py-3 font-medium">Action</th>
                  <th className="px-5 py-3 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 text-xs font-mono text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900">{log.actorName}</div>
                      <div className="text-xs text-slate-500">{log.actorRole}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{log.module}</td>
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">
                      {log.action}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 6. SYSTEM SETTINGS
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setFeedback({ type: 'ok', text: 'System settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 font-display">System Settings</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure No Choice Food Hub branch details and official receipt headers.
        </p>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={handleSaveSettings}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
          <input
            type="text"
            value={settings.business_name ?? ''}
            onChange={(e) => setSettings((s) => ({ ...s, business_name: e.target.value }))}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Branch Address</label>
          <input
            type="text"
            value={settings.branch_address ?? ''}
            onChange={(e) => setSettings((s) => ({ ...s, branch_address: e.target.value }))}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Number</label>
            <input
              type="text"
              value={settings.contact_number ?? ''}
              onChange={(e) => setSettings((s) => ({ ...s, contact_number: e.target.value }))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              System Abbreviation
            </label>
            <input
              type="text"
              value={settings.system_abbreviation ?? ''}
              onChange={(e) =>
                setSettings((s) => ({ ...s, system_abbreviation: e.target.value }))
              }
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Receipt Footer</label>
          <input
            type="text"
            value={settings.receipt_footer ?? ''}
            onChange={(e) => setSettings((s) => ({ ...s, receipt_footer: e.target.value }))}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
          >
            {saving ? 'Saving...' : 'Save System Settings'}
          </button>
        </div>
      </form>
    </div>
  );
};
