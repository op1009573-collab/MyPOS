import React, { useEffect, useState } from 'react';
import { KeyRound, RefreshCw, Send } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../lib/api.ts';
import type { AuthUser, PermissionRecord, PermissionRequestRecord } from '../../types/index.ts';

interface AccountModuleProps {
  mode: 'requests' | 'account';
  user: AuthUser;
  onRefreshUser: () => Promise<void>;
}

export const AccountModule: React.FC<AccountModuleProps> = ({ mode, user, onRefreshUser }) => {
  const [catalog, setCatalog] = useState<PermissionRecord[]>([]);
  const [requests, setRequests] = useState<PermissionRequestRecord[]>([]);
  const [selectedCode, setSelectedCode] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Change Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [catRes, reqRes] = await Promise.all([
        apiFetch<{ permissions: PermissionRecord[] }>('/api/permissions/catalog'),
        apiFetch<{ requests: PermissionRequestRecord[] }>('/api/permission-requests'),
      ]);
      setCatalog(catRes.permissions);
      setRequests(reqRes.requests);

      const requestable = catRes.permissions.filter(
        (p) => user.effectivePermissions[p.code] !== 'yes',
      );
      if (requestable.length > 0 && !selectedCode) {
        setSelectedCode(requestable[0].code);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/api/permission-requests', {
        method: 'POST',
        body: JSON.stringify({ permissionCode: selectedCode, reason }),
      });
      setReason('');
      setFeedback({
        type: 'ok',
        text: 'Permission request sent to the System Administrator.',
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to submit request.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'err', text: 'New passwords do not match.' });
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'ok', text: 'Your password has been updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not change password.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  if (mode === 'requests') {
    const requestable = catalog.filter((p) => user.effectivePermissions[p.code] !== 'yes');

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 font-display">Permission Requests</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Request access to restricted modules and monitor approval decisions from the System
              Administrator.
            </p>
          </div>
          <button
            onClick={async () => {
              await onRefreshUser();
              await loadData();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Live Permissions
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-slate-900 font-display mb-3">
              Submit Access Request
            </h2>
            {requestable.length === 0 ? (
              <p className="text-sm text-slate-500">
                You currently have active access to all system permissions.
              </p>
            ) : (
              <form onSubmit={handleSubmitRequest} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Restricted Feature
                  </label>
                  <select
                    value={selectedCode}
                    onChange={(e) => setSelectedCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {requestable.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name} ({user.effectivePermissions[p.code] ?? 'no'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Business Justification
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={5}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Provide operational reason for requesting access..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
                >
                  <Send className="w-4 h-4" />
                  {saving ? 'Submitting...' : 'Send Request to Admin'}
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900 font-display">
                My Request History
              </h2>
            </div>
            {requests.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                You have not submitted any permission requests yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <div key={r.id} className="p-5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{r.permissionName}</span>
                      <span
                        className={`text-xs font-semibold ${
                          r.status === 'Approved'
                            ? 'text-emerald-700'
                            : r.status === 'Pending'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">Reason: {r.reason}</p>
                    <div className="text-xs text-slate-400">
                      Submitted {formatDateTime(r.createdAt)}
                      {r.reviewedAt ? ` · Decided ${formatDateTime(r.reviewedAt)}` : ''}
                      {r.reviewNote ? ` · Note: ${r.reviewNote}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ACCOUNT & PASSWORD VIEW
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 font-display">Account & Access Profile</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          View your assigned role, active permissions, and update your password.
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900 font-display flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-orange-600" />
            Change Password
          </h2>
          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Current Password (leave blank if Google-only initial setup)
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                New Password (min. 8 characters)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-sm font-medium"
            >
              {saving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-base font-bold text-slate-900 font-display">
            My Active System Permissions
          </h2>
          <div className="text-xs text-slate-500">
            Role: <span className="font-semibold text-slate-800">{user.roleName}</span> · Username:{' '}
            <span className="font-mono">@{user.username}</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {catalog.map((perm) => {
              const level = user.effectivePermissions[perm.code] ?? 'no';
              return (
                <div key={perm.code} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-800">{perm.name}</span>
                  <span
                    className={`font-semibold ${
                      level === 'yes'
                        ? 'text-emerald-700'
                        : level === 'personal_only'
                          ? 'text-blue-700'
                          : level === 'restricted'
                            ? 'text-amber-700'
                            : 'text-red-700'
                    }`}
                  >
                    {level}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
