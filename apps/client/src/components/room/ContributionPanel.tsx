/**
 * ContributionPanel — Side panel for contribution flow.
 * States: loading, empty, spectator, pending, owner, approved, review, error.
 */
import { useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import type { ContributionRequestWithUser, ContributionDiff } from '@kodepad/shared';
import { DiffReview } from './DiffReview';

interface ContributionPanelProps {
  requests: ContributionRequestWithUser[];
  loading: boolean;
  error: string | null;
  userRole: string | null;
  userId: string | null;
  hasPendingRequest: boolean;
  onRequestToContribute: (message?: string) => Promise<void>;
  onApprove: (requestId: string) => Promise<void>;
  onReject: (requestId: string) => Promise<void>;
  onMerge: (requestId: string) => Promise<void>;
  onLoadDiff: (requestId: string) => Promise<ContributionDiff | null>;
}

export function ContributionPanel({
  requests, loading, error, userRole, userId: _userId, hasPendingRequest,
  onRequestToContribute, onApprove, onReject, onMerge, onLoadDiff,
}: ContributionPanelProps) {
  const { isSignedIn } = useAuth();
  const [message, setMessage] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [diff, setDiff] = useState<ContributionDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isOwner = userRole === 'owner';
  const isSpectator = userRole === 'spectator';

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const approvedRequests = requests.filter((r) => r.status === 'approved');

  async function handleSubmit() {
    setSubmitting(true);
    setActionError(null);
    try {
      await onRequestToContribute(message);
      setShowForm(false);
      setMessage('');
    } catch (err) {
      setActionError((err as Error).message ?? 'Failed to submit request');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReview(requestId: string) {
    setDiffLoading(true);
    setActionError(null);
    try {
      const d = await onLoadDiff(requestId);
      if (d) { setDiff(d); setReviewingId(requestId); }
      else setActionError('Diff not available — shadow may have expired');
    } catch {
      setActionError('Failed to load diff');
    } finally {
      setDiffLoading(false);
    }
  }

  function handleCloseReview() { setReviewingId(null); setDiff(null); }

  async function handleMerge(requestId: string) {
    setActionError(null);
    try {
      await onMerge(requestId);
      handleCloseReview();
    } catch (err) {
      setActionError((err as Error).message ?? 'Failed to merge');
    }
  }

  // If reviewing a diff, show the diff view
  if (reviewingId && diff) {
    return (
      <DiffReview
        diff={diff}
        requestId={reviewingId}
        onMerge={() => handleMerge(reviewingId)}
        onClose={handleCloseReview}
        onApprove={onApprove}
      />
    );
  }

  // ── Loading ──
  if (loading) {
    return (
      <div className="space-y-2.5 p-3">
        <div className="skeleton h-4 w-24" />
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="skeleton h-16 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-9 items-center justify-between border-b border-surface-800/60 px-3">
        <span className="text-xs font-semibold text-surface-400">Contributions</span>
        {pendingRequests.length > 0 && (
          <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">
            {pendingRequests.length} pending
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Errors */}
        {(actionError || error) && (
          <div className="mx-3 mt-2.5 rounded-lg border border-error/20 bg-error/5 px-3 py-2 text-xs text-error">
            {actionError || error}
          </div>
        )}

        {/* Spectator — request to contribute */}
        {isSpectator && isSignedIn && (
          <div className="border-b border-surface-800/60 p-3">
            {!hasPendingRequest && !showForm && (
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="w-full rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
              >
                Request to Contribute
              </button>
            )}

            {hasPendingRequest && !showForm && (
              <div className="rounded-xl border border-warning/20 bg-warning/5 px-3 py-2.5 text-center">
                <p className="text-xs font-medium text-warning">Request sent — waiting for owner</p>
              </div>
            )}

            {showForm && (
              <div className="space-y-2">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="What would you like to work on? (optional)"
                  rows={2}
                  className="w-full resize-none rounded-lg bg-surface-800/60 px-2.5 py-2 text-xs text-white placeholder-surface-500 outline-none ring-1 ring-surface-700/60 focus:ring-brand-500/30"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="flex-1 rounded-lg bg-brand-600 py-1.5 text-xs font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-all"
                  >
                    {submitting ? 'Sending...' : 'Send Request'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowForm(false); setMessage(''); }}
                    className="rounded-lg bg-surface-800/60 px-3 py-1.5 text-xs text-surface-400 hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {approvedRequests.length > 0 && !hasPendingRequest && (
              <div className="mt-2.5 rounded-xl border border-success/20 bg-success/5 px-3 py-2.5 text-center">
                <p className="text-xs font-medium text-success">Contribution approved!</p>
                <p className="mt-0.5 text-[10px] text-surface-500">Your changes are isolated — the owner will review them.</p>
              </div>
            )}
          </div>
        )}

        {isSpectator && !isSignedIn && (
          <div className="border-b border-surface-800/60 p-3 text-center">
            <p className="text-xs text-surface-600">Sign in to request contributing</p>
          </div>
        )}

        {/* Owner — pending requests */}
        {isOwner && (
          <>
            {pendingRequests.length === 0 ? (
              <div className="flex h-32 items-center justify-center px-4">
                <p className="text-center text-xs text-surface-600">
                  No pending contribution requests
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 p-2.5">
                {pendingRequests.map((req) => (
                  <div key={req.id} className="rounded-xl border border-surface-800/60 bg-surface-900/60 p-3">
                    <div className="flex items-center gap-2.5">
                      {req.requester?.avatar_url ? (
                        <img src={req.requester.avatar_url} alt="" className="h-6 w-6 rounded-full object-cover" />
                      ) : (
                        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-700/60 text-[9px] font-medium text-surface-400">
                          {(req.requester?.display_name ?? '?')[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-white">
                          {req.requester?.display_name ?? req.requester?.username ?? 'User'}
                        </p>
                        {req.message && (
                          <p className="truncate text-[10px] text-surface-500">{req.message}</p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-warning">
                        pending
                      </span>
                    </div>

                    <div className="mt-3 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleReview(req.id)}
                        disabled={diffLoading}
                        className="flex-1 rounded-lg bg-surface-800/80 py-1.5 text-[10px] font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white disabled:opacity-50 transition-colors"
                      >
                        {diffLoading ? 'Loading...' : 'Review'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onReject(req.id)}
                        className="rounded-lg bg-error/10 border border-error/20 px-3 py-1.5 text-[10px] font-medium text-error hover:bg-error/20 transition-colors"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Approved awaiting merge */}
            {approvedRequests.length > 0 && (
              <div className="border-t border-surface-800/60 p-2.5">
                <p className="mb-2 px-1 text-[10px] font-medium text-surface-500 uppercase tracking-wider">
                  Awaiting merge
                </p>
                {approvedRequests.map((req) => (
                  <div key={req.id} className="mb-1 flex items-center justify-between rounded-xl bg-surface-900/60 p-2.5">
                    <span className="truncate text-xs text-surface-300">
                      {req.requester?.display_name ?? req.requester?.username ?? 'User'}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleMerge(req.id)}
                        className="rounded-lg bg-success/10 border border-success/20 px-2.5 py-1 text-[10px] font-medium text-success hover:bg-success/20 transition-colors"
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(req.id)}
                        className="rounded-lg bg-surface-800/60 px-2.5 py-1 text-[10px] text-surface-400 hover:text-white transition-colors"
                      >
                        Diff
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
