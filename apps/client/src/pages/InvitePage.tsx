import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { apiGet } from '../services/api';

interface InviteData {
  room_id: string;
  code: string;
  room_title: string | null;
  room_nanoid: string | null;
}

type InviteState =
  | { status: 'loading' }
  | { status: 'success'; data: InviteData }
  | { status: 'expired' }
  | { status: 'revoked' }
  | { status: 'exhausted' }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

function StateIcon({ type }: { type: string }) {
  const icons: Record<string, React.ReactNode> = {
    success: (
      <svg className="h-8 w-8 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    revoked: (
      <svg className="h-8 w-8 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m0 0v2m0-2h2m-2 0H10m9.364-7.364A9 9 0 1112 3a9 9 0 017.364 4.636z" />
      </svg>
    ),
    expired: (
      <svg className="h-8 w-8 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    exhausted: (
      <svg className="h-8 w-8 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636a9 9 0 11-12.728 0 9 9 0 0112.728 0z" />
      </svg>
    ),
    not_found: (
      <svg className="h-8 w-8 text-error" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
    error: (
      <svg className="h-8 w-8 text-error" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  };
  return (
    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-800/60 border border-surface-700/40">
      {icons[type] ?? null}
    </div>
  );
}

function InviteStateCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden px-4">
      <div className="absolute -top-32 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-brand-500/5 blur-[150px]" />
      <div className="w-full max-w-md text-center">
        {children}
      </div>
    </div>
  );
}

export default function InvitePage() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [state, setState] = useState<InviteState>({ status: 'loading' });
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!code) {
      setState({ status: 'error', message: 'No invite code provided' });
      return;
    }
    fetchInvite(code);
    return () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    };
  }, [code]);

  async function fetchInvite(code: string) {
    try {
      const body = await apiGet<InviteData>(`/rooms/invites/${encodeURIComponent(code)}`, { requireAuth: false });
      setState({ status: 'success', data: body });

      if (body?.room_nanoid) {
        redirectTimer.current = setTimeout(() => {
          navigate(`/room/${body.room_nanoid}`);
        }, 2000);
      }
    } catch (err: unknown) {
      const errorCode = (err as { code?: string })?.code;
      if (errorCode === 'INVITE_REVOKED') setState({ status: 'revoked' });
      else if (errorCode === 'INVITE_EXPIRED') setState({ status: 'expired' });
      else if (errorCode === 'INVITE_EXHAUSTED') setState({ status: 'exhausted' });
      else if (errorCode === 'INVITE_NOT_FOUND' || errorCode === 'NOT_FOUND') setState({ status: 'not_found' });
      else setState({ status: 'error', message: 'Could not connect to server' });
    }
  }

  // ─── Loading ──
  if (state.status === 'loading') {
    return (
      <InviteStateCard>
        <div className="mx-auto mb-6 h-16 w-16 rounded-2xl bg-surface-800/60 border border-surface-700/40 animate-pulse" />
        <div className="mx-auto mb-4 skeleton h-5 w-48" />
        <div className="mx-auto skeleton h-4 w-32" />
      </InviteStateCard>
    );
  }

  // ─── Success ──
  if (state.status === 'success') {
    return (
      <InviteStateCard>
        <StateIcon type="success" />
        <h1 className="mb-2 text-xl font-bold tracking-tight text-white">You're invited!</h1>
        <p className="mb-1 text-sm text-surface-300">
          {state.data.room_title ?? 'Untitled Room'}
        </p>
        <p className="mb-6 text-xs text-surface-600">Redirecting to the room...</p>
        {state.data.room_nanoid && (
          <Link
            to={`/room/${state.data.room_nanoid}`}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
          >
            Join Room
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
              <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        )}
      </InviteStateCard>
    );
  }

  // ─── Revoked ──
  if (state.status === 'revoked') {
    return (
      <InviteStateCard>
        <StateIcon type="revoked" />
        <h1 className="mb-2 text-xl font-bold tracking-tight text-white">Invite Revoked</h1>
        <p className="mb-6 text-sm text-surface-500">
          This invite link has been revoked by the room owner.
        </p>
        <Link to="/" className="inline-flex items-center gap-2 rounded-xl bg-surface-800/80 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors">
          Back to Home
        </Link>
      </InviteStateCard>
    );
  }

  // ─── Expired ──
  if (state.status === 'expired') {
    return (
      <InviteStateCard>
        <StateIcon type="expired" />
        <h1 className="mb-2 text-xl font-bold tracking-tight text-white">Invite Expired</h1>
        <p className="mb-6 text-sm text-surface-500">
          This invite link has expired. Ask the room owner for a new one.
        </p>
        <Link to="/" className="inline-flex items-center gap-2 rounded-xl bg-surface-800/80 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors">
          Back to Home
        </Link>
      </InviteStateCard>
    );
  }

  // ─── Exhausted ──
  if (state.status === 'exhausted') {
    return (
      <InviteStateCard>
        <StateIcon type="exhausted" />
        <h1 className="mb-2 text-xl font-bold tracking-tight text-white">Invite Limit Reached</h1>
        <p className="mb-6 text-sm text-surface-500">
          This invite link has reached its maximum number of uses.
        </p>
        <Link to="/" className="inline-flex items-center gap-2 rounded-xl bg-surface-800/80 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors">
          Back to Home
        </Link>
      </InviteStateCard>
    );
  }

  // ─── Not Found ──
  if (state.status === 'not_found') {
    return (
      <InviteStateCard>
        <StateIcon type="not_found" />
        <h1 className="mb-2 text-xl font-bold tracking-tight text-white">Invite Not Found</h1>
        <p className="mb-6 text-sm text-surface-500">
          We couldn't find this invite. The link may be invalid or the room may have been deleted.
        </p>
        <Link to="/" className="inline-flex items-center gap-2 rounded-xl bg-surface-800/80 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors">
          Back to Home
        </Link>
      </InviteStateCard>
    );
  }

  // ─── Error ──
  return (
    <InviteStateCard>
      <StateIcon type="error" />
      <h1 className="mb-2 text-xl font-bold tracking-tight text-white">Connection Error</h1>
      <p className="mb-6 text-sm text-surface-500">{state.message}</p>
      <button
        onClick={() => { setState({ status: 'loading' }); fetchInvite(code ?? ''); }}
        className="rounded-xl bg-surface-800/80 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
      >
        Try Again
      </button>
    </InviteStateCard>
  );
}
