import React, { useState } from 'react';
import { Lock, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';

interface RestrictedGateProps {
  permissionCode: string;
  featureTitle: string;
  description: string;
  onRequestSubmitted?: () => void;
}

export const RestrictedGate: React.FC<RestrictedGateProps> = ({
  permissionCode,
  featureTitle,
  description,
  onRequestSubmitted,
}) => {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch('/api/permission-requests', {
        method: 'POST',
        body: JSON.stringify({ permissionCode, reason }),
      });
      setSubmitted(true);
      setReason('');
      onRequestSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit access request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl mx-auto mt-4">
      <div className="flex items-start gap-3.5">
        <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0 text-amber-700">
          <Lock className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-slate-900 font-display">{featureTitle}</h2>
          <p className="text-sm text-slate-600 mt-1">{description}</p>
        </div>
      </div>

      <div className="mt-5 pt-5 border-t border-slate-100">
        {submitted ? (
          <div className="flex items-start gap-3 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold">Request Sent</p>
              <p className="text-xs text-emerald-800 mt-0.5">
                The System Administrator has received your request. Once approved, you can use this
                feature right away.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reason for requesting access
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                minLength={5}
                placeholder="Briefly explain why you need access..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-600"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || reason.trim().length < 5}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Sending...' : 'Request Access'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
