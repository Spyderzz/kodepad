import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';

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
      if (redirectTimer.current) {
        clearTimeout(redirectTimer.current);
      }
    };
  }, [code]);

  async function fetchInvite(code: string) {
    try {
      const res = await fetch(`/api/v1/rooms/invites/${encodeURIComponent(code)}`);
      const body = await res.json();

      if (!body.success) {
        const errorCode = body.error?.code;
        switch (errorCode) {
          case 'INVITE_REVOKED':
            setState({ status: 'revoked' });
            break;
          case 'INVITE_EXPIRED':
            setState({ status: 'expired' });
            break;
          case 'INVITE_EXHAUSTED':
            setState({ status: 'exhausted' });
            break;
          default:
            setState({ status: 'not_found' });
        }
        return;
      }

      setState({ status: 'success', data: body.data });

      // Auto-redirect to the room after a brief delay
      if (body.data?.room_nanoid) {
        redirectTimer.current = setTimeout(() => {
          navigate(`/room/${body.data.room_nanoid}`);
        }, 2000);
      }
    } catch {
      setState({ status: 'error', message: 'Could not connect to server' });
    }
  }

  // ─── Loading State ───────────────────────────────────────

  if (state.status === 'loading') {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="w-full max-w-md animate-pulse">
          <div className="mx-auto mb-6 h-16 w-16 rounded-full bg-surface-800" />
          <div className="mx-auto mb-4 h-5 w-48 rounded bg-surface-800" />
          <div className="mx-auto h-4 w-32 rounded bg-surface-800" />
        </div>
      </div>
    );
  }

  // ─── Success State ───────────────────────────────────────

  if (state.status === 'success') {
    const { data } = state;
    return (
      <div className="flex h-full items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-900/30">
            <svg className="h-8 w-8 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="mb-2 text-xl font-semibold text-white">
            You're invited!
          </h1>
          <p className="mb-1 text-surface-300">
            {data.room_title ?? 'Untitled Room'}
          </p>
          <p className="mb-6 text-sm text-surface-500">
            Redirecting to the room...
          </p>
          {data.room_nanoid && (
            <Link
              to={`/room/${data.room_nanoid}`}
              className="inline-block rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-500 transition-colors"
            >
              Join Room
            </Link>
          )}
        </div>
      </div>
    );
  }

  // ─── Revoked State ───────────────────────────────────────

  if (state.status === 'revoked') {
    return (
      <div className="flex h-full items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-amber-900/30">
            <svg className="h-8 w-8 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m0 0v2m0-2h2m-2 0H10m9.364-7.364A9 9 0 1112 3a9 9 0 017.364 4.636z" />
            </svg>
          </div>
          <h1 className="mb-2 text-xl font-semibold text-white">
            Invite Revoked
          </h1>
          <p className="mb-6 text-surface-400">
            This invite link has been revoked by the room owner.
          </p>
          <Link
            to="/"
            className="inline-block rounded-lg bg-surface-800 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ─── Expired State ───────────────────────────────────────

  if (state.status === 'expired') {
    return (
      <div className="flex h-full items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-amber-900/30">
            <svg className="h-8 w-8 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="mb-2 text-xl font-semibold text-white">
            Invite Expired
          </h1>
          <p className="mb-6 text-surface-400">
            This invite link has expired. Ask the room owner for a new one.
          </p>
          <Link
            to="/"
            className="inline-block rounded-lg bg-surface-800 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ─── Exhausted State ─────────────────────────────────────

  if (state.status === 'exhausted') {
    return (
      <div className="flex h-full items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-amber-900/30">
            <svg className="h-8 w-8 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 5.636a9 9 0 11-12.728 0 9 9 0 0112.728 0z" />
            </svg>
          </div>
          <h1 className="mb-2 text-xl font-semibold text-white">
            Invite Limit Reached
          </h1>
          <p className="mb-6 text-surface-400">
            This invite link has reached its maximum number of uses.
          </p>
          <Link
            to="/"
            className="inline-block rounded-lg bg-surface-800 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ─── Not Found State ─────────────────────────────────────

  if (state.status === 'not_found') {
    return (
      <div className="flex h-full items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-900/30">
            <svg className="h-8 w-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="mb-2 text-xl font-semibold text-white">
            Invite Not Found
          </h1>
          <p className="mb-6 text-surface-400">
            We couldn't find this invite. The link may be invalid or the room may have been deleted.
          </p>
          <Link
            to="/"
            className="inline-block rounded-lg bg-surface-800 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // ─── Error State ─────────────────────────────────────────

  return (
    <div className="flex h-full items-center justify-center px-4">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-900/30">
          <svg className="h-8 w-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <h1 className="mb-2 text-xl font-semibold text-white">
          Connection Error
        </h1>
        <p className="mb-6 text-surface-400">
          {state.message}
        </p>
        <button
          onClick={() => { setState({ status: 'loading' }); fetchInvite(code ?? ''); }}
          className="rounded-lg bg-surface-800 px-5 py-2.5 text-sm font-medium text-surface-300 hover:bg-surface-700 hover:text-white transition-colors"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
