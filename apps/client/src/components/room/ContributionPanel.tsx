/**
 * ContributionPanel — Side panel for contribution flow
 *
 * States:
 * - Loading: skeleton
 * - Empty: no requests
 * - Spectator: "Request to Contribute" button
 * - Pending: "Request sent — waiting for owner" indicator
 * - Owner: list of pending requests with approve/reject
 * - Approved: "You can now edit in shadow doc" indicator
 * - Review: diff preview + merge button
 * - Error: error message with retry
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
  requests,
  loading,
  error,
  userRole,
  userId,
  hasPendingRequest,
  onRequestToContribute,
  onApprove,
  onReject,
  onMerge,
  onLoadDiff,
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

  // Submit a contribution request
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

  // Open diff review
  async function handleReview(requestId: string) {
    setDiffLoading(true);
    setActionError(null);
    try {
      const d = await onLoadDiff(requestId);
      if (d) {
        setDiff(d);
        setReviewingId(requestId);
      } else {
        setActionError('Diff not available — shadow may have expired');
      }
    } catch {
      setActionError('Failed to load diff');
    } finally {
      setDiffLoading(false);
    }
  }

  // Close diff review
  function handleCloseReview() {
    setReviewingId(null);
    setDiff(null);
  }

  // Handle merge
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

  // ─── Loading State ──────────────────────────────────────
  if (loading) {
    return (
      <div className="animate-pulse space-y-3 p-3">
        <div className="h-4 w-24 rounded bg-surface-800" />
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-16 rounded bg-surface-800" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex h-9 items-center justify-between border-b border-surface-800 px-3">
        <span className="text-xs font-medium text-surface-400">Contributions</span>
        {pendingRequests.length > 0 && (
          <span className="rounded-full bg-amber-900/50 px-1.5 py-0.5 text-[10px] text-amber-400">
            {pendingRequests.length} pending
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Error State */}
        {actionError && (
          <div className="mx-3 mt-2 rounded bg-red-900/20 p-2 text-xs text-red-400">
            {actionError}
          </div>
        )}

        {error && (
          <div className="mx-3 mt-2 rounded bg-red-900/20 p-2 text-xs text-red-400">
            {error}
          </div>
        )}

        {/* Spectator — Request to Contribute */}
        {isSpectator && isSignedIn && (
          <div className="border-b border-surface-800 p-3">
            {!hasPendingRequest && !showForm && (
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="w-full rounded bg-brand-600 px-3 py-2 text-xs font-medium text-white hover:bg-brand-500 transition-colors"
              >
                Request to Contribute
              </button>
            )}

            {hasPendingRequest && !showForm && (
              <div className="rounded bg-amber-900/20 p-2 text-center">
                <p className="text-xs text-amber-400">Request sent — waiting for owner</p>
              </div>
            )}

            {showForm && (
              <div className="space-y-2">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="What would you like to work on? (optional)"
                  rows={2}
                  className="w-full resize-none rounded bg-surface-800 px-2 py-1.5 text-xs text-white placeholder-surface-500 outline-none focus:ring-1 focus:ring-brand-500"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="flex-1 rounded bg-brand-600 py-1.5 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
                  >
                    {submitting ? 'Sending...' : 'Send Request'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowForm(false); setMessage(''); }}
                    className="rounded bg-surface-800 px-3 py-1.5 text-xs text-surface-400 hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* User's approved status */}
            {approvedRequests.length > 0 && !hasPendingRequest && (
              <div className="mt-2 rounded bg-green-900/20 p-2 text-center">
                <p className="text-xs text-green-400">Contribution approved! You can now edit.</p>
                <p className="mt-0.5 text-[10px] text-surface-500">Your changes are isolated — the owner will review them.</p>
              </div>
            )}
          </div>
        )}

        {/* Not signed in */}
        {isSpectator && !isSignedIn && (
          <div className="border-b border-surface-800 p-3">
            <p className="text-center text-xs text-surface-500">Sign in to request contributing</p>
          </div>
        )}

        {/* Owner — Pending Requests */}
        {isOwner && (
          <>
            {pendingRequests.length === 0 ? (
              <div className="flex h-full items-center justify-center p-4">
                <p className="text-center text-xs text-surface-600">
                  No pending contribution requests
                </p>
              </div>
            ) : (
              <div className="space-y-1 p-2">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded border border-surface-800 bg-surface-900 p-2"
                  >
                    <div className="flex items-center gap-2">
                      {req.requester?.avatar_url ? (
                        <img src={req.requester.avatar_url} alt="" className="h-5 w-5 rounded-full" />
                      ) : (
                        <div className="flex h-5 w-5 items-center justify-center rounded-full bg-surface-700 text-[9px] text-surface-400">
                          {(req.requester?.display_name ?? '?')[0]}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-white">
                          {req.requester?.display_name ?? req.requester?.username ?? 'User'}
                        </p>
                        {req.message && (
                          <p className="truncate text-[10px] text-surface-500">{req.message}</p>
                        )}
                      </div>
                      <span className="shrink-0 text-[10px] text-amber-400">pending</span>
                    </div>

                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleReview(req.id)}
                        disabled={diffLoading}
                        className="flex-1 rounded bg-surface-800 py-1 text-[10px] text-surface-300 hover:bg-surface-700 hover:text-white disabled:opacity-50 transition-colors"
                      >
                        {diffLoading ? 'Loading...' : 'Review'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onReject(req.id)}
                        className="rounded bg-red-900/30 px-2 py-1 text-[10px] text-red-400 hover:bg-red-900/50 transition-colors"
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
              <div className="border-t border-surface-800 p-2">
                <p className="mb-1 px-1 text-[10px] text-surface-500">Awaiting merge</p>
                {approvedRequests.map((req) => (
                  <div key={req.id} className="flex items-center justify-between rounded bg-surface-900 p-2">
                    <span className="truncate text-xs text-surface-300">
                      {req.requester?.display_name ?? req.requester?.username ?? 'User'}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => handleMerge(req.id)}
                        className="rounded bg-green-900/30 px-2 py-0.5 text-[10px] text-green-400 hover:bg-green-900/50 transition-colors"
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(req.id)}
                        className="rounded bg-surface-800 px-2 py-0.5 text-[10px] text-surface-400 hover:text-white transition-colors"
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
