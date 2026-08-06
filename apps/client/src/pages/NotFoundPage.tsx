import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-5 overflow-hidden px-4">
      {/* Background */}
      <div className="absolute top-1/3 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-brand-500/5 blur-[120px]" />

      <div className="relative text-center">
        {/* Code-ish 404 */}
        <div className="mb-4 font-mono text-7xl font-bold tracking-tight text-surface-800">
          <span className="text-brand-500/40">4</span>
          <span className="text-surface-700">0</span>
          <span className="text-brand-500/40">4</span>
        </div>

        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-surface-800/60 border border-surface-700/40 px-3.5 py-1">
          <span className="text-[10px] font-medium text-surface-500 font-mono">Error: Not Found</span>
        </div>

        <p className="mt-3 text-sm text-surface-500">
          This page doesn't exist — maybe it was never written.
        </p>

        <div className="mt-8 flex items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-all active:scale-[0.97]"
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none">
              <path d="M10 4l-4 4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
