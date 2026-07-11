import { useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { apiPost, apiGet } from '../../services/api';

interface CollegeStatus {
  isVerified: boolean;
  college?: { id: string; name: string; domain: string };
  verifiedAt?: string;
}

export function CollegeVerification() {
  const { isSignedIn } = useAuth();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'idle' | 'sent' | 'verified' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [collegeName, setCollegeName] = useState('');
  const [status, setStatus] = useState<CollegeStatus | null>(null);
  const [loading, setLoading] = useState(false);

  // Check existing verification status on mount
  useState(() => {
    if (isSignedIn) {
      apiGet<CollegeStatus>('/colleges/verify/status').then(setStatus).catch(() => {});
    }
  });

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage('');

    try {
      const result = await apiPost<{ message: string; college_name?: string }>(
        '/colleges/verify/request',
        { email },
      );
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
      const result = await apiPost<{ id: string; name: string }>(
        '/colleges/verify/confirm',
        { email, code },
      );
      setMessage('College verified!');
      setStep('verified');
      setStatus({
        isVerified: true,
        college: { id: result.id, name: result.name, domain: '' },
        verifiedAt: new Date().toISOString(),
      });
    } catch (err) {
      setMessage((err as Error).message || 'Verification failed');
      setStep('error');
    } finally {
      setLoading(false);
    }
  }

  // Already verified
  if (status?.isVerified) {
    return (
      <div className="rounded-lg border border-green-800 bg-green-900/20 p-4">
        <div className="flex items-center gap-2">
          <svg className="h-5 w-5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="text-sm font-medium text-green-400">
            Verified at {status.college?.name}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-surface-800 bg-surface-900 p-4">
      <h3 className="mb-3 text-sm font-medium text-white">College Verification</h3>
      <p className="mb-4 text-xs text-surface-400">
        Verify your .edu or academic email to join college-specific rooms.
      </p>

      {message && (
        <div className={`mb-3 rounded p-2 text-xs ${step === 'verified' ? 'bg-green-900/20 text-green-400' : step === 'error' ? 'bg-red-900/20 text-red-400' : 'bg-brand-900/20 text-brand-300'}`}>
          {message}
        </div>
      )}

      {step === 'idle' || step === 'error' ? (
        <form onSubmit={handleRequestOtp} className="space-y-2">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your.name@university.edu"
            required
            className="w-full rounded bg-surface-800 px-3 py-2 text-xs text-white placeholder-surface-500 outline-none focus:ring-1 focus:ring-brand-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded bg-brand-600 py-2 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
          >
            {loading ? 'Sending...' : 'Send Verification Code'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleConfirmOtp} className="space-y-2">
          {collegeName && (
            <p className="text-xs text-surface-400">
              Code sent to {email} ({collegeName})
            </p>
          )}
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter 6-digit code"
            maxLength={6}
            required
            className="w-full rounded bg-surface-800 px-3 py-2 text-center text-lg tracking-widest text-white placeholder-surface-500 outline-none focus:ring-1 focus:ring-brand-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded bg-brand-600 py-2 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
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
