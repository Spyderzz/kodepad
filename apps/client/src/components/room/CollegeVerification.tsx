import { useState, useEffect } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { apiPost, apiGet } from '../../services/api';

interface CollegeStatus {
  isVerified: boolean;
  college?: { id: string; name: string; domain: string };
  verifiedAt?: string;
}

interface CollegeVerificationProps {
  /** Fires whenever the user's college verification status changes (load or verify). */
  onStatusChange?: (status: CollegeStatus | null) => void;
}

export function CollegeVerification({ onStatusChange }: CollegeVerificationProps = {}) {
  const { isSignedIn } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'idle' | 'sent' | 'verified' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [collegeName, setCollegeName] = useState('');
  const [status, setStatus] = useState<CollegeStatus | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isSignedIn) {
      apiGet<CollegeStatus>('/colleges/verify/status')
        .then((s) => { setStatus(s); onStatusChange?.(s); })
        .catch(() => onStatusChange?.(null));
    } else {
      setStatus(null);
      onStatusChange?.(null);
    }
  }, [isSignedIn, onStatusChange]);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    try {
      const result = await apiPost<{ message: string; college_name?: string }>('/colleges/verify/request', { email });
      setCollegeName(result.college_name ?? '');
      setMessage(result.message);
      setStep('sent');
    } catch (err) {
      setMessage((err as Error).message || 'Failed to send code');
      setStep('error');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    try {
      const result = await apiPost<{ id: string; name: string }>('/colleges/verify/confirm', { email, code });
      const newStatus: CollegeStatus = {
        isVerified: true,
        college: { id: result.id, name: result.name, domain: '' },
        verifiedAt: new Date().toISOString(),
      };
      setMessage('College verified!');
      setStep('verified');
      setStatus(newStatus);
      onStatusChange?.(newStatus);
    } catch (err) {
      setMessage((err as Error).message || 'Verification failed');
      setStep('error');
    } finally {
      setLoading(false);
    }
  }

  if (status?.isVerified) {
    return (
      <div className="rounded-2xl border border-success/20 bg-success/[0.03] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-success/10">
            <svg className="h-4 w-4 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-success">
              College Verified
            </p>
            <p className="text-xs text-surface-500">{status.college?.name}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5">
      <h3 className="mb-2 text-sm font-semibold text-white">College Verification</h3>
      <p className="mb-4 text-xs leading-relaxed text-surface-500">
        Verify your .edu or academic email to join college-specific rooms.
      </p>

      {message && (
        <div className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
          step === 'verified'
            ? 'border-success/20 bg-success/5 text-success'
            : step === 'error'
              ? 'border-error/20 bg-error/5 text-error'
              : 'border-brand-500/20 bg-brand-500/5 text-brand-300'
        }`}>
          {message}
        </div>
      )}

      {(step === 'idle' || step === 'error') ? (
        <form onSubmit={handleRequestOtp} className="space-y-2.5">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your.name@university.edu"
            required
            className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3 py-2 text-xs text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-brand-600 py-2 text-xs font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-all active:scale-[0.97]"
          >
            {loading ? 'Sending...' : 'Send Verification Code'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleConfirmOtp} className="space-y-2.5">
          {collegeName && (
            <p className="text-xs text-surface-500">
              Code sent to <span className="text-surface-300">{email}</span> ({collegeName})
            </p>
          )}
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter 6-digit code"
            maxLength={6}
            required
            className="w-full rounded-xl border border-surface-700/60 bg-surface-800/60 px-3 py-2.5 text-center text-lg tracking-[0.5em] text-white placeholder-surface-500 outline-none transition-colors focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/30"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-brand-600 py-2 text-xs font-semibold text-white hover:bg-brand-500 disabled:opacity-50 transition-all active:scale-[0.97]"
          >
            {loading ? 'Verifying...' : 'Verify'}
          </button>
          <button
            type="button"
            onClick={() => { setStep('idle'); setCode(''); setMessage(''); }}
            className="w-full text-center text-[10px] text-surface-500 hover:text-surface-300 transition-colors"
          >
            Use a different email
          </button>
        </form>
      )}
    </div>
  );
}
