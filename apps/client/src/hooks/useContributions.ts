/**
 * useContributions — React hook for contribution flow
 *
 * Manages contribution requests, approval/rejection, diff loading.
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { apiGet, apiPost } from '../services/api';
import type { ContributionRequestWithUser, ContributionDiff } from '@kodepad/shared';

interface UseContributionsOptions {
  nanoid: string | undefined;
}

interface UseContributionsReturn {
  requests: ContributionRequestWithUser[];
  loading: boolean;
  error: string | null;
  requestToContribute: (message?: string) => Promise<void>;
  approveRequest: (requestId: string) => Promise<void>;
  rejectRequest: (requestId: string) => Promise<void>;
  mergeRequest: (requestId: string) => Promise<void>;
  loadDiff: (requestId: string) => Promise<ContributionDiff | null>;
  refresh: () => Promise<void>;
  hasPendingRequest: boolean;
}

export function useContributions({ nanoid }: UseContributionsOptions): UseContributionsReturn {
  const { isSignedIn } = useAuth();
  const [requests, setRequests] = useState<ContributionRequestWithUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    if (!nanoid) return;
    setLoading(true);
    setError(null);

    try {
      const data = await apiGet<ContributionRequestWithUser[]>(`/rooms/${nanoid}/contributions`);
      setRequests(data ?? []);
      setHasPendingRequest((data ?? []).some((r) => r.status === 'pending'));
    } catch (err) {
      setError((err as Error).message || 'Failed to load contributions');
    } finally {
      setLoading(false);
    }
  }, [nanoid]);

  // Poll for new requests every 10 seconds when authenticated
  useEffect(() => {
    if (!nanoid || !isSignedIn) return;

    refresh();

    pollingRef.current = setInterval(refresh, 10_000);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [nanoid, isSignedIn, refresh]);

  // Request to contribute
  const requestToContribute = useCallback(async (message?: string) => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/contributions`, { message: message ?? '' });
    await refresh();
  }, [nanoid, refresh]);

  // Approve
  const approveRequest = useCallback(async (requestId: string) => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/contributions/${requestId}/approve`);
    await refresh();
  }, [nanoid, refresh]);

  // Reject
  const rejectRequest = useCallback(async (requestId: string) => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/contributions/${requestId}/reject`);
    await refresh();
  }, [nanoid, refresh]);

  // Merge
  const mergeRequest = useCallback(async (requestId: string) => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/contributions/${requestId}/merge`);
    await refresh();
  }, [nanoid, refresh]);

  // Load diff
  const loadDiff = useCallback(async (requestId: string): Promise<ContributionDiff | null> => {
    if (!nanoid) return null;
    try {
      return await apiGet<ContributionDiff>(`/rooms/${nanoid}/contributions/${requestId}/diff`);
    } catch {
      return null;
    }
  }, [nanoid]);

  return {
    requests,
    loading,
    error,
    requestToContribute,
    approveRequest,
    rejectRequest,
    mergeRequest,
    loadDiff,
    refresh,
    hasPendingRequest,
  };
}
